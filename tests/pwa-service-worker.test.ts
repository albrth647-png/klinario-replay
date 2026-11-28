import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  crearManejadorPreloadError,
  registrarRecuperacionDeChunks,
  registrarServiceWorker,
  type AlmacenSesion,
} from '../src/pwa/actualizacion';

type Escucha = (evento: Event) => void;
type Espera = { postMessage: ReturnType<typeof vi.fn> };

type RegistroFalso = {
  waiting: Espera | null;
  installing: {
    state: string;
    addEventListener: (tipo: string, escucha: Escucha) => void;
  } | null;
  update: ReturnType<typeof vi.fn>;
  addEventListener: (tipo: string, escucha: Escucha) => void;
};

function crearRegistro(): {
  registro: RegistroFalso;
  escuchas: Map<string, Escucha>;
  escuchasInstalando: Map<string, Escucha>;
  instalando: NonNullable<RegistroFalso['installing']>;
} {
  const escuchas = new Map<string, Escucha>();
  const escuchasInstalando = new Map<string, Escucha>();
  const instalando = {
    state: 'installing',
    addEventListener: (tipo: string, escucha: Escucha) => escuchasInstalando.set(tipo, escucha),
  };
  const registro: RegistroFalso = {
    waiting: null,
    installing: instalando,
    update: vi.fn(async () => undefined),
    addEventListener: (tipo, escucha) => escuchas.set(tipo, escucha),
  };
  return { registro, escuchas, escuchasInstalando, instalando };
}

function crearUi() {
  return { mostrar: vi.fn<() => void>(), ocupado: vi.fn<() => void>() };
}

function instalarEntorno(
  registro: RegistroFalso,
  opciones: {
    controller?: object | null;
    protocolo?: string;
    register?: ReturnType<typeof vi.fn>;
    visibilityState?: DocumentVisibilityState;
  } = {},
) {
  const recarga = vi.fn();
  const escuchasSw = new Map<string, Escucha>();
  const escuchasDocumento = new Map<string, Escucha>();
  const serviceWorker = {
    controller: opciones.controller ?? null,
    addEventListener: (tipo: string, escucha: Escucha) => escuchasSw.set(tipo, escucha),
    register:
      opciones.register ??
      vi.fn(async () => registro as unknown as ServiceWorkerRegistration),
  };
  const documento = {
    visibilityState: opciones.visibilityState ?? 'visible',
    addEventListener: (tipo: string, escucha: Escucha) =>
      escuchasDocumento.set(tipo, escucha),
  };

  vi.stubGlobal('navigator', { serviceWorker });
  vi.stubGlobal('location', { protocol: opciones.protocolo ?? 'https:' });
  vi.stubGlobal('window', { location: { reload: recarga } });
  vi.stubGlobal('document', documento);

  return { recarga, escuchasSw, escuchasDocumento, serviceWorker };
}

async function esperarMicrotareas(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('registro del service worker', () => {
  test('no registra si el navegador no lo soporta o no hay http', () => {
    vi.stubGlobal('navigator', {});
    expect(registrarServiceWorker(crearUi())).toBeUndefined();

    const { registro } = crearRegistro();
    const entorno = instalarEntorno(registro, { protocolo: 'file:' });
    expect(registrarServiceWorker(crearUi())).toBeUndefined();
    expect(entorno.serviceWorker.register).not.toHaveBeenCalled();
  });

  test('muestra el aviso si ya hay una versión esperando y permite activarla', async () => {
    const { registro } = crearRegistro();
    const espera: Espera = { postMessage: vi.fn() };
    registro.waiting = espera;
    const ui = crearUi();
    const entorno = instalarEntorno(registro, { controller: {} });

    const solicitar = registrarServiceWorker(ui);
    await esperarMicrotareas();

    expect(entorno.serviceWorker.register).toHaveBeenCalledWith('./sw.js', {
      updateViaCache: 'none',
    });
    expect(ui.mostrar).toHaveBeenCalledTimes(1);
    expect(registro.update).toHaveBeenCalledTimes(1);

    solicitar?.();
    expect(ui.ocupado).toHaveBeenCalledTimes(1);
    expect(espera.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  test('detecta una versión nueva instalada y recarga una sola vez', async () => {
    const { registro, escuchas, escuchasInstalando, instalando } = crearRegistro();
    const ui = crearUi();
    const entorno = instalarEntorno(registro, { controller: {} });

    registrarServiceWorker(ui);
    await esperarMicrotareas();

    escuchas.get('updatefound')?.(new Event('updatefound'));
    instalando.state = 'installed';
    escuchasInstalando.get('statechange')?.(new Event('statechange'));
    expect(ui.mostrar).toHaveBeenCalledTimes(1);

    const cambiarControl = entorno.escuchasSw.get('controllerchange');
    cambiarControl?.(new Event('controllerchange'));
    cambiarControl?.(new Event('controllerchange'));
    expect(entorno.recarga).toHaveBeenCalledTimes(1);
  });

  test('en la primera instalación no recarga al tomar el control', async () => {
    const { registro, escuchas } = crearRegistro();
    const ui = crearUi();
    const entorno = instalarEntorno(registro, { controller: null });

    registrarServiceWorker(ui);
    await esperarMicrotareas();

    escuchas.get('controllerchange')?.(new Event('controllerchange'));
    expect(entorno.recarga).not.toHaveBeenCalled();
    expect(ui.mostrar).not.toHaveBeenCalled();
  });

  test('ignora updatefound sin instalación y estados que no son installed', async () => {
    const { registro, escuchas, escuchasInstalando } = crearRegistro();
    const ui = crearUi();
    instalarEntorno(registro, { controller: {} });

    registrarServiceWorker(ui);
    await esperarMicrotareas();

    registro.installing = null;
    escuchas.get('updatefound')?.(new Event('updatefound'));

    registro.installing = {
      state: 'installing',
      addEventListener: (tipo, escucha) => escuchasInstalando.set(tipo, escucha),
    };
    escuchas.get('updatefound')?.(new Event('updatefound'));
    escuchasInstalando.get('statechange')?.(new Event('statechange'));
    expect(ui.mostrar).not.toHaveBeenCalled();
  });

  test('solicitar antes de tener registro espera y actualiza al registrarse', async () => {
    const { registro } = crearRegistro();
    let resolver: ((valor: ServiceWorkerRegistration) => void) | undefined;
    const register = vi.fn(
      () =>
        new Promise<ServiceWorkerRegistration>((resolve) => {
          resolver = resolve;
        }),
    );
    instalarEntorno(registro, { register });

    const solicitar = registrarServiceWorker(crearUi());
    solicitar?.();
    resolver?.(registro as unknown as ServiceWorkerRegistration);
    await esperarMicrotareas();

    expect(registro.update).toHaveBeenCalledTimes(2);
  });

  test('solicitar sin versión esperando fuerza una revisión', async () => {
    const { registro } = crearRegistro();
    instalarEntorno(registro);

    const solicitar = registrarServiceWorker(crearUi());
    await esperarMicrotareas();
    solicitar?.();

    expect(registro.update).toHaveBeenCalledTimes(2);
  });

  test('revisa al volver a visible, con límite de un minuto', async () => {
    const { registro } = crearRegistro();
    const { escuchasDocumento } = instalarEntorno(registro);
    let ahora = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => ahora);

    registrarServiceWorker(crearUi());
    await esperarMicrotareas();
    expect(registro.update).toHaveBeenCalledTimes(1);

    escuchasDocumento.get('visibilitychange')?.(new Event('visibilitychange'));
    expect(registro.update).toHaveBeenCalledTimes(1);

    ahora += 60_001;
    escuchasDocumento.get('visibilitychange')?.(new Event('visibilitychange'));
    expect(registro.update).toHaveBeenCalledTimes(2);
  });

  test('un fallo de registro no rompe el arranque', async () => {
    const { registro } = crearRegistro();
    instalarEntorno(registro, { register: vi.fn(async () => Promise.reject(new Error('sin SW'))) });

    expect(() => registrarServiceWorker(crearUi())).not.toThrow();
    await esperarMicrotareas();
  });
});

describe('recuperación de chunks en la página', () => {
  test('registra y retira el listener de vite:preloadError', () => {
    const agregar = vi.fn();
    const quitar = vi.fn();
    vi.stubGlobal('window', {
      addEventListener: agregar,
      removeEventListener: quitar,
      location: { reload: vi.fn() },
    });

    const retirar = registrarRecuperacionDeChunks();
    expect(agregar).toHaveBeenCalledWith('vite:preloadError', expect.any(Function));

    retirar();
    expect(quitar).toHaveBeenCalledWith('vite:preloadError', expect.any(Function));
  });

  test('un valor guardado inválido no bloquea la recarga', () => {
    const datos = new Map<string, string>([['klinario.pwa.recarga', 'no-es-un-numero']]);
    const almacen: AlmacenSesion = {
      getItem: (clave) => datos.get(clave) ?? null,
      setItem: (clave, valor) => datos.set(clave, valor),
    };
    const recargar = vi.fn();
    const evento = { preventDefault: vi.fn() } as unknown as Event;
    crearManejadorPreloadError(recargar, almacen)(evento);
    expect(recargar).toHaveBeenCalledTimes(1);
  });

  test('si no hay almacenamiento, previene el error pero no recarga', () => {
    const recargar = vi.fn();
    const evento = { preventDefault: vi.fn() } as unknown as Event;
    crearManejadorPreloadError(recargar, null)(evento);
    expect(evento.preventDefault).toHaveBeenCalledTimes(1);
    expect(recargar).not.toHaveBeenCalled();
  });

  test('si setItem falla, no recarga', () => {
    const almacen: AlmacenSesion = {
      getItem: () => null,
      setItem: () => {
        throw new Error('lleno');
      },
    };
    const recargar = vi.fn();
    const evento = { preventDefault: vi.fn() } as unknown as Event;
    crearManejadorPreloadError(recargar, almacen)(evento);
    expect(recargar).not.toHaveBeenCalled();
  });

  test('si el almacenamiento falla, no recarga', () => {
    const almacen: AlmacenSesion = {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => undefined,
    };
    const recargar = vi.fn();
    const evento = { preventDefault: vi.fn() } as unknown as Event;
    crearManejadorPreloadError(recargar, almacen)(evento);
    expect(evento.preventDefault).toHaveBeenCalledTimes(1);
    expect(recargar).not.toHaveBeenCalled();
  });
});

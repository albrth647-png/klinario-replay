import { describe, expect, test, vi, beforeEach } from 'vitest';

import type { AppCtx, Dep } from '../src/app/ports';
import type { Entitlement } from '../src/shared/entitlement';
import { ctxFalso } from './ayuda/fakes';

const vistaAuth = vi.hoisted(() => ({
  montarAuth: vi.fn(),
  estaRegistradoAuth: vi.fn(async () => true),
  loginAuth: vi.fn(async (_pwd: string) => true),
  registrarAuth: vi.fn(async (_pwd: string) => ({ exito: true, frase: 'doce palabras' })),
  cerrarSesionAuth: vi.fn(),
  usuarioActualAuth: vi.fn(() => 'user-1'),
}));

vi.mock('../src/features/auth/view', () => vistaAuth);

const vistaReferidos = vi.hoisted(() => ({
  abrirReferidos: vi.fn(),
}));

vi.mock('../src/features/referidos/view', () => vistaReferidos);

const modeloSuscripcion = vi.hoisted(() => ({
  permisosVigentes: vi.fn((_ctx: Dep) => ({
    replay: true,
    descargar: false,
    descargarUno: false,
    exportar: false,
    importar: false,
    papel: false,
    script: false,
    mt5: false,
    coachVisible: true,
    lectura: false,
  })),
  derechoVigente: vi.fn((_ctx: Dep): Entitlement | null => null),
  leerEstado: vi.fn(async (): Promise<Entitlement> => ({
    estado: 'lectura',
    expiresAt: 0,
    diasRestantes: 0,
    puedeReplay: false,
    puedeDescargar: false,
    puedeExportar: false,
    puedeImportar: false,
    coachVisible: false,
    puedePapel: false,
    puedeScript: false,
    puedeMt5: false,
    puedeDescargarUno: false,
  })),
  abrirPago: vi.fn(),
  refrescarDerecho: vi.fn(async (_ctx: Dep) => undefined),
}));

vi.mock('../src/features/suscripcion/model', () => modeloSuscripcion);

const vistaSuscripcion = vi.hoisted(() => ({
  abrirPago: vi.fn(),
}));

vi.mock('../src/features/suscripcion/view', () => vistaSuscripcion);

import { crearAuth } from '../src/features/auth/orchestrator';
import { crearReferidos } from '../src/features/referidos/orchestrator';
import { crearSuscripcion, INTERVALO_REFRESCO_MS } from '../src/features/suscripcion/orchestrator';

function depDe(ctx: AppCtx) {
  return () => ctx;
}

beforeEach(() => {
  vi.clearAllMocks();
  vistaAuth.estaRegistradoAuth.mockResolvedValue(true);
  vistaAuth.loginAuth.mockResolvedValue(true);
  vistaAuth.registrarAuth.mockResolvedValue({ exito: true, frase: 'doce palabras' });
  vistaAuth.usuarioActualAuth.mockReturnValue('user-1');
});

describe('orquestador de autenticación', () => {
  test('montar pasa onSesion que refresca el entitlement', () => {
    const ctx = ctxFalso();
    const auth = crearAuth(depDe(ctx));

    auth.montar();

    expect(vistaAuth.montarAuth).toHaveBeenCalledTimes(1);
    const opciones = vistaAuth.montarAuth.mock.calls[0]![0] as { onSesion: () => void };
    expect(typeof opciones.onSesion).toBe('function');
    opciones.onSesion();
    expect(ctx.entitlement.refrescar).toHaveBeenCalledTimes(1);
  });

  test('delega estaRegistrado, login, registrar, cerrarSesion y usuarioActual a la vista', async () => {
    const ctx = ctxFalso();
    const auth = crearAuth(depDe(ctx));

    expect(await auth.estaRegistrado()).toBe(true);
    expect(await auth.login('clave-segura-123')).toBe(true);
    expect(vistaAuth.loginAuth).toHaveBeenCalledWith('clave-segura-123');

    expect(await auth.registrar('clave-segura-123')).toEqual({ exito: true, frase: 'doce palabras' });
    expect(vistaAuth.registrarAuth).toHaveBeenCalledWith('clave-segura-123');

    auth.cerrarSesion();
    expect(vistaAuth.cerrarSesionAuth).toHaveBeenCalledTimes(1);
    expect(auth.usuarioActual()).toBe('user-1');
    expect(vistaAuth.usuarioActualAuth).toHaveBeenCalledTimes(1);
  });

  test('propaga los valores de la vista sin transformarlos', async () => {
    vistaAuth.estaRegistradoAuth.mockResolvedValue(false);
    vistaAuth.loginAuth.mockResolvedValue(false);
    vistaAuth.registrarAuth.mockResolvedValue({ exito: false, frase: '' });
    const ctx = ctxFalso();
    const auth = crearAuth(depDe(ctx));

    expect(await auth.estaRegistrado()).toBe(false);
    expect(await auth.login('mala')).toBe(false);
    expect(await auth.registrar('corta')).toEqual({ exito: false, frase: '' });
  });
});

describe('orquestador de referidos', () => {
  test('montar es no-op y abrir delega a la vista', () => {
    const ctx = ctxFalso();
    const referidos = crearReferidos(depDe(ctx));

    expect(() => referidos.montar()).not.toThrow();
    referidos.abrir();

    expect(vistaReferidos.abrirReferidos).toHaveBeenCalledTimes(1);
  });
});

describe('orquestador de suscripción', () => {
  test('montar instala el refresco periódico y es idempotente', async () => {
    vi.useFakeTimers();
    const oyentes = new Map<string, Array<() => void>>();
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: (tipo: string, oyente: () => void) => {
        oyentes.set(tipo, [...(oyentes.get(tipo) ?? []), oyente]);
      },
    });
    vi.stubGlobal('window', {
      addEventListener: (tipo: string, oyente: () => void) => {
        oyentes.set(tipo, [...(oyentes.get(tipo) ?? []), oyente]);
      },
    });
    try {
      const ctx = ctxFalso();
      const suscripcion = crearSuscripcion(depDe(ctx));

      expect(() => suscripcion.montar()).not.toThrow();
      suscripcion.montar(); // segunda vez: no duplica temporizador ni listeners
      expect(oyentes.get('visibilitychange')).toHaveLength(1);
      expect(oyentes.get('online')).toHaveLength(1);
      expect(modeloSuscripcion.refrescarDerecho).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(INTERVALO_REFRESCO_MS);
      expect(modeloSuscripcion.refrescarDerecho).toHaveBeenCalledTimes(1);

      modeloSuscripcion.refrescarDerecho.mockClear();
      for (const oyente of oyentes.get('visibilitychange') ?? []) oyente();
      expect(modeloSuscripcion.refrescarDerecho).toHaveBeenCalledTimes(1);

      modeloSuscripcion.refrescarDerecho.mockClear();
      for (const oyente of oyentes.get('online') ?? []) oyente();
      expect(modeloSuscripcion.refrescarDerecho).toHaveBeenCalledTimes(1);

      // Oculta: visibilitychange no refresca.
      (document as unknown as { visibilityState: string }).visibilityState = 'hidden';
      modeloSuscripcion.refrescarDerecho.mockClear();
      for (const oyente of oyentes.get('visibilitychange') ?? []) oyente();
      expect(modeloSuscripcion.refrescarDerecho).not.toHaveBeenCalled();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  test('montar sin document ni window no lanza y el temporizador sigue activo', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', undefined);
    try {
      const ctx = ctxFalso();
      const suscripcion = crearSuscripcion(depDe(ctx));

      expect(() => suscripcion.montar()).not.toThrow();
      await vi.advanceTimersByTimeAsync(INTERVALO_REFRESCO_MS);
      expect(modeloSuscripcion.refrescarDerecho).toHaveBeenCalledTimes(1);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  test('el oyente de visibilidad sin document no refresca ni lanza', () => {
    const oyentes: Array<() => void> = [];
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: (_tipo: string, oyente: () => void) => { oyentes.push(oyente); },
    });
    vi.stubGlobal('window', { addEventListener: (_tipo: string, _oyente: () => void) => undefined });
    try {
      const ctx = ctxFalso();
      crearSuscripcion(depDe(ctx)).montar();
      expect(oyentes).toHaveLength(1);

      vi.stubGlobal('document', undefined);
      modeloSuscripcion.refrescarDerecho.mockClear();
      expect(() => oyentes[0]!()).not.toThrow();
      expect(modeloSuscripcion.refrescarDerecho).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('permisos y derecho leen el model con el contexto vivo', () => {
    const ctx = ctxFalso();
    const suscripcion = crearSuscripcion(depDe(ctx));

    expect(suscripcion.permisos()).toEqual({
      replay: true,
      descargar: false,
      descargarUno: false,
      exportar: false,
      importar: false,
      papel: false,
      script: false,
      mt5: false,
      coachVisible: true,
      lectura: false,
    });
    const depPasado = modeloSuscripcion.permisosVigentes.mock.calls[0]![0] as () => AppCtx;
    expect(depPasado()).toBe(ctx);

    expect(suscripcion.derecho()).toBeNull();
    const depPasado2 = modeloSuscripcion.derechoVigente.mock.calls[0]![0] as () => AppCtx;
    expect(depPasado2()).toBe(ctx);
  });

  test('abrirPago delega en la vista de pago', () => {
    const ctx = ctxFalso();
    const suscripcion = crearSuscripcion(depDe(ctx));

    suscripcion.abrirPago();

    expect(vistaSuscripcion.abrirPago).toHaveBeenCalledTimes(1);
  });

  test('estado y refrescar delegan en el model', async () => {
    const ctx = ctxFalso();
    const suscripcion = crearSuscripcion(depDe(ctx));

    const estado = await suscripcion.estado();
    expect(estado.estado).toBe('lectura');
    expect(modeloSuscripcion.leerEstado).toHaveBeenCalledTimes(1);

    await suscripcion.refrescar();
    const depPasado3 = modeloSuscripcion.refrescarDerecho.mock.calls[0]![0] as () => AppCtx;
    expect(depPasado3()).toBe(ctx);
  });
});

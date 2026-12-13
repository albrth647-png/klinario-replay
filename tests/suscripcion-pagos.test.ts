import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// ── Mocks en el borde, como en tests/servidor-suscripcion.test.ts ─────

const plataforma = vi.hoisted(() => {
  const mapa = new Map<string, string>();
  return {
    mapa,
    guardar: vi.fn(async (clave: string, valor: string) => {
      mapa.set(clave, valor);
    }),
    leer: vi.fn(async (clave: string): Promise<string | null> => mapa.get(clave) ?? null),
    borrar: vi.fn(async (clave: string) => {
      mapa.delete(clave);
    }),
  };
});
vi.mock('../src/platform', () => ({
  secureStorage: { guardar: plataforma.guardar, leer: plataforma.leer, borrar: plataforma.borrar },
}));

const cap = vi.hoisted(() => ({
  plataforma: 'web',
  browserOpen: vi.fn(async (_opciones: unknown) => undefined),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => cap.plataforma },
}));
vi.mock('@capacitor/browser', () => ({
  Browser: { open: (opciones: unknown) => cap.browserOpen(opciones) },
}));

const jose = vi.hoisted(() => ({
  jwtVerify: vi.fn(),
  importSPKI: vi.fn(async (_pem: string, _alg: string) => ({})),
}));
vi.mock('jose', () => ({ jwtVerify: jose.jwtVerify, importSPKI: jose.importSPKI }));

// Sin IndexedDB real: el código de referido pendiente vive en `meta` (data/db),
// y aquí importa la decisión, no el almacén. Se simula con un mapa.
const metaDb = vi.hoisted(() => {
  const mapa = new Map<string, unknown>();
  return {
    mapa,
    getMeta: vi.fn(async (clave: string) => mapa.get(clave)),
    setMeta: vi.fn(async (clave: string, valor: unknown) => {
      mapa.set(clave, valor);
    }),
  };
});
vi.mock('../src/data/db', () => ({
  getMeta: (clave: string) => metaDb.getMeta(clave),
  setMeta: (clave: string, valor: unknown) => metaDb.setMeta(clave, valor),
}));

// ── Utilidades ───────────────────────────────────────────────────────

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

type ManejadorFetch = (url: string, init: RequestInit | undefined) => Promise<Response>;
let manejador: ManejadorFetch = async () => json({}, 404);
const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => manejador(String(input), init));

function almacenamientoFalso() {
  const mapa = new Map<string, string>();
  return {
    mapa,
    falso: {
      getItem: (clave: string) => mapa.get(clave) ?? null,
      setItem: (clave: string, valor: string) => {
        mapa.set(clave, valor);
      },
      removeItem: (clave: string) => {
        mapa.delete(clave);
      },
    },
  };
}

let local: ReturnType<typeof almacenamientoFalso>;
let sesion: ReturnType<typeof almacenamientoFalso>;

function cuerpoDeLaLlamada(indice: number): { url: string; init: RequestInit; cuerpo: Record<string, unknown> } {
  const [url, init] = fetchMock.mock.calls[indice]! as unknown as [string, RequestInit];
  return { url, init, cuerpo: JSON.parse(String(init.body ?? '{}')) as Record<string, unknown> };
}

const TOKENS = { access_token: 'acc-1', refresh_token: 'ref-1' };
const URL_ATLOS = 'https://www.atlos.io/pay/orden-1';

async function cargarApiRemota() {
  vi.stubEnv('VITE_KLINARIO_API', 'https://api.test');
  vi.resetModules();
  return import('../src/features/suscripcion/api');
}

async function cargarModelo() {
  vi.stubEnv('VITE_KLINARIO_API', 'https://api.test');
  vi.resetModules();
  return import('../src/features/suscripcion/model');
}

function sesionReal(metodo = 'otp') {
  plataforma.mapa.set('auth:access_token', 'acc-1');
  plataforma.mapa.set('auth:refresh_token', 'ref-1');
  plataforma.mapa.set('auth:metodo', metodo);
}

beforeEach(() => {
  plataforma.mapa.clear();
  plataforma.guardar.mockClear();
  plataforma.leer.mockClear();
  plataforma.borrar.mockClear();
  cap.plataforma = 'web';
  cap.browserOpen.mockReset();
  cap.browserOpen.mockResolvedValue(undefined);
  jose.jwtVerify.mockReset();
  jose.importSPKI.mockReset();
  jose.importSPKI.mockResolvedValue({});
  metaDb.mapa.clear();
  metaDb.getMeta.mockClear();
  metaDb.setMeta.mockClear();
  manejador = async () => json({}, 404);
  fetchMock.mockClear();
  local = almacenamientoFalso();
  sesion = almacenamientoFalso();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('localStorage', local.falso);
  vi.stubGlobal('sessionStorage', sesion.falso);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
});

// ── leerPlanes ───────────────────────────────────────────────────────

describe('suscripcion/api: leerPlanes', () => {
  test('filtra a los planes de compra vigentes y los ordena por precio', async () => {
    const api = await cargarApiRemota();
    manejador = async (url) => {
      expect(url).toContain('/api/plans');
      return json({
        data: [
          { id: '1m', dias: 30, centavos: 990 },
          { id: 'arsenal', dias: 30, centavos: 2999 },
          { id: 'pulso', dias: 30, centavos: 999 },
          { id: 'precision', dias: 30, centavos: 1999 },
          { id: 'pulso', dias: '30', centavos: 999 },
          { id: 'arsenal', dias: 30, centavos: -5 },
          'basura',
          null,
        ],
      });
    };

    await expect(api.leerPlanes()).resolves.toEqual([
      { id: 'pulso', dias: 30, centavos: 999 },
      { id: 'precision', dias: 30, centavos: 1999 },
      { id: 'arsenal', dias: 30, centavos: 2999 },
    ]);
  });

  test('sin data valida, HTTP no ok o red caída devuelve ningún plan', async () => {
    const api = await cargarApiRemota();

    manejador = async () => json({ data: { no: 'lista' } });
    expect(await api.leerPlanes()).toEqual([]);

    manejador = async () => json({}, 500);
    expect(await api.leerPlanes()).toEqual([]);

    manejador = async () => new Response('no-json', { status: 200 });
    expect(await api.leerPlanes()).toEqual([]);

    manejador = async () => {
      throw new Error('sin red');
    };
    expect(await api.leerPlanes()).toEqual([]);
  });

  test('sin servidor configurado no llama a la red', async () => {
    vi.stubEnv('VITE_KLINARIO_API', '');
    vi.stubEnv('PROD', false);
    vi.resetModules();
    const api = await import('../src/features/suscripcion/api');

    expect(await api.leerPlanes()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// ── crearCheckout ────────────────────────────────────────────────────

describe('suscripcion/api: crearCheckout', () => {
  test('ok: envía planId y ref, y acepta la dirección de ATLOS', async () => {
    const api = await cargarApiRemota();
    sesionReal();
    manejador = async () => json({ data: { payment_url: URL_ATLOS, amount_centavos: 999 } }, 201);

    await expect(api.crearCheckout('pulso', 'KL-ABC123-4')).resolves.toEqual({
      ok: true,
      paymentUrl: URL_ATLOS,
      amountCentavos: 999,
    });

    const { url, init, cuerpo } = cuerpoDeLaLlamada(0);
    expect(url).toContain('/api/checkout');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer acc-1');
    expect(cuerpo).toEqual({ planId: 'pulso', ref: 'KL-ABC123-4' });
  });

  test('sin ref no envía la clave ref; ref con espacios se recorta', async () => {
    const api = await cargarApiRemota();
    sesionReal();
    manejador = async () => json({ data: { payment_url: URL_ATLOS, amount_centavos: 1999 } }, 201);

    await api.crearCheckout('precision');
    expect(cuerpoDeLaLlamada(0).cuerpo).toEqual({ planId: 'precision' });

    fetchMock.mockClear();
    await api.crearCheckout('arsenal', '  KL-XYZ789-0  ');
    expect(cuerpoDeLaLlamada(0).cuerpo).toEqual({ planId: 'arsenal', ref: 'KL-XYZ789-0' });
  });

  test('sin token guardado crea la sesión del dispositivo y paga con esa', async () => {
    const api = await cargarApiRemota();
    manejador = async (url) => {
      if (url.includes('/api/auth/device')) return json({ data: TOKENS });
      return json({ data: { payment_url: URL_ATLOS, amount_centavos: 999 } }, 201);
    };

    const resultado = await api.crearCheckout('pulso');
    expect(resultado.ok).toBe(true);
    expect(cuerpoDeLaLlamada(1).url).toContain('/api/checkout');
    expect((cuerpoDeLaLlamada(1).init.headers as Record<string, string>).authorization).toBe(
      'Bearer acc-1',
    );
  });

  test('sin token y sin sesión de dispositivo: sin_sesion y cero llamadas a checkout', async () => {
    const api = await cargarApiRemota();
    manejador = async (url) => {
      if (url.includes('/api/auth/device')) return json({}, 500);
      throw new Error('no debería llegar a checkout');
    };

    await expect(api.crearCheckout('pulso')).resolves.toEqual({ ok: false, code: 'sin_sesion' });
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/checkout'))).toBe(false);
  });

  test('plan desconocido se rechaza sin tocar la red', async () => {
    const api = await cargarApiRemota();
    sesionReal();

    await expect(api.crearCheckout('esencial' as never)).resolves.toEqual({
      ok: false,
      code: 'invalid_plan',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('sin servidor configurado devuelve sin_sesion sin red', async () => {
    vi.stubEnv('VITE_KLINARIO_API', '');
    vi.stubEnv('PROD', false);
    vi.resetModules();
    const api = await import('../src/features/suscripcion/api');

    expect(await api.crearCheckout('pulso')).toEqual({ ok: false, code: 'sin_sesion' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('401 refresca una vez y reintenta con el token nuevo', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc-viejo');
    plataforma.mapa.set('auth:refresh_token', 'ref-viejo');
    plataforma.mapa.set('auth:metodo', 'otp');
    let intentosCheckout = 0;
    manejador = async (url, init) => {
      if (url.includes('/api/auth/refresh')) {
        return json({ data: { access_token: 'acc-nuevo', refresh_token: 'ref-nuevo' } });
      }
      intentosCheckout += 1;
      if (intentosCheckout === 1) return json({}, 401);
      expect((init?.headers as Record<string, string>).authorization).toBe('Bearer acc-nuevo');
      return json({ data: { payment_url: URL_ATLOS, amount_centavos: 999 } }, 201);
    };

    await expect(api.crearCheckout('pulso')).resolves.toMatchObject({ ok: true });
    expect(intentosCheckout).toBe(2);
  });

  test('401 sin refresh válido y segundo 401 devuelven sin_sesion', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc-viejo');
    plataforma.mapa.set('auth:refresh_token', 'ref-viejo');

    manejador = async (url) => {
      if (url.includes('/api/auth/refresh')) return json({}, 401);
      return json({}, 401);
    };
    await expect(api.crearCheckout('pulso')).resolves.toEqual({ ok: false, code: 'sin_sesion' });

    fetchMock.mockClear();
    plataforma.mapa.set('auth:access_token', 'acc-viejo');
    plataforma.mapa.set('auth:refresh_token', 'ref-viejo');
    manejador = async (url) => {
      if (url.includes('/api/auth/refresh')) {
        return json({ data: { access_token: 'acc-nuevo', refresh_token: 'ref-nuevo' } });
      }
      return json({}, 401);
    };
    await expect(api.crearCheckout('pulso')).resolves.toEqual({ ok: false, code: 'sin_sesion' });
  });

  test('error de red, refresh caído y respuesta no ok devuelven su código', async () => {
    const api = await cargarApiRemota();
    sesionReal();

    manejador = async () => {
      throw new Error('sin red');
    };
    await expect(api.crearCheckout('pulso')).resolves.toEqual({ ok: false, code: 'red' });

    plataforma.mapa.set('auth:access_token', 'acc-viejo');
    plataforma.mapa.set('auth:refresh_token', 'ref-viejo');
    let intentos = 0;
    manejador = async (url) => {
      if (url.includes('/api/auth/refresh')) {
        return json({ data: { access_token: 'acc-nuevo', refresh_token: 'ref-nuevo' } });
      }
      intentos += 1;
      if (intentos === 1) return json({}, 401);
      throw new Error('caído en el reintento');
    };
    await expect(api.crearCheckout('pulso')).resolves.toEqual({ ok: false, code: 'red' });

    manejador = async () => json({ error: { code: 'invalid_plan', message: 'Unknown plan' } }, 400);
    await expect(api.crearCheckout('pulso')).resolves.toEqual({ ok: false, code: 'invalid_plan' });

    manejador = async () => json({}, 502);
    expect(await api.crearCheckout('pulso')).toMatchObject({ ok: false });
  });

  test('dirección de pago que no es de ATLOS se rechaza', async () => {
    const api = await cargarApiRemota();
    sesionReal();

    for (const mala of [
      'https://atlos.io.evil.test/pay',
      'http://www.atlos.io/pay',
      'https://ejemplo.test/pay',
      'no-es-url',
      '',
    ]) {
      manejador = async () => json({ data: { payment_url: mala, amount_centavos: 999 } }, 201);
      await expect(api.crearCheckout('pulso')).resolves.toEqual({ ok: false, code: 'atlos_error' });
    }

    manejador = async () => json({ data: { amount_centavos: 999 } }, 201);
    await expect(api.crearCheckout('pulso')).resolves.toEqual({ ok: false, code: 'atlos_error' });

    manejador = async () => new Response('no-json', { status: 201 });
    await expect(api.crearCheckout('pulso')).resolves.toEqual({ ok: false, code: 'atlos_error' });
  });

  test('amount_centavos ausente o raro cae a 0, nunca inventa precio', async () => {
    const api = await cargarApiRemota();
    sesionReal();

    manejador = async () => json({ data: { payment_url: URL_ATLOS } }, 201);
    await expect(api.crearCheckout('pulso')).resolves.toEqual({
      ok: true,
      paymentUrl: URL_ATLOS,
      amountCentavos: 0,
    });

    manejador = async () => json({ data: { payment_url: URL_ATLOS, amount_centavos: '999' } }, 201);
    const resultado = await api.crearCheckout('pulso');
    expect(resultado).toMatchObject({ ok: true, amountCentavos: 0 });
  });
});

// ── model: cuenta real y referido ────────────────────────────────────

describe('suscripcion/model: orden de pago', () => {
  test('sin cuenta real no crea orden: sesión de dispositivo y sin sesión', async () => {
    const modelo = await cargarModelo();

    expect(await modelo.crearOrdenPago('pulso')).toEqual({ ok: false, code: 'sin_cuenta' });
    expect(fetchMock).not.toHaveBeenCalled();

    sesionReal('device');
    fetchMock.mockClear();
    expect(await modelo.crearOrdenPago('pulso')).toEqual({ ok: false, code: 'sin_cuenta' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('sesión cerrada suave tampoco crea orden', async () => {
    const modelo = await cargarModelo();
    sesionReal();
    plataforma.mapa.set('auth:sesion_cerrada', '1');

    expect(await modelo.crearOrdenPago('pulso')).toEqual({ ok: false, code: 'sin_cuenta' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('con cuenta real adjunta el referido guardado vigente', async () => {
    const modelo = await cargarModelo();
    sesionReal();
    const ahora = Math.floor(Date.now() / 1000);
    metaDb.mapa.set('refPendiente', { codigo: 'KL-ABC123-7', ts: ahora });
    manejador = async () => json({ data: { payment_url: URL_ATLOS, amount_centavos: 999 } }, 201);

    await expect(modelo.crearOrdenPago('pulso')).resolves.toMatchObject({ ok: true });
    expect(cuerpoDeLaLlamada(0).cuerpo).toEqual({ planId: 'pulso', ref: 'KL-ABC123-7' });
  });

  test('referido caducado o código inválido no se adjunta', async () => {
    const modelo = await cargarModelo();
    sesionReal();
    manejador = async () => json({ data: { payment_url: URL_ATLOS, amount_centavos: 999 } }, 201);

    metaDb.mapa.set('refPendiente', {
      codigo: 'KL-ABC123-4',
      ts: Math.floor(Date.now() / 1000) - 100 * 86_400,
    });
    await modelo.crearOrdenPago('pulso');
    expect(cuerpoDeLaLlamada(0).cuerpo).toEqual({ planId: 'pulso' });

    fetchMock.mockClear();
    metaDb.mapa.set('refPendiente', { codigo: 'codigo-roto', ts: Math.floor(Date.now() / 1000) });
    await modelo.crearOrdenPago('pulso');
    expect(cuerpoDeLaLlamada(0).cuerpo).toEqual({ planId: 'pulso' });
  });

  test('leerPlanesCompra envuelve la API y cae a lista vacía ante un fallo', async () => {
    const modelo = await cargarModelo();
    manejador = async () =>
      json({ data: [{ id: 'pulso', dias: 30, centavos: 999 }] });
    await expect(modelo.leerPlanesCompra()).resolves.toEqual([
      { id: 'pulso', dias: 30, centavos: 999 },
    ]);

    manejador = async () => {
      throw new Error('sin red');
    };
    await expect(modelo.leerPlanesCompra()).resolves.toEqual([]);
  });
});

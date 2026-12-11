import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { SIN_VENCIMIENTO, entitlementActivo, permisosDe } from '../src/shared/entitlement';

// ── Mocks en el borde (patrón oficial Vitest/Capacitor) ──────────────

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

import * as servidor from '../src/auth/servidor';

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

const FUTURO = Math.floor(Date.now() / 1000) + 30 * 86_400;
const TOKENS = { access_token: 'acc-1', refresh_token: 'ref-1' };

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

// ── shared/entitlement ───────────────────────────────────────────────

describe('shared/entitlement', () => {
  test('entitlementActivo sin código y con código propio', () => {
    expect(entitlementActivo()).toEqual({
      estado: 'licencia',
      expiresAt: SIN_VENCIMIENTO,
      diasRestantes: 9999,
      puedeReplay: true,
      puedeDescargar: true,
      puedeExportar: true,
      puedeImportar: true,
      coachVisible: true,
      puedePapel: true,
      puedeScript: true,
      puedeMt5: true,
      puedeDescargarUno: false,
    });
    expect(entitlementActivo('KL-ABCDEF-1').codigoPropio).toBe('KL-ABCDEF-1');
    expect('codigoPropio' in entitlementActivo()).toBe(false);
  });

  test('permisosDe es fail-closed sin derecho o en lectura', () => {
    const cerrado = { replay: false, descargar: false, descargarUno: false, exportar: false, importar: false, papel: false, script: false, mt5: false, coachVisible: false, lectura: true };
    expect(permisosDe(null)).toEqual(cerrado);
    expect(permisosDe({ ...entitlementActivo(), estado: 'lectura' })).toEqual(cerrado);
    expect(permisosDe(entitlementActivo())).toEqual({
      replay: true,
      descargar: true,
      descargarUno: false,
      exportar: true,
      importar: true,
      papel: true,
      script: true,
      mt5: true,
      coachVisible: true,
      lectura: false,
    });
    expect(permisosDe({ ...entitlementActivo(), estado: 'prueba' }).lectura).toBe(false);
  });

  test('permisosDe respeta cada flag puede* por separado (B1)', () => {
    const base = entitlementActivo();
    expect(permisosDe({ ...base, puedeReplay: false })).toEqual({
      replay: false, descargar: true, descargarUno: false, exportar: true, importar: true, papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });
    expect(permisosDe({ ...base, puedeDescargar: false })).toEqual({
      replay: true, descargar: false, descargarUno: false, exportar: true, importar: true, papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });
    expect(permisosDe({ ...base, puedeExportar: false })).toEqual({
      replay: true, descargar: true, descargarUno: false, exportar: false, importar: true, papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });
    expect(permisosDe({ ...base, coachVisible: false })).toEqual({
      replay: true, descargar: true, descargarUno: false, exportar: true, importar: true, papel: true, script: true, mt5: true, coachVisible: false, lectura: false,
    });
  });

  test('permisosDe cierra todo con el derecho vencido y respeta la gracia de 24 h (B1/S5-5)', () => {
    const cerrado = { replay: false, descargar: false, descargarUno: false, exportar: false, importar: false, papel: false, script: false, mt5: false, coachVisible: false, lectura: true };
    const ahora = Math.floor(Date.now() / 1000);
    // Vencido hace mucho (más allá de la gracia): cerrado aunque los flags digan true.
    expect(permisosDe({ ...entitlementActivo(), expiresAt: 2000 })).toEqual(cerrado);
    expect(permisosDe({ ...entitlementActivo(), expiresAt: ahora - 10 * 86_400 })).toEqual(cerrado);
    // Dentro de la gracia de 24 h (diseño de desdeToken): sigue abierto según flags.
    expect(permisosDe({ ...entitlementActivo(), expiresAt: ahora - 3600 }).replay).toBe(true);
  });
});

// ── servidor: configuración y sesiones guardadas ─────────────────────

describe('servidor: configuración y almacenamiento de sesión', () => {
  test('sin VITE_KLINARIO_API en dev, el servidor no está configurado', async () => {
    vi.stubEnv('VITE_KLINARIO_API', '');
    vi.stubEnv('PROD', false);
    vi.resetModules();
    const dev = await import('../src/auth/servidor');
    expect(dev.servidorConfigurado()).toBe(false);
  });

  test('passkeysDisponibles según window.PublicKeyCredential y navigator.credentials', () => {
    expect(servidor.passkeysDisponibles()).toBe(false);
    vi.stubGlobal('window', { PublicKeyCredential: class {} });
    expect(servidor.passkeysDisponibles()).toBe(false); // sin navigator.credentials real
    vi.stubGlobal('navigator', { credentials: {} });
    expect(servidor.passkeysDisponibles()).toBe(true);
    vi.stubGlobal('navigator', {});
    expect(servidor.passkeysDisponibles()).toBe(false);
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { credentials: {} });
    expect(servidor.passkeysDisponibles()).toBe(false);
  });

  test('cerrarSesionSuave / sesionCerrada / desbloquear hacen roundtrip', async () => {
    expect(await servidor.sesionCerrada()).toBe(false);
    await servidor.cerrarSesionSuave();
    expect(plataforma.mapa.get('auth:sesion_cerrada')).toBe('1');
    expect(await servidor.sesionCerrada()).toBe(true);
    await servidor.desbloquear();
    expect(await servidor.sesionCerrada()).toBe(false);
  });

  test('usuarioId, emailUsuario, metodoAuth y access token leen lo guardado', async () => {
    expect(await servidor.usuarioId()).toBeNull();
    expect(await servidor.emailUsuario()).toBeNull();
    expect(await servidor.metodoAuth()).toBeNull();
    expect(await servidor.obtenerAccessToken()).toBeNull();
    expect(await servidor.estaAutenticado()).toBe(false);

    plataforma.mapa.set('auth:user_id', 'u-1');
    plataforma.mapa.set('auth:email', 'a@b.c');
    plataforma.mapa.set('auth:metodo', 'otp');
    plataforma.mapa.set('auth:access_token', '');
    expect(await servidor.usuarioId()).toBe('u-1');
    expect(await servidor.emailUsuario()).toBe('a@b.c');
    expect(await servidor.metodoAuth()).toBe('otp');
    expect(await servidor.estaAutenticado()).toBe(false);

    plataforma.mapa.set('auth:access_token', 'acc');
    expect(await servidor.obtenerAccessToken()).toBe('acc');
    expect(await servidor.estaAutenticado()).toBe(true);
  });

  test('tieneCuenta: cerrada, sin sesión, método device y métodos reales', async () => {
    expect(await servidor.tieneCuenta()).toBe(false); // sin autenticar

    plataforma.mapa.set('auth:access_token', 'acc');
    plataforma.mapa.set('auth:metodo', 'device');
    expect(await servidor.tieneCuenta()).toBe(false);

    for (const metodo of ['otp', 'passkey', 'handoff']) {
      plataforma.mapa.set('auth:metodo', metodo);
      expect(await servidor.tieneCuenta()).toBe(true);
    }

    plataforma.mapa.set('auth:sesion_cerrada', '1');
    expect(await servidor.tieneCuenta()).toBe(false);
  });
});

// ── servidor: device auth y refresh ──────────────────────────────────

describe('servidor: deviceAuth', () => {
  test('con id ya en localStorage no lo regenera y guarda la sesión', async () => {
    local.mapa.set('klinario_device_id', 'dev-fijo');
    plataforma.mapa.set('auth:sesion_cerrada', '1');
    manejador = async () => json({ data: { ...TOKENS, user_id: 'u-9' } });

    await expect(servidor.deviceAuth()).resolves.toEqual({ ...TOKENS, user_id: 'u-9' });

    const { url, init, cuerpo } = cuerpoDeLaLlamada(0);
    expect(url).toContain('/api/auth/device');
    expect(cuerpo).toEqual({ device_id: 'dev-fijo' });
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();
    expect(plataforma.mapa.get('auth:access_token')).toBe('acc-1');
    expect(plataforma.mapa.get('auth:refresh_token')).toBe('ref-1');
    expect(plataforma.mapa.get('auth:metodo')).toBe('device');
    expect(plataforma.mapa.get('auth:user_id')).toBe('u-9');
    expect(plataforma.mapa.has('auth:sesion_cerrada')).toBe(false);
    expect(local.mapa.get('klinario_device_id')).toBe('dev-fijo');
  });

  test('sin id (o vacío) genera y persiste un UUID; sin user_id no lo guarda', async () => {
    local.mapa.set('klinario_device_id', '');
    manejador = async () => json({ data: TOKENS });

    await expect(servidor.deviceAuth()).resolves.toEqual(TOKENS);
    const generado = local.mapa.get('klinario_device_id') ?? '';
    expect(generado).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(plataforma.mapa.has('auth:user_id')).toBe(false);
  });

  test('HTTP no ok, sin data y error de red devuelven null', async () => {
    manejador = async () => json({ error: 'x' }, 500);
    expect(await servidor.deviceAuth()).toBeNull();

    // reused device id now exists in localStorage; body without data
    manejador = async () => json({});
    expect(await servidor.deviceAuth()).toBeNull();

    manejador = async () => {
      throw new Error('red caída');
    };
    expect(await servidor.deviceAuth()).toBeNull();
  });
});

describe('servidor: refreshTokens y logout', () => {
  test('sin refresh token no llama a la red', async () => {
    expect(await servidor.refreshTokens()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('refresh ok guarda tokens; sin data devuelve null; user_id no se toca', async () => {
    plataforma.mapa.set('auth:refresh_token', 'ref-viejo');
    manejador = async () => json({ data: TOKENS });
    await expect(servidor.refreshTokens()).resolves.toEqual(TOKENS);
    expect(plataforma.mapa.get('auth:access_token')).toBe('acc-1');
    expect(cuerpoDeLaLlamada(0).cuerpo).toEqual({ refresh_token: 'ref-viejo' });

    manejador = async () => json({});
    expect(await servidor.refreshTokens()).toBeNull();
  });

  test('refresh no ok borra la sesión; error de red devuelve null sin borrar', async () => {
    plataforma.mapa.set('auth:refresh_token', 'ref-viejo');
    plataforma.mapa.set('auth:access_token', 'acc-viejo');
    manejador = async () => json({}, 401);
    expect(await servidor.refreshTokens()).toBeNull();
    expect(plataforma.mapa.has('auth:access_token')).toBe(false);
    expect(plataforma.mapa.has('auth:refresh_token')).toBe(false);

    plataforma.mapa.set('auth:refresh_token', 'ref-viejo');
    manejador = async () => {
      throw new Error('sin red');
    };
    expect(await servidor.refreshTokens()).toBeNull();
    expect(plataforma.mapa.get('auth:refresh_token')).toBe('ref-viejo');
  });

  test('logout con y sin refresh borra todo, incluso si la red falla', async () => {
    const sembrar = () => {
      plataforma.mapa.set('auth:access_token', 'a');
      plataforma.mapa.set('auth:refresh_token', 'r');
      plataforma.mapa.set('auth:user_id', 'u');
      plataforma.mapa.set('auth:metodo', 'otp');
      plataforma.mapa.set('auth:email', 'e');
      plataforma.mapa.set('auth:sesion_cerrada', '1');
    };

    sembrar();
    manejador = async () => json({});
    await servidor.logout();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(plataforma.mapa.size).toBe(0);

    sembrar();
    fetchMock.mockClear();
    manejador = async () => {
      throw new Error('sin red');
    };
    await servidor.logout();
    expect(plataforma.mapa.size).toBe(0);

    plataforma.mapa.set('auth:access_token', 'a');
    fetchMock.mockClear();
    await servidor.logout(); // sin refresh: ni fetch ni error
    expect(fetchMock).not.toHaveBeenCalled();
    expect(plataforma.mapa.size).toBe(0);
  });
});

// ── servidor: OTP ────────────────────────────────────────────────────

describe('servidor: OTP', () => {
  test('otpRequest ok pasa el Bearer solo si hay token y devuelve user_id/dev_code', async () => {
    manejador = async () => json({ data: { ok: true, user_id: 'u-1', dev_code: '123456' } });
    await expect(servidor.otpRequest('a@b.c')).resolves.toEqual({
      ok: true,
      user_id: 'u-1',
      dev_code: '123456',
    });
    expect((cuerpoDeLaLlamada(0).init.headers as Record<string, string>).authorization).toBeUndefined();

    fetchMock.mockClear();
    await servidor.otpRequest('a@b.c', 'tok-x');
    expect((cuerpoDeLaLlamada(0).init.headers as Record<string, string>).authorization).toBe('Bearer tok-x');
    expect(cuerpoDeLaLlamada(0).url).toContain('/api/auth/otp/request');
  });

  test('otpRequest no ok expone code/message y cae a Error genérico; red caída avisa', async () => {
    manejador = async () => json({ error: { code: 'rate_limited', message: 'Espera' } }, 429);
    await expect(servidor.otpRequest('a@b.c')).resolves.toEqual({
      ok: false,
      code: 'rate_limited',
      error: 'Espera',
    });

    manejador = async () => json({}, 500);
    await expect(servidor.otpRequest('a@b.c')).resolves.toEqual({ ok: false, code: undefined, error: 'Error' });

    manejador = async () => {
      throw new Error('caído');
    };
    await expect(servidor.otpRequest('a@b.c')).resolves.toEqual({
      ok: false,
      error: 'Sin conexión con el servidor.',
    });
  });

  test('otpVerify ok guarda sesión otp con el email del servidor, o el del argumento', async () => {
    manejador = async () => json({ data: { ...TOKENS, user_id: 'u-2', email: 'servidor@x.y' } });
    await expect(servidor.otpVerify('arg@x.y', '654321')).resolves.toEqual({ ok: true, tokens: { ...TOKENS, user_id: 'u-2', email: 'servidor@x.y' } });
    expect(plataforma.mapa.get('auth:metodo')).toBe('otp');
    expect(plataforma.mapa.get('auth:email')).toBe('servidor@x.y');
    expect(plataforma.mapa.get('auth:user_id')).toBe('u-2');
    expect(cuerpoDeLaLlamada(0).url).toContain('/api/auth/otp/verify');

    plataforma.mapa.clear();
    fetchMock.mockClear();
    manejador = async () => json({ data: TOKENS });
    await expect(servidor.otpVerify('arg@x.y', '654321')).resolves.toEqual({ ok: true, tokens: TOKENS });
    expect(plataforma.mapa.get('auth:email')).toBe('arg@x.y');
    expect(plataforma.mapa.has('auth:user_id')).toBe(false);
  });

  test('otpVerify sin data, no ok con/sin code y red caída devuelven el fallo', async () => {
    manejador = async () => json({});
    await expect(servidor.otpVerify('a@b.c', '1')).resolves.toEqual({ ok: false });

    manejador = async () => json({ error: { code: 'bad_code' } }, 401);
    await expect(servidor.otpVerify('a@b.c', '1')).resolves.toEqual({ ok: false, code: 'bad_code' });

    manejador = async () => new Response('no-json', { status: 401 });
    await expect(servidor.otpVerify('a@b.c', '1')).resolves.toEqual({ ok: false, code: undefined });

    manejador = async () => {
      throw new Error('sin red');
    };
    await expect(servidor.otpVerify('a@b.c', '1')).resolves.toEqual({ ok: false });
  });

  test('migrarAEmail sin token no llama; con token delega en otpRequest', async () => {
    await expect(servidor.migrarAEmail('a@b.c')).resolves.toEqual({ ok: false, error: 'No autenticado' });
    expect(fetchMock).not.toHaveBeenCalled();

    plataforma.mapa.set('auth:access_token', 'acc-mig');
    manejador = async () => json({ data: { ok: true, user_id: 'u-3' } });
    await expect(servidor.migrarAEmail('a@b.c')).resolves.toMatchObject({ ok: true, user_id: 'u-3' });
    expect((cuerpoDeLaLlamada(0).init.headers as Record<string, string>).authorization).toBe('Bearer acc-mig');
  });
});

// ── servidor: passkeys ───────────────────────────────────────────────

describe('servidor: passkeys opciones y verificación', () => {
  test('registerOptions/loginOptions: ok con data, sin data, no ok y red caída', async () => {
    const datosReg = { options: { publicKey: {} }, user_id: 'u-1', is_new: true };
    manejador = async () => json({ data: datosReg });
    await expect(servidor.passkeyRegisterOptions('tok')).resolves.toEqual(datosReg);
    expect((cuerpoDeLaLlamada(0).init.headers as Record<string, string>).authorization).toBe('Bearer tok');

    manejador = async () => json({});
    expect(await servidor.passkeyRegisterOptions()).toBeNull();
    manejador = async () => json({}, 500);
    expect(await servidor.passkeyRegisterOptions()).toBeNull();
    manejador = async () => {
      throw new Error('x');
    };
    expect(await servidor.passkeyRegisterOptions()).toBeNull();

    const datosLogin = { options: { publicKey: {} }, challenge_id: 'ch-1' };
    manejador = async () => json({ data: datosLogin });
    await expect(servidor.passkeyLoginOptions()).resolves.toEqual(datosLogin);
    manejador = async () => json({}, 500);
    expect(await servidor.passkeyLoginOptions()).toBeNull();
    manejador = async () => json({});
    expect(await servidor.passkeyLoginOptions()).toBeNull();
    manejador = async () => {
      throw new Error('x');
    };
    expect(await servidor.passkeyLoginOptions()).toBeNull();
  });

  test('registerVerify guarda passkey con/sin user_id; loginVerify igual; fallos a null', async () => {
    manejador = async () => json({ data: { ...TOKENS, user_id: 'u-5', recovery_codes: ['AA', 'BB'] } });
    await expect(servidor.passkeyRegisterVerify('u-5', { id: 'c1' }, 'tok')).resolves.toMatchObject({
      recovery_codes: ['AA', 'BB'],
    });
    expect(plataforma.mapa.get('auth:metodo')).toBe('passkey');
    expect(plataforma.mapa.get('auth:user_id')).toBe('u-5');
    expect(cuerpoDeLaLlamada(0).cuerpo).toEqual({ user_id: 'u-5', response: { id: 'c1' } });

    plataforma.mapa.clear();
    manejador = async () => json({ data: TOKENS });
    await expect(servidor.passkeyRegisterVerify('u-5', {})).resolves.toEqual(TOKENS);
    expect(plataforma.mapa.has('auth:user_id')).toBe(false);

    manejador = async () => json({}, 401);
    expect(await servidor.passkeyRegisterVerify('u-5', {})).toBeNull();
    manejador = async () => {
      throw new Error('x');
    };
    expect(await servidor.passkeyRegisterVerify('u-5', {})).toBeNull();

    plataforma.mapa.clear();
    manejador = async () => json({ data: { ...TOKENS, user_id: 'u-6' } });
    await expect(servidor.passkeyLoginVerify('ch-9', { id: 'c2' })).resolves.toMatchObject(TOKENS);
    expect(plataforma.mapa.get('auth:metodo')).toBe('passkey');
    expect(plataforma.mapa.get('auth:user_id')).toBe('u-6');
    expect(fetchMock.mock.calls.at(-1)![0]).toContain('/api/auth/passkey/login/verify');
    expect(cuerpoDeLaLlamada(fetchMock.mock.calls.length - 1).cuerpo).toEqual({
      challenge_id: 'ch-9',
      response: { id: 'c2' },
    });

    manejador = async () => json({}, 401);
    expect(await servidor.passkeyLoginVerify('ch-9', {})).toBeNull();
    manejador = async () => {
      throw new Error('x');
    };
    expect(await servidor.passkeyLoginVerify('ch-9', {})).toBeNull();
  });
});

function bytes(...valores: number[]): ArrayBuffer {
  return new Uint8Array(valores).buffer;
}

function instalarCredenciales(create: () => Promise<unknown>, get: () => Promise<unknown>) {
  vi.stubGlobal('navigator', {
    credentials: {
      create: vi.fn(async () => create()),
      get: vi.fn(async () => get()),
    },
  });
}

describe('servidor: registrarPasskey / loginConPasskey (WebAuthn)', () => {
  test('registrar convierte challenge/user.id (padding %4=2 y %4=3) y serializa la credencial', async () => {
    const credencial = {
      id: 'cred-1',
      rawId: bytes(251, 255, 0),
      type: 'public-key',
      response: {
        clientDataJSON: bytes(1, 2, 3),
        attestationObject: bytes(4, 5),
        getTransports: () => ['usb', 'internal'],
      },
    };
    instalarCredenciales(async () => credencial, async () => credencial);
    let orden = 0;
    manejador = async (url) => {
      orden += 1;
      if (url.includes('/options')) {
        return json({
          data: {
            options: { publicKey: { challenge: 'YQ', user: { id: 'YWI' } } },
            user_id: 'u-7',
            is_new: false,
          },
        });
      }
      return json({ data: { ...TOKENS, recovery_codes: ['R1'] } });
    };

    await expect(servidor.registrarPasskey()).resolves.toEqual({ recovery_codes: ['R1'] });
    expect(orden).toBe(2);
    const envio = cuerpoDeLaLlamada(1).cuerpo;
    expect(envio.user_id).toBe('u-7');
    const respuesta = envio.response as Record<string, unknown>;
    expect(respuesta.rawId).not.toMatch(/[+/=]/);
    expect(respuesta.response).toMatchObject({ transports: ['usb', 'internal'] });
  });

  test('registrar sin getTransports usa [] y challenge %4=0; create que falla da null', async () => {
    const credencial = {
      id: 'cred-2',
      rawId: bytes(9, 9),
      type: 'public-key',
      response: { clientDataJSON: bytes(1), attestationObject: bytes(2) },
    };
    instalarCredenciales(async () => credencial, async () => credencial);
    manejador = async (url) =>
      url.includes('/options')
        ? json({ data: { options: { publicKey: { challenge: 'YWJj', user: { id: 'YWJjZA' } } }, user_id: 'u-8', is_new: true } })
        : json({ data: TOKENS });

    await expect(servidor.registrarPasskey()).resolves.toEqual({ recovery_codes: undefined });

    instalarCredenciales(async () => {
      throw new Error('cancelado');
    }, async () => credencial);
    await expect(servidor.registrarPasskey()).resolves.toBeNull();

    instalarCredenciales(async () => credencial, async () => credencial);
    manejador = async () => json({}, 500);
    await expect(servidor.registrarPasskey()).resolves.toBeNull();
  });

  test('login con userHandle presente lo serializa; get que falla da null', async () => {
    const credencial = {
      id: 'cred-3',
      rawId: bytes(7),
      type: 'public-key',
      response: {
        clientDataJSON: bytes(1),
        authenticatorData: bytes(2),
        signature: bytes(3),
        userHandle: bytes(251, 255),
      },
    };
    instalarCredenciales(async () => credencial, async () => credencial);
    manejador = async (url) =>
      url.includes('/options')
        ? json({ data: { options: { publicKey: { challenge: 'YQ' } }, challenge_id: 'ch-3' } })
        : json({ data: TOKENS });

    await expect(servidor.loginConPasskey()).resolves.toEqual(TOKENS);
    const envio = cuerpoDeLaLlamada(1).cuerpo;
    expect(envio.challenge_id).toBe('ch-3');
    const respuesta = envio.response as { response: Record<string, unknown> };
    expect(respuesta.response.userHandle).not.toMatch(/[+/=]/);
    expect(typeof respuesta.response.userHandle).toBe('string');
  });

  test('login con userHandle null serializa null; verify fallido y options fallidas dan null', async () => {
    const credencial = {
      id: 'cred-4',
      rawId: bytes(7),
      type: 'public-key',
      response: {
        clientDataJSON: bytes(1),
        authenticatorData: bytes(2),
        signature: bytes(3),
        userHandle: null,
      },
    };
    instalarCredenciales(async () => credencial, async () => credencial);
    manejador = async (url) =>
      url.includes('/options')
        ? json({ data: { options: { publicKey: { challenge: 'YWI' } }, challenge_id: 'ch-4' } })
        : json({ data: TOKENS });

    await expect(servidor.loginConPasskey()).resolves.toEqual(TOKENS);
    const respuesta = cuerpoDeLaLlamada(1).cuerpo.response as { response: Record<string, unknown> };
    expect(respuesta.response.userHandle).toBeNull();

    instalarCredenciales(async () => credencial, async () => {
      throw new Error('cancelado');
    });
    await expect(servidor.loginConPasskey()).resolves.toBeNull();

    instalarCredenciales(async () => credencial, async () => credencial);
    manejador = async () => json({}, 500);
    await expect(servidor.loginConPasskey()).resolves.toBeNull();
  });
});

// ── servidor: handoff y navegador ────────────────────────────────────

describe('servidor: abrirNavegador', () => {
  test('en web usa window.open; si lanza, false', async () => {
    const abrir = vi.fn(() => ({}));
    vi.stubGlobal('window', { open: abrir });
    await expect(servidor.abrirNavegador('https://ejemplo.test/x')).resolves.toBe(true);
    expect(abrir).toHaveBeenCalledWith('https://ejemplo.test/x', '_blank', 'noopener,noreferrer');

    vi.stubGlobal('window', {
      open: () => {
        throw new Error('bloqueado');
      },
    });
    await expect(servidor.abrirNavegador('https://ejemplo.test/x')).resolves.toBe(false);
  });

  test('en android/ios usa el plugin Browser; si rechaza, false', async () => {
    cap.plataforma = 'android';
    await expect(servidor.abrirNavegador('https://ejemplo.test/y')).resolves.toBe(true);
    expect(cap.browserOpen).toHaveBeenCalledWith({ url: 'https://ejemplo.test/y' });

    cap.browserOpen.mockRejectedValueOnce(new Error('sin plugin'));
    await expect(servidor.abrirNavegador('https://ejemplo.test/y')).resolves.toBe(false);

    cap.plataforma = 'ios';
    await expect(servidor.abrirNavegador('https://ejemplo.test/y')).resolves.toBe(true);
  });
});

const HANDOFF = {
  device_code: 'dev-code-1',
  login_url: 'https://klinario.test/login',
  expires_in: 300,
  interval: 2,
};

describe('servidor: handoff', () => {
  test('iniciar guarda verifier/device en sessionStorage; fallos dan null', async () => {
    manejador = async () => json({ data: HANDOFF });
    await expect(servidor.iniciarHandoff()).resolves.toEqual(HANDOFF);
    expect(sesion.mapa.get('handoff:device')).toBe('dev-code-1');
    expect((sesion.mapa.get('handoff:verifier') ?? '').length).toBeGreaterThan(20);
    expect(cuerpoDeLaLlamada(0).url).toContain('/api/auth/handoff/start');
    expect(String(cuerpoDeLaLlamada(0).cuerpo.code_challenge)).toMatch(/^[0-9a-f]{64}$/);

    manejador = async () => json({}, 500);
    expect(await servidor.iniciarHandoff()).toBeNull();
    manejador = async () => json({});
    expect(await servidor.iniciarHandoff()).toBeNull();
    manejador = async () => {
      throw new Error('sin red');
    };
    expect(await servidor.iniciarHandoff()).toBeNull();
  });

  test('consultar sin verifier/device da error; si sessionStorage lanza, error', async () => {
    await expect(servidor.consultarHandoff()).resolves.toEqual({ estado: 'error' });
    sesion.mapa.set('handoff:verifier', 'v1');
    await expect(servidor.consultarHandoff()).resolves.toEqual({ estado: 'error' });

    const lanzadora = {
      getItem: () => {
        throw new Error('denegado');
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    vi.stubGlobal('sessionStorage', lanzadora);
    await expect(servidor.consultarHandoff()).resolves.toEqual({ estado: 'error' });
  });

  test('consultar 410 expira y limpia; HTTP no ok da error; pending no guarda nada', async () => {
    sesion.mapa.set('handoff:verifier', 'v1');
    sesion.mapa.set('handoff:device', 'd1');

    manejador = async () => json({ error: 'gone' }, 410);
    await expect(servidor.consultarHandoff()).resolves.toEqual({ estado: 'expirado' });
    expect(sesion.mapa.has('handoff:verifier')).toBe(false);

    sesion.mapa.set('handoff:verifier', 'v1');
    sesion.mapa.set('handoff:device', 'd1');
    manejador = async () => json({}, 500);
    await expect(servidor.consultarHandoff()).resolves.toEqual({ estado: 'error' });

    manejador = async () => json({ data: { status: 'pending' } });
    await expect(servidor.consultarHandoff()).resolves.toEqual({ estado: 'pendiente' });
    expect(sesion.mapa.get('handoff:device')).toBe('d1');
  });

  test('consultar ok con tokens guarda sesión handoff y limpia; con email/user_id los guarda', async () => {
    sesion.mapa.set('handoff:verifier', 'v1');
    sesion.mapa.set('handoff:device', 'd1');
    manejador = async () =>
      json({ data: { status: 'approved', ...TOKENS, email: 'h@x.y', user_id: 'u-h' } });

    await expect(servidor.consultarHandoff()).resolves.toEqual({ estado: 'ok' });
    expect(plataforma.mapa.get('auth:access_token')).toBe('acc-1');
    expect(plataforma.mapa.get('auth:metodo')).toBe('handoff');
    expect(plataforma.mapa.get('auth:email')).toBe('h@x.y');
    expect(plataforma.mapa.get('auth:user_id')).toBe('u-h');
    expect(sesion.mapa.has('handoff:verifier')).toBe(false);
    expect(cuerpoDeLaLlamada(0).cuerpo).toEqual({ device_code: 'd1', code_verifier: 'v1' });
  });

  test('consultar ok sin email/user_id no los guarda; aprobado sin tokens y red caída dan error', async () => {
    sesion.mapa.set('handoff:verifier', 'v1');
    sesion.mapa.set('handoff:device', 'd1');
    manejador = async () =>
      json({ data: { status: 'approved', ...TOKENS, email: null } });
    await expect(servidor.consultarHandoff()).resolves.toEqual({ estado: 'ok' });
    expect(plataforma.mapa.has('auth:email')).toBe(false);
    expect(plataforma.mapa.has('auth:user_id')).toBe(false);

    sesion.mapa.set('handoff:verifier', 'v1');
    sesion.mapa.set('handoff:device', 'd1');
    manejador = async () => json({ data: { status: 'approved' } });
    await expect(servidor.consultarHandoff()).resolves.toEqual({ estado: 'error' });

    manejador = async () => {
      throw new Error('sin red');
    };
    await expect(servidor.consultarHandoff()).resolves.toEqual({ estado: 'error' });
  });

  test('410 con sessionStorage que no puede limpiar sigue devolviendo expirado', async () => {
    vi.stubGlobal('sessionStorage', {
      getItem: (clave: string) => (clave === 'handoff:verifier' ? 'v1' : 'd1'),
      setItem: () => undefined,
      removeItem: () => {
        throw new Error('denegado');
      },
    });
    manejador = async () => json({}, 410);
    await expect(servidor.consultarHandoff()).resolves.toEqual({ estado: 'expirado' });
  });
});

// ── suscripcion/api ──────────────────────────────────────────────────

async function cargarApiRemota() {
  vi.stubEnv('VITE_KLINARIO_API', 'https://api.test');
  vi.resetModules();
  return import('../src/features/suscripcion/api');
}

function sembrarTokenValido(payload: Record<string, unknown>, datos: Record<string, unknown>) {
  jose.jwtVerify.mockResolvedValue({ payload });
  const token = 'token.entitlement';
  manejador = async () => json({ data: { token, ...datos } });
  return token;
}

describe('suscripcion/api: sin backend (dev)', () => {
  test('leerEntitlement devuelve el derecho activo local', async () => {
    vi.stubEnv('VITE_KLINARIO_API', '');
    vi.stubEnv('PROD', false);
    vi.resetModules();
    const api = await import('../src/features/suscripcion/api');
    const ent = await api.leerEntitlement();
    expect(ent.estado).toBe('licencia');
    expect(ent.expiresAt).toBe(SIN_VENCIMIENTO);
    expect(ent.puedeReplay).toBe(true);
  });
});

describe('suscripcion/api: remoto', () => {
  test('sin access hace deviceAuth y con token válido + features aplica permisos del servidor', async () => {
    const api = await cargarApiRemota();
    let llamadasEntitlement = 0;
    manejador = async (url) => {
      if (url.includes('/api/auth/device')) return json({ data: TOKENS });
      llamadasEntitlement += 1;
      return json({
        data: {
          token: 'tok.ent',
          status: 'active',
          expires_at: FUTURO,
        },
      });
    };
    jose.jwtVerify.mockResolvedValue({
      payload: { status: 'active', exp: FUTURO, features: ['replay', 'export', 42, null] },
    });

    const ent = await api.leerEntitlement();
    expect(ent.estado).toBe('licencia');
    expect(ent.expiresAt).toBe(FUTURO);
    expect(ent.puedeReplay).toBe(true);
    expect(ent.puedeDescargar).toBe(true);
    expect(ent.puedeExportar).toBe(true);
    expect(ent.puedeImportar).toBe(false);
    expect(ent.coachVisible).toBe(false);
    expect(llamadasEntitlement).toBe(1);
    const cache = JSON.parse(local.mapa.get('klinario_entitlement_cache') ?? '{}') as {
      token: string;
    };
    expect(cache.token).toBe('tok.ent');
  });

  test('access vacío y device que no da token usable caen a lectura', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', '');
    manejador = async (url) =>
      url.includes('/api/auth/device')
        ? json({ data: { access_token: '', refresh_token: 'r' } })
        : json({ data: { token: 'tok.ent' } });
    const ent = await api.leerEntitlement();
    expect(ent).toMatchObject({ estado: 'lectura', puedeReplay: false });
    expect(jose.jwtVerify).not.toHaveBeenCalled();
  });

  test('deviceAuth que falla (sin red) también cae a lectura', async () => {
    const api = await cargarApiRemota();
    manejador = async () => {
      throw new Error('sin red');
    };
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura' });
  });

  test('desdeToken: trial con expires_at en string ISO y sin features abre todo', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc');
    const iso = new Date(FUTURO * 1000).toISOString();
    sembrarTokenValido({ status: 123, exp: 'no-num' }, { status: 'trial', expires_at: iso });

    const ent = await api.leerEntitlement();
    expect(ent.estado).toBe('prueba');
    expect(ent.expiresAt).toBe(FUTURO);
    expect(ent.puedeReplay).toBe(true);
    expect(ent.coachVisible).toBe(true);
    expect(ent.diasRestantes).toBeGreaterThan(0);
  });

  test('desdeToken Fase 1: Esencial (none/expired con plan esencial) es licencia con features firmadas', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc');
    sembrarTokenValido(
      { status: 'none', plan: 'esencial', exp: FUTURO, features: ['replay', 'journal', 'import'] },
      { status: 'none', plan: 'esencial', expires_at: null },
    );
    const ent = await api.leerEntitlement();
    expect(ent.estado).toBe('licencia');
    expect(ent.puedeReplay).toBe(true);
    expect(ent.puedeImportar).toBe(true);
    expect(ent.puedeDescargar).toBe(false);
    expect(ent.puedeExportar).toBe(false);
    expect(ent.coachVisible).toBe(false);
  });

  test('desdeToken: expires_at string inválida y null caen a exp del payload', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc');

    sembrarTokenValido({ status: 'active', exp: FUTURO }, { expires_at: 'no-es-fecha' });
    let ent = await api.leerEntitlement();
    expect(ent).toMatchObject({ estado: 'licencia', expiresAt: FUTURO });

    sembrarTokenValido({ status: 'active', exp: FUTURO }, { expires_at: null });
    ent = await api.leerEntitlement();
    expect(ent).toMatchObject({ estado: 'licencia', expiresAt: FUTURO });
  });

  test('desdeToken: vencido más allá de la gracia en el JWT (S5-6) y sin status caen a lectura', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc');
    const pasado = Math.floor(Date.now() / 1000) - 10 * 86_400;

    // S5-6: manda el exp firmado del payload, no el expires_at del cuerpo.
    sembrarTokenValido({ status: 'active', exp: pasado }, { expires_at: FUTURO });
    let ent = await api.leerEntitlement();
    expect(ent).toMatchObject({ estado: 'lectura', expiresAt: pasado, diasRestantes: 0 });
    expect(ent.puedeReplay).toBe(false);

    sembrarTokenValido({}, {});
    ent = await api.leerEntitlement();
    expect(ent.estado).toBe('lectura');
  });

  test('desdeToken: dentro de la gracia de un día sigue activo con 0 días restantes', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc');
    const haceUnaHora = Math.floor(Date.now() / 1000) - 3600;
    // S5-6: el vencimiento que manda es el del JWT firmado.
    sembrarTokenValido({ status: 'active', exp: haceUnaHora }, { expires_at: FUTURO });

    const ent = await api.leerEntitlement();
    expect(ent.estado).toBe('licencia');
    expect(ent.diasRestantes).toBe(0);
  });

  test('401 refresca una vez y reintenta con el token nuevo', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc-viejo');
    plataforma.mapa.set('auth:refresh_token', 'ref-viejo');
    let intentos = 0;
    manejador = async (url, init) => {
      if (url.includes('/api/auth/refresh')) {
        return json({ data: { access_token: 'acc-nuevo', refresh_token: 'ref-nuevo' } });
      }
      intentos += 1;
      if (intentos === 1) return json({}, 401);
      expect((init?.headers as Record<string, string>).authorization).toBe('Bearer acc-nuevo');
      return json({ data: { token: 'tok.ent', status: 'active', expires_at: FUTURO } });
    };
    jose.jwtVerify.mockResolvedValue({ payload: { status: 'active', exp: FUTURO } });

    const ent = await api.leerEntitlement();
    expect(ent.estado).toBe('licencia');
    expect(intentos).toBe(2);
  });

  test('401 sin refresh válido cae a lectura sin reintentar', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc-viejo');
    plataforma.mapa.set('auth:refresh_token', 'ref-viejo');
    let intentos = 0;
    manejador = async (url) => {
      if (url.includes('/api/auth/refresh')) return json({}, 401);
      intentos += 1;
      return json({}, 401);
    };

    const ent = await api.leerEntitlement();
    expect(ent.estado).toBe('lectura');
    expect(intentos).toBe(1);
  });

  test('401 con refresh ok pero segundo fetch caído usa la caché', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc-viejo');
    plataforma.mapa.set('auth:refresh_token', 'ref-viejo');
    local.mapa.set(
      'klinario_entitlement_cache',
      JSON.stringify({ token: 'tok-cache', data: { status: 'active', expires_at: FUTURO } }),
    );
    jose.jwtVerify.mockResolvedValue({ payload: { status: 'active', exp: FUTURO } });
    let intentos = 0;
    manejador = async (url) => {
      if (url.includes('/api/auth/refresh')) return json({ data: TOKENS });
      intentos += 1;
      if (intentos === 1) return json({}, 401);
      throw new Error('caído en el reintento');
    };

    const ent = await api.leerEntitlement();
    expect(ent.estado).toBe('licencia');
    expect(jose.jwtVerify).toHaveBeenCalledWith('tok-cache', expect.anything(), { algorithms: ['EdDSA'] });
  });

  test('HTTP 500 (no 401) cae a lectura; sin token o token vacío no verifica; token inválido tampoco', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc');

    manejador = async () => json({}, 500);
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura' });

    manejador = async () => json({ data: {} });
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura' });
    expect(jose.jwtVerify).not.toHaveBeenCalled();

    manejador = async () => json({ data: { token: '' } });
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura' });
    expect(jose.jwtVerify).not.toHaveBeenCalled();

    manejador = async () => json({});
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura' });

    jose.jwtVerify.mockRejectedValue(new Error('firma mala'));
    manejador = async () => json({ data: { token: 'tok.malo' } });
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura' });
  });

  test('sin red lee la caché verificada: válida, sin data, sin exp y caducada', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc');
    manejador = async () => {
      throw new Error('sin red');
    };

    // caché vacía
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura' });

    // caché válida con data
    local.mapa.set(
      'klinario_entitlement_cache',
      JSON.stringify({ token: 'tok-cache', data: { status: 'active', expires_at: FUTURO } }),
    );
    jose.jwtVerify.mockResolvedValue({ payload: { status: 'active', exp: FUTURO } });
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'licencia', expiresAt: FUTURO });

    // caché sin data: manda el exp del payload
    local.mapa.set('klinario_entitlement_cache', JSON.stringify({ token: 'tok-cache' }));
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'licencia', expiresAt: FUTURO });

    // payload sin exp numérico: no caduca por esa vía y usa expires_at de la data
    local.mapa.set(
      'klinario_entitlement_cache',
      JSON.stringify({ token: 'tok-cache', data: { status: 'trial', expires_at: FUTURO } }),
    );
    jose.jwtVerify.mockResolvedValue({ payload: { status: 'trial' } });
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'prueba', expiresAt: FUTURO });

    // payload caducado en caché
    jose.jwtVerify.mockResolvedValue({
      payload: { status: 'active', exp: Math.floor(Date.now() / 1000) - 10 },
    });
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura' });

    // token de caché con firma mala
    jose.jwtVerify.mockRejectedValue(new Error('mala firma'));
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura' });

    // caché corrupta
    local.mapa.set('klinario_entitlement_cache', '{no-json');
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura' });
  });

  test('un fallo inesperado en la capa remota cae a lectura (catch exterior)', async () => {
    const api = await cargarApiRemota();
    plataforma.leer.mockImplementationOnce(async () => {
      throw new Error('secureStorage roto');
    });
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura', puedeReplay: false });
  });

  test('S5-4: tras cerrar sesion suave, leerEntitlement sin red no resucita el derecho desde la cache', async () => {
    const api = await cargarApiRemota();
    // Sesion real de un usuario con derecho cacheado valido.
    plataforma.mapa.set('auth:access_token', 'acc');
    plataforma.mapa.set('auth:metodo', 'otp');
    local.mapa.set(
      'klinario_entitlement_cache',
      JSON.stringify({ token: 'tok-cache', data: { status: 'active', expires_at: FUTURO } }),
    );
    jose.jwtVerify.mockResolvedValue({ payload: { status: 'active', exp: FUTURO } });
    manejador = async () => {
      throw new Error('sin red');
    };

    // Antes de cerrar: la cache verificada da licencia (comportamiento actual).
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'licencia' });

    await servidor.cerrarSesionSuave();
    // Tras cerrar: lectura, no licencia resucitada desde la cache.
    expect(await api.leerEntitlement()).toMatchObject({ estado: 'lectura', puedeReplay: false });
  });

  test('S5-4: olvidar (logout) borra tokens y la cache; cerrar suave conserva el reingreso sin codigo', async () => {
    const api = await cargarApiRemota();
    plataforma.mapa.set('auth:access_token', 'acc');
    plataforma.mapa.set('auth:refresh_token', 'ref');
    plataforma.mapa.set('auth:metodo', 'otp');
    plataforma.mapa.set('auth:email', 'u@x.y');
    local.mapa.set(
      'klinario_entitlement_cache',
      JSON.stringify({ token: 'tok-cache', data: { status: 'active', expires_at: FUTURO } }),
    );
    jose.jwtVerify.mockResolvedValue({ payload: { status: 'active', exp: FUTURO } });
    manejador = async () => {
      throw new Error('sin red');
    };

    await servidor.logout();
    expect(plataforma.mapa.has('auth:access_token')).toBe(false);
    expect(plataforma.mapa.has('auth:refresh_token')).toBe(false);
    expect(local.mapa.has('klinario_entitlement_cache')).toBe(false);
    expect(await servidor.sesionCerrada()).toBe(false);
  });

  test('con PROD y sin VITE_KLINARIO_API usa el worker desplegado por defecto', async () => {
    vi.stubEnv('PROD', true);
    vi.resetModules();
    const api = await import('../src/features/suscripcion/api');
    const servidorProd = await import('../src/auth/servidor');
    expect(servidorProd.servidorConfigurado()).toBe(true);

    plataforma.mapa.set('auth:access_token', 'acc');
    let urlVista = '';
    manejador = async (url) => {
      urlVista = url;
      return json({ data: { token: 'tok.ent', status: 'active', expires_at: FUTURO } });
    };
    jose.jwtVerify.mockResolvedValue({ payload: { status: 'active', exp: FUTURO } });

    const ent = await api.leerEntitlement();
    expect(ent.estado).toBe('licencia');
    expect(urlVista).toBe('https://klinario-saas.yurislay9.workers.dev/api/entitlement');
  });
});

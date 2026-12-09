import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// ── Mocks en el borde ────────────────────────────────────────────────

const keystore = vi.hoisted(() => {
  const mapa = new Map<string, unknown>();
  return {
    mapa,
    get: vi.fn(async (clave: string): Promise<unknown> => mapa.get(clave)),
    set: vi.fn(async (clave: string, valor: string) => {
      mapa.set(clave, valor);
    }),
    remove: vi.fn(async (clave: string) => {
      mapa.delete(clave);
    }),
  };
});
vi.mock('@aparajita/capacitor-secure-storage', () => ({
  SecureStorage: { get: keystore.get, set: keystore.set, remove: keystore.remove },
}));

const cap = vi.hoisted(() => ({ plataforma: 'web' }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => cap.plataforma },
}));

import { AndroidKeystoreStorage } from '../src/platform/android-keystore';
import { AndroidBiometric } from '../src/platform/android-biometric';
import { DesktopBiometric } from '../src/platform/desktop-biometric';
import { DesktopSafeStorage } from '../src/platform/desktop-safestorage';
import {
  almacenarConReintento,
  conReintento,
  esErrorTransiente,
} from '../src/platform/retry';
import { SecureStorageResiliente } from '../src/platform/storage-resiliente';
import { WebBiometric } from '../src/platform/web-biometric';
import { WebCryptoStorage } from '../src/platform/web-crypto';
import type { SecureStorage } from '../src/platform/index';

let secuencia = 0;
function claveUnica(prefijo: string): string {
  secuencia += 1;
  return `${prefijo}-${secuencia}`;
}

beforeEach(() => {
  keystore.mapa.clear();
  keystore.get.mockClear();
  keystore.set.mockClear();
  keystore.remove.mockClear();
  cap.plataforma = 'web';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.restoreAllMocks();
});

// ── retry ────────────────────────────────────────────────────────────

describe('platform/retry: conReintento', () => {
  test('devuelve el resultado al primer intento sin llamar a onReintento', async () => {
    const alReintentar = vi.fn();
    await expect(conReintento(async () => 42, { delayBaseMs: 1, onReintento: alReintentar })).resolves.toBe(42);
    expect(alReintentar).not.toHaveBeenCalled();
  });

  test('reintenta con onReintento hasta lograrlo', async () => {
    let intentos = 0;
    const alReintentar = vi.fn();
    const resultado = await conReintento(
      async () => {
        intentos += 1;
        if (intentos < 3) throw new Error('busy');
        return 'listo';
      },
      { delayBaseMs: 1, delayMaxMs: 5, onReintento: alReintentar },
    );
    expect(resultado).toBe('listo');
    expect(intentos).toBe(3);
    expect(alReintentar).toHaveBeenCalledTimes(2);
    expect(alReintentar.mock.calls[0]?.[0]).toBe(1);
    expect((alReintentar.mock.calls[0]?.[1] as Error).message).toBe('busy');
  });

  test('agotados los intentos relanza el último error', async () => {
    let intentos = 0;
    await expect(
      conReintento(
        async () => {
          intentos += 1;
          throw new Error(`fallo-${intentos}`);
        },
        { maxIntentos: 3, delayBaseMs: 1, delayMaxMs: 5 },
      ),
    ).rejects.toThrow('fallo-3');
    expect(intentos).toBe(3);
  });

  test('reintentarSi=false corta en el primer error sin reintentar', async () => {
    let intentos = 0;
    const alReintentar = vi.fn();
    await expect(
      conReintento(
        async () => {
          intentos += 1;
          throw new Error('invalid');
        },
        { delayBaseMs: 1, reintentarSi: () => false, onReintento: alReintentar },
      ),
    ).rejects.toThrow('invalid');
    expect(intentos).toBe(1);
    expect(alReintentar).not.toHaveBeenCalled();
  });

  test('respeta delayMaxMs como techo del backoff', async () => {
    let intentos = 0;
    const inicio = Date.now();
    await expect(
      conReintento(
        async () => {
          intentos += 1;
          if (intentos < 3) throw new Error('busy');
          return intentos;
        },
        { delayBaseMs: 10_000, delayMaxMs: 3 },
      ),
    ).resolves.toBe(3);
    expect(Date.now() - inicio).toBeLessThan(500);
  });
});

describe('platform/retry: esErrorTransiente', () => {
  test('marca transientes conocidos y no reintentables conocidos', () => {
    for (const mensaje of ['QuotaExceeded', 'database is locked', 'disk busy', 'network down', 'request Timeout']) {
      expect(esErrorTransiente(new Error(mensaje)), mensaje).toBe(true);
    }
    for (const mensaje of ['Permission denied', 'Invalid argument', 'not found: x']) {
      expect(esErrorTransiente(new Error(mensaje)), mensaje).toBe(false);
    }
    expect(esErrorTransiente(new Error('otro error cualquiera'))).toBe(true);
    expect(esErrorTransiente('cadena suelta')).toBe(true);
    expect(esErrorTransiente(null)).toBe(true);
    expect(esErrorTransiente(undefined)).toBe(true);
  });
});

describe('platform/retry: almacenarConReintento', () => {
  test('usa esErrorTransiente por defecto: no reintenta invalid, sí busy', async () => {
    let intentos = 0;
    await expect(
      almacenarConReintento(
        async () => {
          intentos += 1;
          throw new Error('invalid key');
        },
        { delayBaseMs: 1 },
      ),
    ).rejects.toThrow('invalid key');
    expect(intentos).toBe(1);

    intentos = 0;
    await expect(
      almacenarConReintento(async () => {
        intentos += 1;
        if (intentos < 2) throw new Error('database busy');
        return 'ok';
      }, { delayBaseMs: 1 }),
    ).resolves.toBe('ok');
    expect(intentos).toBe(2);
  });

  test('las opciones del llamante mandan sobre los defaults', async () => {
    let intentos = 0;
    await expect(
      almacenarConReintento(
        async () => {
          intentos += 1;
          throw new Error('invalid key');
        },
        { delayBaseMs: 1, reintentarSi: () => true, maxIntentos: 2 },
      ),
    ).rejects.toThrow('invalid key');
    expect(intentos).toBe(2);
  });
});

// ── storage-resiliente ───────────────────────────────────────────────

function almacenamientoCasero(inicial: Record<string, string> = {}) {
  const mapa = new Map<string, string>(Object.entries(inicial));
  const casero: SecureStorage & { mapa: Map<string, string> } = {
    mapa,
    guardar: vi.fn(async (clave: string, valor: string) => {
      mapa.set(clave, valor);
    }),
    leer: vi.fn(async (clave: string) => mapa.get(clave) ?? null),
    borrar: vi.fn(async (clave: string) => {
      mapa.delete(clave);
    }),
  };
  return casero;
}

describe('platform/storage-resiliente', () => {
  test('guardar/leer/borrar delegan y verifican', async () => {
    const inner = almacenamientoCasero();
    const storage = new SecureStorageResiliente(inner);
    await storage.guardar('k', 'v');
    await expect(storage.leer('k')).resolves.toBe('v');
    await storage.borrar('k');
    await expect(storage.leer('k')).resolves.toBeNull();
  });

  test('guardar detecta una escritura que no persiste y reintenta hasta rendirse', async () => {
    const inner = almacenamientoCasero();
    inner.leer = vi.fn(async () => 'otro-valor');
    const storage = new SecureStorageResiliente(inner);
    await expect(storage.guardar('k', 'v')).rejects.toThrow(/Verificación fallida/);
    expect(inner.guardar).toHaveBeenCalledTimes(3);
  });

  test('guardar se recupera si la primera verificación falla y la segunda pasa', async () => {
    const inner = almacenamientoCasero();
    const leerReal = inner.leer.bind(inner);
    let lecturas = 0;
    inner.leer = vi.fn(async (clave: string) => {
      lecturas += 1;
      return lecturas === 1 ? 'viejo' : leerReal(clave);
    });
    const storage = new SecureStorageResiliente(inner);
    await expect(storage.guardar('k', 'v2')).resolves.toBeUndefined();
    expect(inner.mapa.get('k')).toBe('v2');
  });

  test('borrar detecta un borrado que no se confirma', async () => {
    const inner = almacenamientoCasero({ k: 'v' });
    inner.leer = vi.fn(async () => 'v');
    const storage = new SecureStorageResiliente(inner);
    await expect(storage.borrar('k')).rejects.toThrow(/no se pudo borrar/);
  });

  test('leer reintenta ante un fallo transiente del inner', async () => {
    const inner = almacenamientoCasero({ k: 'v' });
    const leerReal = inner.leer.bind(inner);
    let intentos = 0;
    inner.leer = vi.fn(async (clave: string) => {
      intentos += 1;
      if (intentos === 1) throw new Error('busy');
      return leerReal(clave);
    });
    const storage = new SecureStorageResiliente(inner);
    await expect(storage.leer('k')).resolves.toBe('v');
  });
});

// ── web-crypto ───────────────────────────────────────────────────────

describe('platform/web-crypto: ruta cifrada (fake-indexeddb)', () => {
  test('roundtrip guardar/leer/borrar con unicode', async () => {
    const storage = new WebCryptoStorage();
    const clave = claveUnica('cifrada');
    await storage.guardar(clave, 'secreto-ñ-🚀');
    await expect(storage.leer(clave)).resolves.toBe('secreto-ñ-🚀');
    await storage.borrar(clave);
    await expect(storage.leer(clave)).resolves.toBeNull();
  });

  test('leer una clave inexistente devuelve null', async () => {
    const storage = new WebCryptoStorage();
    await expect(storage.leer(claveUnica('ausente'))).resolves.toBeNull();
  });
});

describe('platform/web-crypto: respaldo sin IndexedDB', () => {
  function localStorageFalso() {
    const mapa = new Map<string, string>();
    return {
      mapa,
      falso: {
        getItem: vi.fn((clave: string) => mapa.get(clave) ?? null),
        setItem: vi.fn((clave: string, valor: string) => {
          mapa.set(clave, valor);
        }),
        removeItem: vi.fn((clave: string) => {
          mapa.delete(clave);
        }),
      },
    };
  }

  test('sin indexedDB guarda en localStorage codificado y lee de ahí', async () => {
    const ls = localStorageFalso();
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('localStorage', ls.falso);
    const storage = new WebCryptoStorage();
    const clave = claveUnica('respaldo');

    await storage.guardar(clave, 'valor-respaldo');
    expect(ls.mapa.get(`klinario-secure:${clave}`)).toBeTruthy();
    expect(ls.mapa.get(`klinario-secure:${clave}`)).not.toContain('valor-respaldo');
    await expect(storage.leer(clave)).resolves.toBe('valor-respaldo');

    await storage.borrar(clave);
    expect(ls.mapa.has(`klinario-secure:${clave}`)).toBe(false);
    await expect(storage.leer(clave)).resolves.toBeNull();
  });

  test('sin crypto.subtle también cae al respaldo', async () => {
    const ls = localStorageFalso();
    const cryptoReal = globalThis.crypto;
    vi.stubGlobal('crypto', { ...cryptoReal, subtle: undefined });
    vi.stubGlobal('localStorage', ls.falso);
    const storage = new WebCryptoStorage();
    const clave = claveUnica('sin-subtle');
    await storage.guardar(clave, 'v2');
    await expect(storage.leer(clave)).resolves.toBe('v2');
    vi.stubGlobal('crypto', cryptoReal);
  });

  test('localStorage que lanza: queda la memoria del módulo', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const storage = new WebCryptoStorage();
    const clave = claveUnica('memoria');
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denegado');
      },
      setItem: () => {
        throw new Error('denegado');
      },
      removeItem: () => {
        throw new Error('denegado');
      },
    });
    await storage.guardar(clave, 'en-memoria');
    await expect(storage.leer(clave)).resolves.toBe('en-memoria');
    await storage.borrar(clave);
    await expect(storage.leer(clave)).resolves.toBeNull();
  });

  test('sin localStorage ni memoria previa: leer devuelve null', async () => {
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('localStorage', undefined);
    const storage = new WebCryptoStorage();
    await expect(storage.leer(claveUnica('nunca'))).resolves.toBeNull();
  });
});

// ── desktop-safestorage ──────────────────────────────────────────────

describe('platform/desktop-safestorage', () => {
  function instalarDesktopSecure(parcial: Record<string, unknown>) {
    const ds = {
      disponible: vi.fn(async () => true),
      guardar: vi.fn(async () => undefined),
      leer: vi.fn(async () => null),
      borrar: vi.fn(async () => undefined),
      ...parcial,
    };
    vi.stubGlobal('window', { desktopSecure: ds, location: { origin: 'https://test.local' } });
    return ds;
  }

  test('sin window.desktopSecure usa el respaldo WebCrypto (roundtrip)', async () => {
    vi.stubGlobal('window', {});
    const storage = new DesktopSafeStorage();
    const clave = claveUnica('desk-fallback');
    await storage.guardar(clave, 'valor-desk');
    await expect(storage.leer(clave)).resolves.toBe('valor-desk');
    await storage.borrar(clave);
  });

  test('con desktopSecure disponible guarda/lee/borra por IPC', async () => {
    const mapa = new Map<string, string>();
    const ds = instalarDesktopSecure({
      guardar: vi.fn(async (clave: string, valor: string) => {
        mapa.set(clave, valor);
      }),
      leer: vi.fn(async (clave: string) => mapa.get(clave) ?? null),
      borrar: vi.fn(async (clave: string) => {
        mapa.delete(clave);
      }),
    });
    const storage = new DesktopSafeStorage();
    await storage.guardar('k', 'v');
    await expect(storage.leer('k')).resolves.toBe('v');
    await storage.borrar('k');
    await expect(storage.leer('k')).resolves.toBeNull();
    expect(ds.guardar).toHaveBeenCalledWith('k', 'v');
  });

  test('si disponible() devuelve false cae al respaldo', async () => {
    const ds = instalarDesktopSecure({ disponible: vi.fn(async () => false) });
    const storage = new DesktopSafeStorage();
    const clave = claveUnica('desk-nodisponible');
    await storage.guardar(clave, 'respaldo-x');
    expect(ds.guardar).not.toHaveBeenCalled();
    await expect(storage.leer(clave)).resolves.toBe('respaldo-x');
  });

  test('si disponible() lanza o guardar lanza, cae al respaldo sin perder el valor', async () => {
    instalarDesktopSecure({
      disponible: vi.fn(async () => {
        throw new Error('ipc roto');
      }),
    });
    const storage = new DesktopSafeStorage();
    const clave = claveUnica('desk-error');
    await storage.guardar(clave, 'respaldo-y');
    await expect(storage.leer(clave)).resolves.toBe('respaldo-y');
    await storage.borrar(clave);

    // disponible() true pero guardar/leer del IPC lanzan: captura el error y
    // cae al respaldo WebCrypto (guardar resuelve y el valor persiste allí).
    const ds = instalarDesktopSecure({
      guardar: vi.fn(async () => {
        throw new Error('quota llave');
      }),
      leer: vi.fn(async () => {
        throw new Error('quota llave');
      }),
    });
    await expect(storage.guardar(clave, 'respaldo-z')).resolves.toBeUndefined();
    expect(ds.guardar).toHaveBeenCalled();
    await expect(storage.leer(clave)).resolves.toBe('respaldo-z');
  });
});

// ── android-keystore ─────────────────────────────────────────────────

describe('platform/android-keystore', () => {
  test('guardar/leer/borrar delegan en el plugin', async () => {
    const storage = new AndroidKeystoreStorage();
    await storage.guardar('k', 'v');
    await expect(storage.leer('k')).resolves.toBe('v');
    await storage.borrar('k');
    await expect(storage.leer('k')).resolves.toBeNull();
    expect(keystore.set).toHaveBeenCalledWith('k', 'v');
    expect(keystore.remove).toHaveBeenCalledWith('k');
  });

  test('leer: undefined y null del plugin dan null; objeto no-string se serializa', async () => {
    const storage = new AndroidKeystoreStorage();
    keystore.mapa.set('obj', { a: 1, b: [2] });
    await expect(storage.leer('obj')).resolves.toBe('{"a":1,"b":[2]}');
    keystore.mapa.set('nulo', null);
    await expect(storage.leer('nulo')).resolves.toBeNull();
  });

  test('leer que lanza devuelve null', async () => {
    const storage = new AndroidKeystoreStorage();
    keystore.get.mockRejectedValueOnce(new Error('keystore bloqueado'));
    await expect(storage.leer('k')).resolves.toBeNull();
  });
});

// ── biométricos de plataforma ────────────────────────────────────────

describe('platform/android-biometric', () => {
  type PluginFalso = {
    checkBiometry: ReturnType<typeof vi.fn>;
    authenticate: ReturnType<typeof vi.fn>;
  };

  function instalarPlugin(parcial: Partial<PluginFalso> = {}): PluginFalso {
    const plugin: PluginFalso = {
      checkBiometry: vi.fn(async () => ({ isAvailable: true })),
      authenticate: vi.fn(async () => undefined),
      ...parcial,
    };
    vi.stubGlobal('BiometricAuthPlugin', plugin);
    return plugin;
  }

  test('disponible refleja isAvailable y false si el plugin lanza', async () => {
    const bio = new AndroidBiometric();
    instalarPlugin();
    await expect(bio.disponible()).resolves.toBe(true);

    instalarPlugin({ checkBiometry: vi.fn(async () => ({ isAvailable: false })) });
    await expect(bio.disponible()).resolves.toBe(false);

    instalarPlugin({
      checkBiometry: vi.fn(async () => {
        throw new Error('sin plugin');
      }),
    });
    await expect(bio.disponible()).resolves.toBe(false);
  });

  test('autenticar pasa el prompt esperado, true al resolver y false si rechaza', async () => {
    const bio = new AndroidBiometric();
    const plugin = instalarPlugin();
    await expect(bio.autenticar('Desbloquea tu bóveda')).resolves.toBe(true);
    expect(plugin.authenticate).toHaveBeenCalledWith({
      reason: 'Desbloquea tu bóveda',
      title: 'klinario-replay',
      subtitle: 'Autenticación biométrica',
      description: 'Desbloquea tu bóveda',
    });

    instalarPlugin({
      authenticate: vi.fn(async () => {
        throw new Error('cancelado por el usuario');
      }),
    });
    await expect(bio.autenticar('Desbloquea tu bóveda')).resolves.toBe(false);
  });
});

describe('platform/biometric web y desktop', () => {
  test('WebBiometric y DesktopBiometric aún no están disponibles (false/false)', async () => {
    const web = new WebBiometric();
    await expect(web.disponible()).resolves.toBe(false);
    await expect(web.autenticar('x')).resolves.toBe(false);

    const desk = new DesktopBiometric();
    await expect(desk.disponible()).resolves.toBe(false);
    await expect(desk.autenticar('x')).resolves.toBe(false);
  });
});

// ── selector platform/index ──────────────────────────────────────────

describe('platform/index: selector por plataforma', () => {
  test('en web expone secureStorage funcional y biometric no disponible', async () => {
    cap.plataforma = 'web';
    vi.resetModules();
    const plataformaMod = await import('../src/platform/index');
    const clave = claveUnica('selector-web');
    await plataformaMod.secureStorage.guardar(clave, 'valor-selector');
    await expect(plataformaMod.secureStorage.leer(clave)).resolves.toBe('valor-selector');
    await expect(plataformaMod.biometric.disponible()).resolves.toBe(false);
    await plataformaMod.secureStorage.borrar(clave);
  });

  test('en android usa el keystore mockeado y la biometría del plugin', async () => {
    cap.plataforma = 'android';
    vi.stubGlobal('BiometricAuthPlugin', {
      checkBiometry: vi.fn(async () => ({ isAvailable: true })),
      authenticate: vi.fn(async () => undefined),
    });
    vi.resetModules();
    keystore.mapa.clear();
    const plataformaMod = await import('../src/platform/index');
    await plataformaMod.secureStorage.guardar('k-and', 'v-and');
    await expect(plataformaMod.secureStorage.leer('k-and')).resolves.toBe('v-and');
    await expect(plataformaMod.biometric.disponible()).resolves.toBe(true);
  });

  test('en electron usa DesktopSafeStorage con desktopSecurestub o respaldo', async () => {
    cap.plataforma = 'electron';
    const mapa = new Map<string, string>();
    vi.stubGlobal('window', {
      desktopSecure: {
        disponible: vi.fn(async () => true),
        guardar: vi.fn(async (clave: string, valor: string) => {
          mapa.set(clave, valor);
        }),
        leer: vi.fn(async (clave: string) => mapa.get(clave) ?? null),
        borrar: vi.fn(async (clave: string) => {
          mapa.delete(clave);
        }),
      },
      location: { origin: 'https://test.local' },
    });
    vi.resetModules();
    const plataformaMod = await import('../src/platform/index');
    await plataformaMod.secureStorage.guardar('k-ele', 'v-ele');
    await expect(plataformaMod.secureStorage.leer('k-ele')).resolves.toBe('v-ele');
    await expect(plataformaMod.biometric.disponible()).resolves.toBe(false);
  });
});

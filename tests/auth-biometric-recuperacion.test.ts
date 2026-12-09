import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { mnemonicToSeedSync } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';

// ── Mocks en el borde ────────────────────────────────────────────────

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
    biometric: {
      disponible: vi.fn(async () => false),
      autenticar: vi.fn(async (_razon: string) => false),
    },
  };
});
vi.mock('../src/platform', () => ({
  secureStorage: { guardar: plataforma.guardar, leer: plataforma.leer, borrar: plataforma.borrar },
  biometric: plataforma.biometric,
}));

import {
  biometriaHabilitada,
  habilitarBiometria,
  loginConBiometria,
} from '../src/auth/biometric';
import {
  guardarVerificado,
  limpiarDatosAuth,
  exportarDatosAuth,
  importarDatosAuth,
  verificarIntegridadAuth,
} from '../src/auth/almacenamiento';
import { derivarClave, bytesToBase64, base64ToBytes } from '../src/auth/argon2';
import {
  generarFraseRecuperacion,
  recuperarConFrase,
  validarFrase,
} from '../src/auth/recuperacion';
import {
  obtenerWalletVinculada,
  tieneWalletVinculada,
  vincularWallet,
} from '../src/auth/vincular-wallet';
import { getMeta, setMeta } from '../src/data/db';

const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

beforeEach(() => {
  aviso.mockClear();
  plataforma.mapa.clear();
  plataforma.guardar.mockClear();
  plataforma.leer.mockClear();
  plataforma.borrar.mockClear();
  plataforma.biometric.disponible.mockReset();
  plataforma.biometric.disponible.mockResolvedValue(false);
  plataforma.biometric.autenticar.mockReset();
  plataforma.biometric.autenticar.mockResolvedValue(false);
});

afterEach(() => {
  // No restoreAllMocks(): restauraría el espía de console.warn creado arriba
  // y los asserts posteriores no lo verían. Se limpia en beforeEach.
});

// ── auth/biometric ───────────────────────────────────────────────────

describe('auth/biometric: habilitarBiometria', () => {
  test('sin biometría disponible devuelve false y no toca el almacén', async () => {
    await expect(habilitarBiometria('clave-x')).resolves.toBe(false);
    expect(plataforma.guardar).not.toHaveBeenCalled();
  });

  test('biometría que falla al autenticar devuelve false', async () => {
    plataforma.biometric.disponible.mockResolvedValue(true);
    plataforma.biometric.autenticar.mockResolvedValue(false);
    await expect(habilitarBiometria('clave-x')).resolves.toBe(false);
    expect(plataforma.guardar).not.toHaveBeenCalled();
  });

  test('sin salt guardado devuelve false', async () => {
    plataforma.biometric.disponible.mockResolvedValue(true);
    plataforma.biometric.autenticar.mockResolvedValue(true);
    await expect(habilitarBiometria('clave-x')).resolves.toBe(false);
    expect(plataforma.mapa.has('auth:clave-biometrica')).toBe(false);
  });

  test('con salt guarda la clave derivada (fallback actual) y el flag', async () => {
    plataforma.biometric.disponible.mockResolvedValue(true);
    plataforma.biometric.autenticar.mockResolvedValue(true);
    plataforma.mapa.set('auth:salt', bytesToBase64(new Uint8Array(16).fill(7)));

    await expect(habilitarBiometria('clave-x')).resolves.toBe(true);
    expect(plataforma.mapa.get('auth:biometria-habilitada')).toBe('true');

    const cifrada = plataforma.mapa.get('auth:clave-biometrica') ?? '';
    expect(base64ToBytes(cifrada)).toHaveLength(32);
    const esperada = await derivarClave({ password: 'clave-x', salt: new Uint8Array(16).fill(7) });
    expect(base64ToBytes(cifrada)).toEqual(esperada);
    expect(aviso).toHaveBeenCalled();
  });
});

describe('auth/biometric: loginConBiometria y biometriaHabilitada', () => {
  test('biometriaHabilitada refleja el flag guardado', async () => {
    await expect(biometriaHabilitada()).resolves.toBe(false);
    plataforma.mapa.set('auth:biometria-habilitada', 'true');
    await expect(biometriaHabilitada()).resolves.toBe(true);
    plataforma.mapa.set('auth:biometria-habilitada', 'false');
    await expect(biometriaHabilitada()).resolves.toBe(false);
  });

  test('sin disponibilidad, sin autenticación o sin clave cifrada devuelve false', async () => {
    await expect(loginConBiometria()).resolves.toBe(false);

    plataforma.biometric.disponible.mockResolvedValue(true);
    plataforma.biometric.autenticar.mockResolvedValue(false);
    await expect(loginConBiometria()).resolves.toBe(false);

    plataforma.biometric.autenticar.mockResolvedValue(true);
    await expect(loginConBiometria()).resolves.toBe(false);
  });

  test('con clave cifrada guardada crea la sesión local y devuelve true', async () => {
    plataforma.biometric.disponible.mockResolvedValue(true);
    plataforma.biometric.autenticar.mockResolvedValue(true);
    plataforma.mapa.set(
      'auth:clave-biometrica',
      bytesToBase64(new Uint8Array(32).fill(9)),
    );

    await expect(loginConBiometria()).resolves.toBe(true);
    expect(await plataforma.leer('auth:sesion')).not.toBeNull();
    expect(aviso).toHaveBeenCalled();
  });
});

// ── auth/recuperacion ────────────────────────────────────────────────

describe('auth/recuperacion: frase BIP39', () => {
  test('genera una frase válida de 12 palabras y la valida; rechaza basura', () => {
    const frase = generarFraseRecuperacion();
    expect(frase.trim().split(/\s+/)).toHaveLength(12);
    expect(validarFrase(frase)).toBe(true);
    expect(validarFrase(generarFraseRecuperacion())).toBe(true);
    expect(validarFrase('no son palabras del bip39')).toBe(false);
    expect(validarFrase('')).toBe(false);
  });
});

async function sembrarTokenDeRecuperacion(frase: string, contraseña: string): Promise<void> {
  const semilla = mnemonicToSeedSync(frase);
  const clave = await derivarClave({ password: contraseña, salt: semilla.slice(0, 16) });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const claveCrypto = await crypto.subtle.importKey('raw', clave as BufferSource, 'AES-GCM', false, ['encrypt']);
  const token = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    claveCrypto,
    crypto.getRandomValues(new Uint8Array(32)) as BufferSource,
  );
  plataforma.mapa.set('auth:token', bytesToBase64(new Uint8Array(token)));
  plataforma.mapa.set('auth:iv', bytesToBase64(iv));
}

describe('auth/recuperacion: recuperarConFrase', () => {
  test('frase inválida devuelve false sin tocar el almacén', async () => {
    await expect(recuperarConFrase('frase inventada', 'nueva-1')).resolves.toBe(false);
    expect(plataforma.guardar).not.toHaveBeenCalled();
  });

  test('sin token o sin iv guardados devuelve false', async () => {
    const frase = generarFraseRecuperacion();
    await expect(recuperarConFrase(frase, 'nueva-1')).resolves.toBe(false);

    plataforma.mapa.set('auth:token', 'AAAA');
    await expect(recuperarConFrase(frase, 'nueva-1')).resolves.toBe(false);
  });

  test('con la contraseña correcta rota el token y actualiza salt/token/iv', async () => {
    const frase = generarFraseRecuperacion();
    await sembrarTokenDeRecuperacion(frase, 'vieja-1');
    const tokenOriginal = plataforma.mapa.get('auth:token');

    await expect(recuperarConFrase(frase, 'vieja-1')).resolves.toBe(true);
    expect(plataforma.mapa.get('auth:salt')).toBeTruthy();
    expect(plataforma.mapa.get('auth:token')).not.toBe(tokenOriginal);
    expect(plataforma.mapa.get('auth:iv')).toBeTruthy();

    // El token nuevo se rompe con la misma contraseña (mismo salt de semilla)
    await sembrarTokenDeRecuperacion(frase, 'vieja-1');
    await expect(recuperarConFrase(frase, 'vieja-1')).resolves.toBe(true);
  });

  test('contraseña distinta de la sembrada devuelve false sin actualizar', async () => {
    const frase = generarFraseRecuperacion();
    await sembrarTokenDeRecuperacion(frase, 'correcta');
    const tokenOriginal = plataforma.mapa.get('auth:token');

    await expect(recuperarConFrase(frase, 'incorrecta')).resolves.toBe(false);
    expect(plataforma.mapa.get('auth:token')).toBe(tokenOriginal);
    expect(plataforma.mapa.has('auth:salt')).toBe(false);
  });

  test('frase distinta a la que cifró el token devuelve false', async () => {
    const fraseSembrada = generarFraseRecuperacion();
    const fraseDistinta = generarFraseRecuperacion();
    await sembrarTokenDeRecuperacion(fraseSembrada, 'clave-1');

    await expect(recuperarConFrase(fraseDistinta, 'clave-1')).resolves.toBe(false);
    expect(plataforma.mapa.has('auth:salt')).toBe(false);
  });

  test('el wordlist importado es el inglés', () => {
    expect(wordlist[0]).toBe('abandon');
    expect(wordlist.length).toBe(2048);
  });
});

// ── auth/vincular-wallet ─────────────────────────────────────────────

describe('auth/vincular-wallet', () => {
  test('sin wallet devuelve null y tieneWalletVinculada false', async () => {
    await expect(obtenerWalletVinculada()).resolves.toBeNull();
    await expect(tieneWalletVinculada()).resolves.toBe(false);
  });

  test('vincular persiste tipo/dirección/txid y se puede leer', async () => {
    await vincularWallet({ tipo: 'BEP20', direccion: '0xabc', txid: 'tx-1' });
    await expect(obtenerWalletVinculada()).resolves.toEqual({
      tipo: 'BEP20',
      direccion: '0xabc',
      txid: 'tx-1',
    });
    await expect(tieneWalletVinculada()).resolves.toBe(true);
    expect(plataforma.mapa.get('auth:wallet-direccion')).toBe('0xabc');
  });

  test('si falta cualquiera de las tres claves devuelve null', async () => {
    plataforma.mapa.set('auth:wallet-tipo', 'TRC20');
    plataforma.mapa.set('auth:wallet-direccion', 'Txyz');
    await expect(obtenerWalletVinculada()).resolves.toBeNull();

    plataforma.mapa.set('auth:wallet-txid', '');
    await expect(obtenerWalletVinculada()).resolves.toBeNull();
  });
});

// ── auth/almacenamiento ──────────────────────────────────────────────

describe('auth/almacenamiento', () => {
  test('exportarDatosAuth recoge solo las claves con valor y marca versión/fecha', async () => {
    plataforma.mapa.set('auth:salt', 's1');
    plataforma.mapa.set('auth:wallet-txid', 'tx');
    plataforma.mapa.set('otra:clave', 'no-debe-salir');

    const backup = await exportarDatosAuth();
    expect(backup.version).toBe(1);
    expect(typeof backup.fecha).toBe('string');
    expect(backup.datos).toEqual({ 'auth:salt': 's1', 'auth:wallet-txid': 'tx' });
  });

  test('importarDatosAuth guarda las claves conocidas, ignora las demás y rechaza otra versión', async () => {
    await importarDatosAuth({
      version: 1,
      fecha: '2026-01-01T00:00:00.000Z',
      datos: { 'auth:token': 'tok-importado', 'clave:ajena': 'no' },
    });
    expect(plataforma.mapa.get('auth:token')).toBe('tok-importado');
    expect(plataforma.mapa.has('clave:ajena')).toBe(false);

    await expect(
      importarDatosAuth({ version: 2, fecha: 'x', datos: {} }),
    ).rejects.toThrow(/Versión de backup no soportada/);
  });

  test('verificarIntegridadAuth lista las esenciales que faltan', async () => {
    await expect(verificarIntegridadAuth()).resolves.toEqual({
      ok: false,
      faltantes: ['auth:salt', 'auth:token', 'auth:iv', 'auth:userId'],
    });

    for (const clave of ['auth:salt', 'auth:token', 'auth:iv', 'auth:userId']) {
      plataforma.mapa.set(clave, 'x');
    }
    await expect(verificarIntegridadAuth()).resolves.toEqual({ ok: true, faltantes: [] });
  });

  test('limpiarDatosAuth borra todas las claves de auth', async () => {
    plataforma.mapa.set('auth:salt', 's');
    plataforma.mapa.set('auth:token', 't');
    await limpiarDatosAuth();
    expect(plataforma.mapa.has('auth:salt')).toBe(false);
    expect(plataforma.mapa.has('auth:token')).toBe(false);
  });

  test('guardarVerificado: roundtrip ok, valor distinto y error de escritura', async () => {
    await expect(guardarVerificado('k-verificado', 'v1')).resolves.toBe(true);
    expect(plataforma.mapa.get('k-verificado')).toBe('v1');

    plataforma.guardar.mockImplementationOnce(async (clave: string, valor: string) => {
      plataforma.mapa.set(clave, `${valor}-distinto`);
    });
    await expect(guardarVerificado('k2', 'v2')).resolves.toBe(false);

    plataforma.guardar.mockImplementationOnce(async () => {
      throw new Error('disco lleno');
    });
    await expect(guardarVerificado('k3', 'v3')).resolves.toBe(false);
  });
});

// ── db meta (soporte de perfil/panel) ────────────────────────────────

describe('data/db: meta', () => {
  test('setMeta/getMeta roundtrip y clave ausente devuelve undefined', async () => {
    const clave = `test-meta-${Date.now()}`;
    await setMeta(clave, { hola: 'mundo' });
    await expect(getMeta(clave)).resolves.toEqual({ hola: 'mundo' });
    await expect(getMeta(`${clave}-nada`)).resolves.toBeUndefined();
  });
});

import { describe, expect, test } from 'vitest';

import { derivarClave, generarSalt, generarTokenVerificacion, bytesToBase64, base64ToBytes } from '../src/auth/argon2';

describe('argon2', () => {
  test('generarSalt produce 16 bytes aleatorios', () => {
    const salt1 = generarSalt();
    const salt2 = generarSalt();
    expect(salt1.length).toBe(16);
    expect(salt2.length).toBe(16);
    // No deben ser iguales (probabilísticamente)
    expect(bytesToBase64(salt1)).not.toBe(bytesToBase64(salt2));
  });

  test('generarTokenVerificacion produce 32 bytes', () => {
    const token = generarTokenVerificacion();
    expect(token.length).toBe(32);
  });

  test('derivarClave produce 32 bytes', async () => {
    const salt = generarSalt();
    const clave = await derivarClave({ password: 'mi-contraseña-segura-123', salt });
    expect(clave.length).toBe(32);
  });

  test('misma contraseña + mismo salt = misma clave', async () => {
    const salt = generarSalt();
    const clave1 = await derivarClave({ password: 'test-password-1234', salt });
    const clave2 = await derivarClave({ password: 'test-password-1234', salt });
    expect(bytesToBase64(clave1)).toBe(bytesToBase64(clave2));
  });

  test('contraseña diferente = clave diferente', async () => {
    const salt = generarSalt();
    const clave1 = await derivarClave({ password: 'password-uno-12345', salt });
    const clave2 = await derivarClave({ password: 'password-dos-12345', salt });
    expect(bytesToBase64(clave1)).not.toBe(bytesToBase64(clave2));
  });

  test('salt diferente = clave diferente', async () => {
    const salt1 = generarSalt();
    const salt2 = generarSalt();
    const clave1 = await derivarClave({ password: 'misma-password-123', salt: salt1 });
    const clave2 = await derivarClave({ password: 'misma-password-123', salt: salt2 });
    expect(bytesToBase64(clave1)).not.toBe(bytesToBase64(clave2));
  });

  test('bytesToBase64 y base64ToBytes son inversos', () => {
    const original = new Uint8Array([1, 2, 3, 4, 5, 255, 0, 128]);
    const b64 = bytesToBase64(original);
    const restaurado = base64ToBytes(b64);
    expect(Array.from(restaurado)).toEqual(Array.from(original));
  });
});

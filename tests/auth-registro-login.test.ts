import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, test } from 'vitest';

import { registrarUsuario } from '../src/auth/registro';
import { login, estaRegistrado } from '../src/auth/login';
import { cerrarSesion, obtenerUserId } from '../src/auth/sesion';
import { secureStorage } from '../src/platform';

// Limpiar storage entre tests
beforeEach(async () => {
  await secureStorage.borrar('auth:salt');
  await secureStorage.borrar('auth:token');
  await secureStorage.borrar('auth:iv');
  await secureStorage.borrar('auth:userId');
  await secureStorage.borrar('auth:sesion');
});

describe('registro y login', () => {
  test('registrarUsuario requiere contraseña de al menos 12 caracteres', async () => {
    await expect(registrarUsuario('corta')).rejects.toThrow();
  });

  test('registrarUsuario crea cuenta y devuelve frase de recuperación', async () => {
    const resultado = await registrarUsuario('contraseña-segura-12345');
    expect(resultado.exito).toBe(true);
    expect(resultado.fraseRecuperacion.split(' ').length).toBe(12);
  });

  test('estaRegistrado devuelve true después de registrar', async () => {
    await registrarUsuario('contraseña-segura-12345');
    expect(await estaRegistrado()).toBe(true);
  });

  test('estaRegistrado devuelve false sin registro', async () => {
    expect(await estaRegistrado()).toBe(false);
  });

  test('login con contraseña correcta devuelve true', async () => {
    await registrarUsuario('contraseña-segura-12345');
    const ok = await login('contraseña-segura-12345');
    expect(ok).toBe(true);
  });

  test('login con contraseña incorrecta devuelve false', async () => {
    await registrarUsuario('contraseña-segura-12345');
    const ok = await login('contraseña-incorrecta-999');
    expect(ok).toBe(false);
  });

  test('login sin registro devuelve false', async () => {
    const ok = await login('cualquier-contraseña-123');
    expect(ok).toBe(false);
  });

  // S5-7: verificarSesion (solo miraba exp sin verificar la firma) se borró;
  // la sesión se comprueba por lo que deja en el almacén seguro.
  test('después de login, la sesión queda guardada', async () => {
    await registrarUsuario('contraseña-segura-12345');
    await login('contraseña-segura-12345');
    expect(await secureStorage.leer('auth:sesion')).toBeTruthy();
  });

  test('cerrarSesion limpia la sesión', async () => {
    await registrarUsuario('contraseña-segura-12345');
    await login('contraseña-segura-12345');
    await cerrarSesion();
    expect(await secureStorage.leer('auth:sesion')).toBeNull();
  });

  test('obtenerUserId devuelve un UUID después de registrar', async () => {
    await registrarUsuario('contraseña-segura-12345');
    const userId = await obtenerUserId();
    expect(userId).not.toBeNull();
    expect(userId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

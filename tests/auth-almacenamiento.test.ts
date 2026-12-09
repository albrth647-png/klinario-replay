import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, test } from 'vitest';

import { registrarUsuario } from '../src/auth/registro';
import { exportarDatosAuth, importarDatosAuth, verificarIntegridadAuth, limpiarDatosAuth } from '../src/auth/almacenamiento';
import { secureStorage } from '../src/platform';

beforeEach(async () => {
  await secureStorage.borrar('auth:salt');
  await secureStorage.borrar('auth:token');
  await secureStorage.borrar('auth:iv');
  await secureStorage.borrar('auth:userId');
  await secureStorage.borrar('auth:sesion');
});

describe('almacenamiento de auth', () => {
  test('verificarIntegridadAuth devuelve false sin registro', async () => {
    const { ok, faltantes } = await verificarIntegridadAuth();
    expect(ok).toBe(false);
    expect(faltantes.length).toBeGreaterThan(0);
  });

  test('verificarIntegridadAuth devuelve true después de registrar', async () => {
    await registrarUsuario('contraseña-segura-12345');
    const { ok, faltantes } = await verificarIntegridadAuth();
    expect(ok).toBe(true);
    expect(faltantes).toHaveLength(0);
  });

  test('exportarDatosAuth exporta todos los datos', async () => {
    await registrarUsuario('contraseña-segura-12345');
    const backup = await exportarDatosAuth();
    expect(backup.version).toBe(1);
    expect(backup.fecha).toBeTruthy();
    expect(backup.datos['auth:salt']).toBeTruthy();
    expect(backup.datos['auth:token']).toBeTruthy();
    expect(backup.datos['auth:iv']).toBeTruthy();
    expect(backup.datos['auth:userId']).toBeTruthy();
  });

  test('importarDatosAuth restaura datos desde backup', async () => {
    await registrarUsuario('contraseña-segura-12345');
    const backup = await exportarDatosAuth();

    // Limpiar y re-importar
    await limpiarDatosAuth();
    expect(await verificarIntegridadAuth()).toMatchObject({ ok: false });

    await importarDatosAuth(backup);
    const { ok } = await verificarIntegridadAuth();
    expect(ok).toBe(true);
  });

  test('limpiarDatosAuth borra todos los datos', async () => {
    await registrarUsuario('contraseña-segura-12345');
    await limpiarDatosAuth();
    const { ok } = await verificarIntegridadAuth();
    expect(ok).toBe(false);
  });
});

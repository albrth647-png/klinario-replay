import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, test } from 'vitest';

import { borrarRegistro, cargarRegistro, guardarRegistro } from '../src/license/store';
import { calcularEntitlement, cargarYAsegurar, registrarPago, RegistryError } from '../src/license/entitlement';
import type { LicenseRegistry } from '../src/license/store';

const AHORA = 1_800_000_000;

beforeEach(async () => {
  await borrarRegistro();
});

describe('registro en IndexedDB', () => {
  test('cargarRegistro devuelve un registro vacío la primera vez', async () => {
    const r = await cargarRegistro(AHORA);
    expect(r.usados).toEqual([]);
    expect(r.derecho).toBeNull();
    expect(r.firstRun).toBe(AHORA);
    expect(r.maxVisto).toBe(AHORA);
  });

  test('guardar y cargar conservan el registro', async () => {
    const r: LicenseRegistry = {
      v: 1,
      usados: ['tx1'],
      maxVisto: AHORA,
      firstRun: AHORA - 100,
      derecho: { expiresAt: AHORA + 1000, plan: '3m' },
    };
    await guardarRegistro(r);
    const leido = await cargarRegistro(AHORA);
    expect(leido).toEqual(r);
  });

  test('registrarPago persiste el derecho y el TXID', async () => {
    const nuevo = await registrarPago({ txid: 'tx-1' }, '3m', AHORA);
    expect(nuevo.derecho?.expiresAt).toBe(AHORA + 90 * 86400);
    expect(nuevo.usados).toEqual(['tx-1']);

    const leido = await cargarRegistro(AHORA);
    expect(leido.usados).toEqual(['tx-1']);
    expect(leido.derecho?.expiresAt).toBe(AHORA + 90 * 86400);
  });

  test('registrarPago rechaza un TXID repetido', async () => {
    await registrarPago({ txid: 'tx-1' }, '1m', AHORA);
    await expect(registrarPago({ txid: 'tx-1' }, '1m', AHORA)).rejects.toBeInstanceOf(RegistryError);
    try {
      await registrarPago({ txid: 'tx-1' }, '1m', AHORA);
    } catch (e) {
      expect((e as RegistryError).code).toBe('YA_USADO');
    }
  });

  test('el entitlement se calcula desde el registro persistido', async () => {
    await registrarPago({ txid: 'tx-1' }, '1m', AHORA);
    const r = await cargarRegistro(AHORA);
    const e = calcularEntitlement(r, AHORA);
    expect(e.estado).toBe('licencia');
    expect(e.puedeReplay).toBe(true);
  });

  test('sin pago, la prueba está activa tras el primer arranque', async () => {
    await cargarYAsegurar(AHORA);
    const r = await cargarRegistro(AHORA);
    const e = calcularEntitlement(r, AHORA);
    expect(e.estado).toBe('prueba');
  });
});

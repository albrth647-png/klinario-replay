import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// ── Mocks en el borde ────────────────────────────────────────────────

const db = vi.hoisted(() => {
  const mapa = new Map<string, unknown>();
  return {
    mapa,
    getMeta: vi.fn(async <T,>(clave: string): Promise<T | undefined> =>
      mapa.get(clave) as T | undefined),
    setMeta: vi.fn(async (clave: string, valor: unknown) => {
      mapa.set(clave, valor);
    }),
  };
});
vi.mock('../src/data/db', () => ({ getMeta: db.getMeta, setMeta: db.setMeta }));

const susApi = vi.hoisted(() => ({
  leerEntitlement: vi.fn(),
}));
vi.mock('../src/features/suscripcion/api', () => ({
  leerEntitlement: susApi.leerEntitlement,
}));

import {
  CLAVE_CODIGO_PROPIO,
  CLAVE_REF_PENDIENTE,
  TTL_REF_DIAS,
  capturarRefDesdeUrl,
  leerRefPendiente,
  obtenerCodigoPropio,
} from '../src/features/referidos/perfil';
import { generar, validar } from '../src/referidos/codigo';
import { entitlementActivo, SIN_VENCIMIENTO } from '../src/shared/entitlement';
import type { Dep } from '../src/app/ports';
import {
  derechoVigente,
  leerEstado,
  permisosVigentes,
  refrescarDerecho,
} from '../src/features/suscripcion/model';

beforeEach(() => {
  db.mapa.clear();
  db.getMeta.mockClear();
  db.setMeta.mockClear();
  // reimplementaciones por defecto (mockClear no las borra, pero mockReset en
  // otros tests sí; las restauramos aquí)
  db.getMeta.mockImplementation(async <T,>(clave: string): Promise<T | undefined> =>
    db.mapa.get(clave) as T | undefined);
  db.setMeta.mockImplementation(async (clave: string, valor: unknown) => {
    db.mapa.set(clave, valor);
  });
  susApi.leerEntitlement.mockReset();
  susApi.leerEntitlement.mockResolvedValue(entitlementActivo());
});

// ── referidos/perfil ─────────────────────────────────────────────────

describe('referidos/perfil: obtenerCodigoPropio', () => {
  test('genera y persiste uno válido la primera vez', async () => {
    const codigo = await obtenerCodigoPropio();
    expect(validar(codigo).ok).toBe(true);
    expect(db.mapa.get(CLAVE_CODIGO_PROPIO)).toBe(codigo);
  });

  test('devuelve el guardado válido (canonizado) sin regenerar', async () => {
    const guardado = generar(() => 0);
    db.mapa.set(CLAVE_CODIGO_PROPIO, guardado.toLowerCase());
    await expect(obtenerCodigoPropio()).resolves.toBe(guardado);
    expect(db.setMeta).not.toHaveBeenCalled();
  });

  test('si lo guardado es inválido o no-string, regenera y persiste', async () => {
    db.mapa.set(CLAVE_CODIGO_PROPIO, 'KL-000000-X');
    const codigo = await obtenerCodigoPropio();
    expect(validar(codigo).ok).toBe(true);
    expect(db.mapa.get(CLAVE_CODIGO_PROPIO)).toBe(codigo);

    db.mapa.set(CLAVE_CODIGO_PROPIO, 12345);
    const otro = await obtenerCodigoPropio();
    expect(validar(otro).ok).toBe(true);
    expect(db.mapa.get(CLAVE_CODIGO_PROPIO)).toBe(otro);
  });
});

describe('referidos/perfil: atribución ?ref=', () => {
  const AHORA = 1_800_000_000;

  test('leerRefPendiente sin nada, con forma inválida o caducado devuelve null', async () => {
    await expect(leerRefPendiente(AHORA)).resolves.toBeNull();

    db.mapa.set(CLAVE_REF_PENDIENTE, { codigo: 1, ts: AHORA });
    await expect(leerRefPendiente(AHORA)).resolves.toBeNull();

    db.mapa.set(CLAVE_REF_PENDIENTE, { codigo: generar(() => 0), ts: 'no-num' });
    await expect(leerRefPendiente(AHORA)).resolves.toBeNull();

    db.mapa.set(CLAVE_REF_PENDIENTE, {
      codigo: generar(() => 0),
      ts: AHORA - TTL_REF_DIAS * 86_400 - 1,
    });
    await expect(leerRefPendiente(AHORA)).resolves.toBeNull();
  });

  test('dentro del TTL y en el borde exacto devuelve el canónico', async () => {
    const codigo = generar(() => 0.5);
    db.mapa.set(CLAVE_REF_PENDIENTE, { codigo: codigo.toLowerCase(), ts: AHORA - 1000 });
    await expect(leerRefPendiente(AHORA)).resolves.toEqual({
      codigo,
      ts: AHORA - 1000,
    });

    db.mapa.set(CLAVE_REF_PENDIENTE, {
      codigo,
      ts: AHORA - TTL_REF_DIAS * 86_400,
    });
    await expect(leerRefPendiente(AHORA)).resolves.toMatchObject({ codigo });
  });

  test('capturarRefDesdeUrl guarda el primero válido y no pisa uno vigente', async () => {
    const primero = generar(() => 0.1);
    const url = `https://ejemplo.test/?ref=${primero}`;

    await expect(capturarRefDesdeUrl(url, AHORA)).resolves.toEqual({
      codigo: primero,
      ts: AHORA,
    });
    expect(db.mapa.get(CLAVE_REF_PENDIENTE)).toEqual({ codigo: primero, ts: AHORA });

    const segundo = generar(() => 0.9);
    await expect(
      capturarRefDesdeUrl(`https://ejemplo.test/?ref=${segundo}`, AHORA + 10),
    ).resolves.toEqual({ codigo: primero, ts: AHORA });
  });

  test('sin ?ref= devuelve el pendiente vigente o null', async () => {
    await expect(capturarRefDesdeUrl('https://ejemplo.test/', AHORA)).resolves.toBeNull();

    const codigo = generar(() => 0.2);
    db.mapa.set(CLAVE_REF_PENDIENTE, { codigo, ts: AHORA });
    await expect(capturarRefDesdeUrl('https://ejemplo.test/?lang=es', AHORA)).resolves.toEqual({
      codigo,
      ts: AHORA,
    });
  });

  test('si setMeta falla al guardar, igual devuelve el nuevo', async () => {
    const codigo = generar(() => 0.3);
    db.setMeta.mockImplementationOnce(async () => {
      throw new Error('sin idb');
    });
    await expect(
      capturarRefDesdeUrl(`https://ejemplo.test/?ref=${codigo}`, AHORA),
    ).resolves.toEqual({ codigo, ts: AHORA });
    expect(db.mapa.has(CLAVE_REF_PENDIENTE)).toBe(false);
  });

  test('un pendiente caducado se sustituye por la URL nueva', async () => {
    const viejo = generar(() => 0);
    db.mapa.set(CLAVE_REF_PENDIENTE, {
      codigo: viejo,
      ts: AHORA - TTL_REF_DIAS * 86_400 - 5,
    });
    const nuevo = generar(() => 0.8);
    await expect(
      capturarRefDesdeUrl(`https://ejemplo.test/?ref=${nuevo}`, AHORA),
    ).resolves.toEqual({ codigo: nuevo, ts: AHORA });
  });
});

// ── suscripcion/model ────────────────────────────────────────────────

describe('suscripcion/model', () => {
  function ctxFalso(derecho: ReturnType<typeof entitlementActivo> | null) {
    const estado = {
      valor: { derecho } as { derecho: ReturnType<typeof entitlementActivo> | null },
      get: vi.fn(() => estado.valor),
      set: vi.fn((parcial: Partial<{ derecho: ReturnType<typeof entitlementActivo> | null }>) => {
        estado.valor = { ...estado.valor, ...parcial };
      }),
    };
    const bus = { emit: vi.fn() };
    const ctx = (() => ({ estado, bus })) as unknown as Dep;
    return { ctx, estado, bus };
  }

  test('permisosVigentes/derechoVigente delegan en el estado', () => {
    const { ctx } = ctxFalso(entitlementActivo());
    expect(derechoVigente(ctx)?.expiresAt).toBe(SIN_VENCIMIENTO);
    expect(permisosVigentes(ctx)).toMatchObject({ replay: true, lectura: false });
  });

  test('sin derecho, permisosVigentes es fail-closed', () => {
    const { ctx } = ctxFalso(null);
    expect(derechoVigente(ctx)).toBeNull();
    expect(permisosVigentes(ctx)).toMatchObject({ replay: false, lectura: true });
  });

  test('leerEstado delega en leerEntitlement', async () => {
    await expect(leerEstado()).resolves.toMatchObject({ estado: 'licencia' });
    expect(susApi.leerEntitlement).toHaveBeenCalled();
  });

  test('refrescarDerecho guarda el derecho y emite el hecho', async () => {
    const { ctx, estado, bus } = ctxFalso(null);
    await refrescarDerecho(ctx);
    expect(estado.valor.derecho).toMatchObject({ estado: 'licencia' });
    expect(bus.emit).toHaveBeenCalledWith('entitlement:changed', {
      derecho: expect.objectContaining({ estado: 'licencia' }),
    });
  });

  test('si leerEntitlement lanza, guarda null (lectura) y emite igual', async () => {
    susApi.leerEntitlement.mockRejectedValueOnce(new Error('red'));
    const { ctx, estado, bus } = ctxFalso(entitlementActivo());
    await refrescarDerecho(ctx);
    expect(estado.valor.derecho).toBeNull();
    expect(bus.emit).toHaveBeenCalledWith('entitlement:changed', { derecho: null });
  });
});

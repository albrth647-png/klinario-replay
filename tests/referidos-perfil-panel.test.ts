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

const atest = vi.hoisted(() => ({
  hayAtestacion: vi.fn(() => true),
  datosDelDispositivo: vi.fn(async () => ({ ssaid: 'ssaid-1' })),
  atestiguar: vi.fn(async (_nonce: Uint8Array) => ({
    cadena: ['cert-1'],
    nivel: 'hardware',
  })),
}));
vi.mock('../src/identidad/atestacion', () => ({
  hayAtestacion: atest.hayAtestacion,
  datosDelDispositivo: atest.datosDelDispositivo,
  atestiguar: atest.atestiguar,
}));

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
import {
  CLAVE_IDENTIDAD,
  DIAS_REATESTIGUACION,
  URL_PANEL_POR_DEFECTO,
  leerIdentidad,
  necesitaReatestiguar,
  verificarConPanel,
} from '../src/identidad/panel';
import type { IdentidadLocal } from '../src/identidad/panel';
import { generar, validar } from '../src/referidos/codigo';
import { entitlementActivo, SIN_VENCIMIENTO } from '../src/shared/entitlement';
import type { Dep } from '../src/app/ports';
import {
  derechoVigente,
  leerEstado,
  permisosVigentes,
  refrescarDerecho,
} from '../src/features/suscripcion/model';

function identidadBase(extra: Partial<IdentidadLocal> = {}): IdentidadLocal {
  return {
    clave: 'clave-1',
    pubkey: 'pub-1',
    nivel: 'hardware',
    huellaHoja: 'huella-1',
    atestadaEn: Math.floor(Date.now() / 1000),
    compartidas: [],
    ssaid: 'ssaid-1',
    ...extra,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

type ManejadorFetch = (url: string, init?: RequestInit) => Promise<Response>;
let manejador: ManejadorFetch = async () => json({}, 404);
const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => manejador(String(input), init));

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
  atest.hayAtestacion.mockReset();
  atest.hayAtestacion.mockReturnValue(true);
  atest.datosDelDispositivo.mockReset();
  atest.datosDelDispositivo.mockResolvedValue({ ssaid: 'ssaid-1' });
  atest.atestiguar.mockReset();
  atest.atestiguar.mockResolvedValue({ cadena: ['cert-1'], nivel: 'hardware' });
  susApi.leerEntitlement.mockReset();
  susApi.leerEntitlement.mockResolvedValue(entitlementActivo());
  manejador = async () => json({}, 404);
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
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

// ── identidad/panel ──────────────────────────────────────────────────

describe('identidad/panel: leerIdentidad y necesitaReatestiguar', () => {
  test('sin identidad guardada: null y necesita reatestiguar', async () => {
    await expect(leerIdentidad()).resolves.toBeNull();
    await expect(necesitaReatestiguar()).resolves.toBe(true);
  });

  test('guardada sin clave string se trata como ausente', async () => {
    db.mapa.set(CLAVE_IDENTIDAD, { clave: 42 });
    await expect(leerIdentidad()).resolves.toBeNull();
    await expect(necesitaReatestiguar('otro')).resolves.toBe(true);
  });

  test('vigente y mismo ssaid: no necesita; cambiado o caducada: sí', async () => {
    db.mapa.set(CLAVE_IDENTIDAD, identidadBase());
    await expect(leerIdentidad()).resolves.toMatchObject({ clave: 'clave-1' });
    await expect(necesitaReatestiguar()).resolves.toBe(false);
    await expect(necesitaReatestiguar('ssaid-1')).resolves.toBe(false);
    await expect(necesitaReatestiguar('')).resolves.toBe(false);
    await expect(necesitaReatestiguar('otro-ssaid')).resolves.toBe(true);

    db.mapa.set(CLAVE_IDENTIDAD, identidadBase({
      atestadaEn: Math.floor(Date.now() / 1000) - DIAS_REATESTIGUACION * 86_400 - 1,
    }));
    await expect(necesitaReatestiguar()).resolves.toBe(true);
  });
});

describe('identidad/panel: verificarConPanel', () => {
  test('sin atestación o sin dispositivo devuelve su motivo sin llamar al panel', async () => {
    atest.hayAtestacion.mockReturnValue(false);
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'sin-atestacion' });
    expect(fetchMock).not.toHaveBeenCalled();

    atest.hayAtestacion.mockReturnValue(true);
    atest.datosDelDispositivo.mockResolvedValue(null as unknown as { ssaid: string });
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'sin-dispositivo' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('nonce: HTTP no ok, ilegible, error de red (Error y no-Error)', async () => {
    manejador = async () => json({}, 500);
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'nonce-http-500' });

    manejador = async () => json({ nonce: '' });
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'nonce-ilegible' });

    manejador = async () => json({ nonce: 123 });
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'nonce-ilegible' });

    manejador = async () => {
      throw new Error('ECONNREFUSED');
    };
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'ECONNREFUSED' });

    manejador = async () => {
      throw 'cadena';
    };
    await expect(verificarConPanel()).resolves.toMatchObject({ ok: false });
  });

  test('atestiguar devuelve null → fallo-atestacion', async () => {
    atest.atestiguar.mockResolvedValue(null as unknown as { cadena: string[]; nivel: string });
    manejador = async () => json({ nonce: 'YWI' });
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'fallo-atestacion' });
  });

  test('camino feliz: pide nonce, atestigua, envía y persiste la identidad', async () => {
    let cuerpoEnviado: Record<string, unknown> = {};
    manejador = async (url, init) => {
      if (url.endsWith('/atestacion/nonce')) return json({ nonce: 'YWItdGVzdA' });
      cuerpoEnviado = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return json({
        ok: true,
        clave: 'clave-9',
        pubkey: 'pub-9',
        nivel: 'software',
        huellaHoja: 'huella-9',
        compartidas: ['a', 'b'],
      });
    };

    const antes = Math.floor(Date.now() / 1000);
    const resultado = await verificarConPanel('http://panel.local/', ['0xwallet']);
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error('no debería fallar');

    expect(resultado.identidad).toMatchObject({
      clave: 'clave-9',
      pubkey: 'pub-9',
      nivel: 'software',
      huellaHoja: 'huella-9',
      compartidas: ['a', 'b'],
      ssaid: 'ssaid-1',
    });
    expect(resultado.identidad.atestadaEn).toBeGreaterThanOrEqual(antes);
    expect(db.mapa.get(CLAVE_IDENTIDAD)).toEqual(resultado.identidad);

    expect(cuerpoEnviado).toEqual({
      nonce: 'YWItdGVzdA',
      cadena: ['cert-1'],
      ssaid: 'ssaid-1',
      wallets: ['0xwallet'],
    });
    expect(atest.atestiguar).toHaveBeenCalledWith(expect.any(Uint8Array));
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://panel.local/atestacion/nonce');
  });

  test('defaults del panel: nivel de la atestación, huella vacía, compartidas []', async () => {
    manejador = async (url) =>
      url.endsWith('/nonce')
        ? json({ nonce: 'YQ' })
        : json({ ok: true, clave: 'c', pubkey: 'p' });
    const resultado = await verificarConPanel();
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error('no debería fallar');
    expect(resultado.identidad.nivel).toBe('hardware');
    expect(resultado.identidad.huellaHoja).toBe('');
    expect(resultado.identidad.compartidas).toEqual([]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${URL_PANEL_POR_DEFECTO}/atestacion/nonce`);
  });

  test('respuesta no ok: usa motivo del panel o http-<status>', async () => {
    manejador = async (url) =>
      url.endsWith('/nonce')
        ? json({ nonce: 'YQ' })
        : json({ ok: false, motivo: 'nonce-reusado' }, 409);
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'nonce-reusado' });

    manejador = async (url) =>
      url.endsWith('/nonce') ? json({ nonce: 'YQ' }) : json({ ok: false }, 500);
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'http-500' });
  });

  test('error de red al enviar: motivo del Error o envio-red', async () => {
    let fase = 0;
    manejador = async () => {
      fase += 1;
      if (fase === 1) return json({ nonce: 'YQ' });
      throw new Error('socket cerrado');
    };
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'socket cerrado' });

    fase = 0;
    manejador = async () => {
      fase += 1;
      if (fase === 1) return json({ nonce: 'YQ' });
      throw 42;
    };
    await expect(verificarConPanel()).resolves.toMatchObject({ ok: false });
  });

  test('respuesta ok pero sin clave/pubkey string → respuesta-ilegible', async () => {
    manejador = async (url) =>
      url.endsWith('/nonce')
        ? json({ nonce: 'YQ' })
        : json({ ok: true, clave: 'c' });
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'respuesta-ilegible' });

    manejador = async (url) =>
      url.endsWith('/nonce')
        ? json({ nonce: 'YQ' })
        : json({ ok: true, clave: 'c', pubkey: 7 });
    await expect(verificarConPanel()).resolves.toEqual({ ok: false, motivo: 'respuesta-ilegible' });
  });

  test('si setMeta falla al persistir, igual devuelve la identidad verificada', async () => {
    db.setMeta.mockImplementationOnce(async () => {
      throw new Error('sin idb');
    });
    manejador = async (url) =>
      url.endsWith('/nonce')
        ? json({ nonce: 'YQ' })
        : json({ ok: true, clave: 'c', pubkey: 'p' });
    const resultado = await verificarConPanel();
    expect(resultado.ok).toBe(true);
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

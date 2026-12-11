import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

type Mensaje = { id: number; buffer: ArrayBuffer; name: string };

const h = vi.hoisted(() => {
  const w = {
    responder: null as null | ((mensaje: Mensaje) => Record<string, unknown>),
  };
  class WorkerFalso {
    onmessage: ((evento: { data: Record<string, unknown> }) => void) | null = null;
    postMessage(mensaje: Mensaje) {
      const respuesta = w.responder?.(mensaje) ?? { ok: false, error: 'sin guion' };
      setTimeout(() => this.onmessage?.({ data: { id: mensaje.id, ...respuesta } }), 0);
    }
  }
  (globalThis as Record<string, unknown>).Worker = WorkerFalso;
  return { w };
});

vi.mock('../src/data/corporate', () => ({
  applyCorporateActions: vi.fn((parsed: Record<string, unknown>) => ({
    ...parsed,
    ajustado: true,
  })),
}));

import { applyCorporateActions } from '../src/data/corporate';
import { crearImportador } from '../src/features/sources/import';
import { ctxFalso, instalarGlobales } from './ayuda/fakes';

type Espias = Record<string, ReturnType<typeof vi.fn>>;

function parsed(extra: Record<string, unknown> = {}) {
  return {
    symbol: 'EURUSD',
    timeframe: '1m',
    count: 100,
    from: 1,
    to: 2,
    columns: [],
    quality: { gaps: 0, duplicates: 0, invalid: 0 },
    meta: { source: 'csv', timezone: 'UTC' },
    ...extra,
  };
}

function archivo(name = 'EURUSD.csv'): File {
  return {
    name,
    arrayBuffer: async () => new ArrayBuffer(8),
  } as unknown as File;
}

describe('importador', () => {
  let entorno: ReturnType<typeof instalarGlobales>;

  beforeEach(() => {
    entorno = instalarGlobales();
    h.w.responder = () => ({ ok: true, parsed: parsed() });
  });

  afterEach(() => {
    entorno.quitar();
    vi.restoreAllMocks();
  });

  test('una lista vacía no hace nada', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: true, descargarUno: false, exportar: true, importar: true,
      papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });
    await crearImportador(() => ctx).importar([] as unknown as FileList);

    expect(ctx.shell.progreso).not.toHaveBeenCalled();
    expect((ctx.store as unknown as Espias).saveDataset).not.toHaveBeenCalled();
  });

  test('un archivo válido se guarda, se activa y se resume', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: true, descargarUno: false, exportar: true, importar: true,
      papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });

    await crearImportador(() => ctx).importar([archivo()] as unknown as FileList);

    const almacen = ctx.store as unknown as Espias;
    expect(almacen.saveDataset).toHaveBeenCalledTimes(1);
    expect(almacen.saveDataset.mock.calls[0][0]).toMatchObject({
      symbol: 'EURUSD',
      count: 100,
      source: 'csv',
    });
    expect(almacen.setMeta).toHaveBeenCalledWith('active', 'EURUSD');
    expect(ctx.shell.ocultarProgreso).toHaveBeenCalled();
    expect(ctx.shell.toast).toHaveBeenCalled();
    expect(ctx.chart.activar).toHaveBeenCalledWith('EURUSD');
    expect(ctx.library.render).toHaveBeenCalled();
  });

  test('con varios archivos avisa del resumen y de los avisos de calidad', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: true, descargarUno: false, exportar: true, importar: true,
      papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });
    h.w.responder = (mensaje) => ({
      ok: true,
      parsed: parsed({
        symbol: mensaje.name.replace('.csv', ''),
        quality: { gaps: 1, duplicates: 0, invalid: 0 },
      }),
    });
    (ctx.store as unknown as Espias).getMeta.mockResolvedValue('EURUSD');

    await crearImportador(() => ctx).importar([
      archivo('EURUSD.csv'),
      archivo('BTCUSDT.csv'),
    ] as unknown as FileList);

    const almacen = ctx.store as unknown as Espias;
    expect(almacen.saveDataset).toHaveBeenCalledTimes(2);
    expect(almacen.setMeta).not.toHaveBeenCalledWith('active', expect.any(String));
    expect(ctx.chart.activar).toHaveBeenCalledWith('EURUSD');
    expect(ctx.shell.toast).toHaveBeenCalled();
  });

  test('si un archivo falla pero otro se guarda, informa del fallo sin abortar', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: true, descargarUno: false, exportar: true, importar: true,
      papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });
    h.w.responder = (mensaje) =>
      mensaje.name === 'malo.csv'
        ? { ok: false, error: 'CSV ilegible' }
        : { ok: true, parsed: parsed() };

    await crearImportador(() => ctx).importar([
      archivo('malo.csv'),
      archivo('EURUSD.csv'),
    ] as unknown as FileList);

    expect((ctx.store as unknown as Espias).saveDataset).toHaveBeenCalledTimes(1);
    expect(ctx.shell.toast).toHaveBeenCalled();
    expect(ctx.chart.activar).toHaveBeenCalled();
  });

  test('si todos fallan, no guarda y avisa del error', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: true, descargarUno: false, exportar: true, importar: true,
      papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });
    h.w.responder = () => ({ ok: false, error: 'CSV ilegible' });

    await crearImportador(() => ctx).importar([archivo('malo.csv')] as unknown as FileList);

    expect((ctx.store as unknown as Espias).saveDataset).not.toHaveBeenCalled();
    expect(ctx.shell.ocultarProgreso).toHaveBeenCalled();
    expect(ctx.shell.toast).toHaveBeenCalledWith(expect.stringContaining('CSV ilegible'));
  });

  test('un fallo inesperado del almacén también se comunica', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: true, descargarUno: false, exportar: true, importar: true,
      papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });
    (ctx.store as unknown as Espias).saveDataset.mockRejectedValue(new Error('sin espacio'));

    await crearImportador(() => ctx).importar([archivo()] as unknown as FileList);

    expect(ctx.shell.toast).toHaveBeenCalledWith('sin espacio');
    expect(ctx.chart.activar).not.toHaveBeenCalled();
  });

  test('aplica los ajustes corporativos pendientes solo al primer archivo y los limpia', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: true, descargarUno: false, exportar: true, importar: true,
      papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });
    const ajuste = { id: 'c1', type: 'split' as const, date: 1, ratio: 2 };
    ctx.estado.set({ pendingCorporate: [ajuste] });

    await crearImportador(() => ctx).importar([
      archivo('EURUSD.csv'),
      archivo('BTCUSDT.csv'),
    ] as unknown as FileList);

    const almacen = ctx.store as unknown as Espias;
    expect(applyCorporateActions).toHaveBeenCalledTimes(1);
    expect(almacen.setMeta).toHaveBeenCalledWith('pendingCorporate', []);
    expect(ctx.estado.get().pendingCorporate).toEqual([]);
    expect(almacen.saveDataset.mock.calls[0][0]).toMatchObject({ adjustments: [ajuste] });
  });

  // Fase 0 Esencial: sin exportar, un CSV de más de 31 días se rechaza
  // antes de guardarlo; el de exactamente 31 días sí entra.
  test('Fase 0 Esencial: rechaza un CSV de más de 31 días', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: false, descargarUno: true, exportar: false, importar: true,
      papel: false, script: false, mt5: false, coachVisible: false, lectura: false,
    });
    h.w.responder = () => ({ ok: true, parsed: parsed({ from: 0, to: 32 * 86_400_000 }) });

    await crearImportador(() => ctx).importar([archivo()] as unknown as FileList);

    expect((ctx.store as unknown as Espias).saveDataset).not.toHaveBeenCalled();
    expect(ctx.shell.toast).toHaveBeenCalledWith(expect.stringContaining('31 días'));
  });

  test('Fase 0 Esencial: un CSV de exactamente 31 días sí se guarda', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: false, descargarUno: true, exportar: false, importar: true,
      papel: false, script: false, mt5: false, coachVisible: false, lectura: false,
    });
    h.w.responder = () => ({ ok: true, parsed: parsed({ from: 0, to: 31 * 86_400_000 }) });

    await crearImportador(() => ctx).importar([archivo()] as unknown as FileList);

    expect((ctx.store as unknown as Espias).saveDataset).toHaveBeenCalledTimes(1);
  });

  test('sin activo previo ni archivo mayor no inventa un activo', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: true, descargarUno: false, exportar: true, importar: true,
      papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });
    h.w.responder = () => ({ ok: true, parsed: parsed({ count: 0 }) });

    await crearImportador(() => ctx).importar([archivo()] as unknown as FileList);

    expect((ctx.store as unknown as Espias).setMeta).not.toHaveBeenCalledWith(
      'active',
      expect.any(String),
    );
    expect(ctx.chart.limpiar).toHaveBeenCalled();
  });
});

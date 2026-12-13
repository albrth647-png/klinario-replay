import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { DatasetRecord } from '../src/data/db';
import { crearBiblioteca } from '../src/features/library/orchestrator';
import { instalarGlobales, nodoFalso, type NodoFalso } from './ayuda/fakes';
import { ctxFalso } from './ayuda/fakes';

type Espias = Record<string, ReturnType<typeof vi.fn>>;

function dataset(symbol: string, extra: Partial<DatasetRecord> = {}): DatasetRecord {
  return {
    symbol,
    timeframe: '1m',
    count: 100,
    from: Date.parse('2026-01-01T00:00:00Z'),
    to: Date.parse('2026-01-02T00:00:00Z'),
    savedAt: 1,
    columns: [],
    ...extra,
  } as DatasetRecord;
}

describe('biblioteca', () => {
  let entorno: ReturnType<typeof instalarGlobales>;

  beforeEach(() => {
    entorno = instalarGlobales();
  });

  afterEach(() => {
    entorno.quitar();
    vi.restoreAllMocks();
  });

  test('abre el diálogo y pinta la lista con el activo marcado', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([dataset('EURUSD'), dataset('BTCUSDT')]);
    ctx.estado.set({ dataset: dataset('BTCUSDT') });

    const biblioteca = crearBiblioteca(() => ctx);
    biblioteca.abrir();
    await vi.waitFor(() =>
      expect((ctx.dom.libList as unknown as NodoFalso).innerHTML).toContain('EURUSD'),
    );

    expect((ctx.dom.lib as unknown as NodoFalso).open).toBe(true);
    expect((ctx.dom.libList as unknown as NodoFalso).innerHTML).toContain('BTCUSDT');
    expect((ctx.dom.libList as unknown as NodoFalso).innerHTML).toContain('lib-item active');
    expect((ctx.dom.libNote as unknown as NodoFalso).textContent).toContain('2 activos');
  });

  test('sin almacenamiento estimado no inventa la nota de uso', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([dataset('EURUSD')]);
    vi.stubGlobal('navigator', { language: 'es-ES' });

    await crearBiblioteca(() => ctx).render();

    expect((ctx.dom.libNote as unknown as NodoFalso).textContent).toBe('1 activo');
  });

  test('activar cierra sin pedir nada si el símbolo ya está cargado', async () => {
    const ctx = ctxFalso();
    ctx.estado.set({ dataset: dataset('EURUSD') });

    await crearBiblioteca(() => ctx).activar('EURUSD');

    expect(ctx.chart.activar).not.toHaveBeenCalled();
    expect((ctx.dom.lib as unknown as NodoFalso).open).toBe(false);
  });

  test('si el swap falla, el diálogo sigue abierto y no se repinta lejos', async () => {
    const ctx = ctxFalso();
    const chart = ctx.chart as unknown as Espias;
    chart.activar.mockResolvedValue(false);
    const store = ctx.store as unknown as Espias;

    await crearBiblioteca(() => ctx).activar('EURUSD');

    expect(chart.activar).toHaveBeenCalledWith('EURUSD');
    expect((ctx.dom.lib as unknown as NodoFalso).open).toBe(false);
    expect(store.listDatasets).not.toHaveBeenCalled();
  });

  test('activar con éxito cierra el diálogo y refresca la lista', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;

    await crearBiblioteca(() => ctx).activar('EURUSD');

    expect(ctx.chart.activar).toHaveBeenCalledWith('EURUSD');
    expect((ctx.dom.lib as unknown as NodoFalso).open).toBe(false);
    expect(store.listDatasets).toHaveBeenCalled();
  });

  test('borrar pregunta antes y respeta la cancelación', async () => {
    const ctx = ctxFalso();
    (entorno.win.confirm as ReturnType<typeof vi.fn>).mockReturnValue(false);
    const store = ctx.store as unknown as Espias;

    await crearBiblioteca(() => ctx).borrar('EURUSD');

    expect(store.deleteDataset).not.toHaveBeenCalled();
  });

  test('borrar el activo salta al siguiente dataset', async () => {
    const ctx = ctxFalso();
    ctx.estado.set({ dataset: dataset('BTCUSDT') });
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([dataset('EURUSD')]);

    await crearBiblioteca(() => ctx).borrar('BTCUSDT');

    expect(store.deleteDataset).toHaveBeenCalledWith('BTCUSDT');
    expect(ctx.chart.activar).toHaveBeenCalledWith('EURUSD');
    expect(ctx.chart.limpiar).not.toHaveBeenCalled();
  });

  test('borrar el último activo deja el gráfico y el meta vacíos', async () => {
    const ctx = ctxFalso();
    ctx.estado.set({ dataset: dataset('BTCUSDT') });
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([]);

    await crearBiblioteca(() => ctx).borrar('BTCUSDT');

    expect(store.setMeta).toHaveBeenCalledWith('active', '');
    expect(ctx.chart.limpiar).toHaveBeenCalled();
    expect(ctx.chart.activar).not.toHaveBeenCalled();
  });

  test('borrar un activo que no está cargado no toca el gráfico', async () => {
    const ctx = ctxFalso();
    ctx.estado.set({ dataset: dataset('BTCUSDT') });
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([dataset('EURUSD')]);

    await crearBiblioteca(() => ctx).borrar('EURUSD');

    expect(ctx.chart.activar).not.toHaveBeenCalled();
    expect(ctx.chart.limpiar).not.toHaveBeenCalled();
  });

  test('borrar todo vacía activos, diario, gráfico y emite data:cleared', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([dataset('EURUSD'), dataset('BTCUSDT')]);
    const hechos: string[] = [];
    ctx.bus.on('data:cleared', () => hechos.push('data:cleared'));

    // borrarTodo no está en la API pública: se llega por el botón del diálogo.
    crearBiblioteca(() => ctx).montar();
    (ctx.dom.libWipe as unknown as NodoFalso).click();
    await vi.waitFor(() => expect(hechos).toContain('data:cleared'));

    expect(store.deleteDataset).toHaveBeenCalledTimes(2);
    expect(store.clearTrades).toHaveBeenCalled();
    expect(ctx.chart.limpiar).toHaveBeenCalled();
    expect(ctx.journal.refreshBadge).toHaveBeenCalled();
    expect(hechos).toEqual(['data:cleared']);
  });

  test('añadir un dividendo válido lo deja pendiente y lo persiste', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    entorno.nodos.get('corpType') ?? entorno.doc.getElementById('corpType');
    const tipo = entorno.doc.getElementById('corpType') as unknown as NodoFalso;
    const fecha = entorno.doc.getElementById('corpDate') as unknown as NodoFalso;
    const valor = entorno.doc.getElementById('corpValue') as unknown as NodoFalso;
    tipo.value = 'dividend';
    fecha.value = '2026-02-01';
    valor.value = '0,75';
    const add = nodoFalso('corpAdd');

    crearBiblioteca(() => ctx).montar();
    (ctx.dom.corporate as unknown as NodoFalso).dispatch('click', { target: add });
    await vi.waitFor(() => expect(store.setMeta).toHaveBeenCalled());

    const pendientes = ctx.estado.get().pendingCorporate;
    expect(pendientes).toHaveLength(1);
    expect(pendientes[0]).toMatchObject({ type: 'dividend', amount: 0.75 });
    expect(store.setMeta).toHaveBeenCalledWith('pendingCorporate', pendientes);
  });

  test('valida fecha, valor y ratio de cada tipo de ajuste', () => {
    const ctx = ctxFalso();
    const tipo = entorno.doc.getElementById('corpType') as unknown as NodoFalso;
    const fecha = entorno.doc.getElementById('corpDate') as unknown as NodoFalso;
    const valor = entorno.doc.getElementById('corpValue') as unknown as NodoFalso;
    const add = nodoFalso('corpAdd');
    crearBiblioteca(() => ctx).montar();
    const corporate = ctx.dom.corporate as unknown as NodoFalso;

    fecha.value = '';
    corporate.dispatch('click', { target: add });

    fecha.value = '2026-02-01';
    valor.value = 'abc';
    corporate.dispatch('click', { target: add });

    tipo.value = 'split';
    valor.value = '0';
    corporate.dispatch('click', { target: add });

    tipo.value = 'dividend';
    valor.value = '-1';
    corporate.dispatch('click', { target: add });

    tipo.value = 'rollover';
    valor.value = '0';
    corporate.dispatch('click', { target: add });

    expect(ctx.shell.toast).toHaveBeenCalledTimes(5);
    expect(ctx.estado.get().pendingCorporate).toHaveLength(0);
  });

  test('quitar un ajuste pendiente lo borra del estado y del meta', async () => {
    const ctx = ctxFalso();
    ctx.estado.set({
      pendingCorporate: [{ id: 'crp-1', type: 'split', date: 1, ratio: 2 }],
    });
    const store = ctx.store as unknown as Espias;
    const quitar = nodoFalso('quitar');
    quitar.dataset.corpDel = 'crp-1';

    crearBiblioteca(() => ctx).montar();
    (ctx.dom.corporate as unknown as NodoFalso).dispatch('click', { target: quitar });
    await vi.waitFor(() => expect(store.setMeta).toHaveBeenCalled());

    expect(ctx.estado.get().pendingCorporate).toEqual([]);
    expect(store.setMeta).toHaveBeenCalledWith('pendingCorporate', []);
  });

  test('un click sin ajuste ni botón conocido no hace nada', () => {
    const ctx = ctxFalso();
    crearBiblioteca(() => ctx).montar();

    (ctx.dom.corporate as unknown as NodoFalso).dispatch('click', { target: null });
    (ctx.dom.corporate as unknown as NodoFalso).dispatch('click', {
      target: nodoFalso('otro'),
    });

    expect(ctx.estado.get().pendingCorporate).toEqual([]);
  });

  test('borrar todo cancelado no toca nada', async () => {
    const ctx = ctxFalso();
    (entorno.win.confirm as ReturnType<typeof vi.fn>).mockReturnValue(false);
    const store = ctx.store as unknown as Espias;

    crearBiblioteca(() => ctx).montar();
    (ctx.dom.libWipe as unknown as NodoFalso).click();

    expect(store.deleteDataset).not.toHaveBeenCalled();
    expect(store.clearTrades).not.toHaveBeenCalled();
  });

  test('añadir un split válido lo deja pendiente con su ratio', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const tipo = entorno.doc.getElementById('corpType') as unknown as NodoFalso;
    const fecha = entorno.doc.getElementById('corpDate') as unknown as NodoFalso;
    const valor = entorno.doc.getElementById('corpValue') as unknown as NodoFalso;
    tipo.value = 'split';
    fecha.value = '2026-02-01';
    valor.value = '2';
    const add = nodoFalso('corpAdd');

    crearBiblioteca(() => ctx).montar();
    (ctx.dom.corporate as unknown as NodoFalso).dispatch('click', { target: add });
    await vi.waitFor(() => expect(store.setMeta).toHaveBeenCalled());

    expect(ctx.estado.get().pendingCorporate).toHaveLength(1);
    expect(ctx.estado.get().pendingCorporate[0]).toMatchObject({ type: 'split', ratio: 2 });
  });

  test('añadir un rollover válido lo deja pendiente con su ajuste', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const tipo = entorno.doc.getElementById('corpType') as unknown as NodoFalso;
    const fecha = entorno.doc.getElementById('corpDate') as unknown as NodoFalso;
    const valor = entorno.doc.getElementById('corpValue') as unknown as NodoFalso;
    tipo.value = 'rollover';
    fecha.value = '2026-02-01';
    valor.value = '-1,5';
    const add = nodoFalso('corpAdd');

    crearBiblioteca(() => ctx).montar();
    (ctx.dom.corporate as unknown as NodoFalso).dispatch('click', { target: add });
    await vi.waitFor(() => expect(store.setMeta).toHaveBeenCalled());

    expect(ctx.estado.get().pendingCorporate).toHaveLength(1);
    expect(ctx.estado.get().pendingCorporate[0]).toMatchObject({ type: 'rollover', adjustment: -1.5 });
  });

  test('sin campos de fecha o valor en el DOM no rompe ni añade nada', () => {
    const ctx = ctxFalso();
    const buscar = entorno.doc.getElementById.bind(entorno.doc);
    vi.spyOn(entorno.doc, 'getElementById').mockImplementation(((id: string) =>
      id === 'corpDate' || id === 'corpValue' ? null : buscar(id)) as typeof buscar);
    const tipo = entorno.doc.getElementById('corpType') as unknown as NodoFalso;
    tipo.value = 'split';
    const add = nodoFalso('corpAdd');

    crearBiblioteca(() => ctx).montar();
    (ctx.dom.corporate as unknown as NodoFalso).dispatch('click', { target: add });

    expect(ctx.estado.get().pendingCorporate).toEqual([]);
    expect(ctx.shell.toast).toHaveBeenCalled();
  });

  test('con solo descargarUno la descarga se abre igual', async () => {
    const ctx = ctxFalso();
    crearBiblioteca(() => ctx).montar();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: false, descargarUno: true, exportar: false, importar: true, papel: false, script: false, mt5: false, coachVisible: false, lectura: false,
    });

    (ctx.dom.libDownload as unknown as NodoFalso).click();
    await vi.waitFor(() => expect(ctx.sources.abrirDescarga).toHaveBeenCalled());

    expect(ctx.shell.toast).not.toHaveBeenCalledWith(expect.stringContaining('lectura'));
  });

  test('montar cablea botones, importación, descarga y borrado de la lista', async () => {
    const ctx = ctxFalso();
    const biblioteca = crearBiblioteca(() => ctx);
    biblioteca.montar();

    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
      replay: true, descargar: true, descargarUno: false, exportar: true, importar: true, papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
    });

    (ctx.dom.libBtn as unknown as NodoFalso).click();
    expect((ctx.dom.lib as unknown as NodoFalso).open).toBe(true);

    (ctx.dom.libImport as unknown as NodoFalso).click();
    expect((ctx.dom.file as unknown as NodoFalso).click).toBeTypeOf('function');

    (ctx.dom.libDownload as unknown as NodoFalso).click();
    await vi.waitFor(() => expect(ctx.sources.abrirDescarga).toHaveBeenCalled());

    const borrar = nodoFalso('del');
    borrar.dataset.del = 'EURUSD';
    (ctx.dom.libList as unknown as NodoFalso).dispatch('click', {
      target: { closest: () => borrar },
    });
    await vi.waitFor(() =>
      expect((ctx.store as unknown as Espias).deleteDataset).toHaveBeenCalledWith('EURUSD'),
    );

    const abrir = nodoFalso('sym');
    abrir.dataset.sym = 'BTCUSDT';
    (ctx.dom.libList as unknown as NodoFalso).dispatch('click', {
      target: { closest: () => abrir },
    });
    await vi.waitFor(() => expect(ctx.chart.activar).toHaveBeenCalledWith('BTCUSDT'));

    (ctx.dom.libClose as unknown as NodoFalso).click();
    expect((ctx.dom.lib as unknown as NodoFalso).open).toBe(false);
  });
});

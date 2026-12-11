import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { DatasetRecord } from '../src/data/db';
import type { InstrumentSpec } from '../src/data/instruments';

type Manejador = (dato: unknown) => void;

const h = vi.hoisted(() => ({
  cuentaPaper: null as unknown,
  widgets: [] as Array<Record<string, unknown>>,
  papers: [] as Array<Record<string, unknown>>,
  feeds: [] as Array<Record<string, unknown>>,
  barras: [] as Array<{ time: number; open: number; high: number; low: number; close: number }>,
  fuente: null as null | Record<string, unknown>,
  captura: {
    llamadas: [] as Array<Record<string, unknown>>,
    desconectar: null as null | ReturnType<typeof vi.fn>,
    diferida: null as null | { promesa: Promise<unknown>; resolver: () => void },
  },
}));

vi.mock('@tradecanvas/chart', () => {
  class PaperExecutionAdapter {
    manejadores = new Map<string, Manejador[]>();
    setMarkPrice = vi.fn();
    placeOrder = vi.fn(async () => undefined);
    getAccount = vi.fn(() => h.cuentaPaper);
    constructor(public opciones: unknown) {
      h.papers.push(this as unknown as Record<string, unknown>);
    }
    on(tipo: string, oyente: Manejador) {
      const lista = this.manejadores.get(tipo) ?? [];
      lista.push(oyente);
      this.manejadores.set(tipo, lista);
    }
    disparar(tipo: string, dato: unknown) {
      for (const oyente of this.manejadores.get(tipo) ?? []) oyente({ data: dato });
    }
  }
  return { PaperExecutionAdapter };
});

vi.mock('@tradecanvas/chart/widget', () => {
  class ChartWidget {
    chart: Record<string, unknown>;
    manejadores = new Map<string, Manejador[]>();
    setData = vi.fn();
    setTimeframe = vi.fn(async () => undefined);
    replayFrom = vi.fn();
    destroy = vi.fn();
    getTimeframe = vi.fn(() => '1m');
    constructor(public el: unknown, public opciones: unknown) {
      const self = this;
      this.chart = {
        setSymbolInfo: vi.fn(),
        setHistoryLoader: vi.fn(),
        setVisibleRange: vi.fn(),
        setTradingConfig: vi.fn(),
        setCurrentPrice: vi.fn(),
        connectExecution: vi.fn(),
        disconnectExecution: vi.fn(),
        getPositions: vi.fn(() => [{ id: 'p1', stopLoss: 1.05, takeProfit: 1.2 }]),
        getData: vi.fn(() => h.barras),
        on: vi.fn((tipo: string, oyente: Manejador) => {
          const lista = self.manejadores.get(tipo) ?? [];
          lista.push(oyente);
          self.manejadores.set(tipo, lista);
        }),
      };
      h.widgets.push(this as unknown as Record<string, unknown>);
    }
    getChart() {
      return this.chart;
    }
    disparar(tipo: string, dato: unknown) {
      for (const oyente of this.manejadores.get(tipo) ?? []) oyente(dato);
    }
  }
  return { ChartWidget };
});

vi.mock('@tradecanvas/chart/widget/locales', () => ({
  de: {},
  en: {},
  es: {},
  fr: {},
  ja: {},
  ko: {},
  pt: {},
  zh: {},
}));

vi.mock('../src/data/csv', () => ({ toBars: () => h.barras }));

vi.mock('../src/data/db', () => ({
  loadInstrument: vi.fn(async () => null),
  saveInstrument: vi.fn(async () => undefined),
  getMeta: vi.fn(async () => undefined),
  setMeta: vi.fn(async () => undefined),
}));

vi.mock('../src/data/sources', () => {
  class DataFeed {
    setSource = vi.fn();
    createHistoryLoader = vi.fn(() => ({ id: 'loader' }));
    constructor(public fuente: unknown, public store: unknown) {
      h.feeds.push(this as unknown as Record<string, unknown>);
    }
  }
  class IndexedDbM1Store {}
  return {
    DataFeed,
    IndexedDbM1Store,
    getCatalog: () => ({ forAssetClass: () => h.fuente }),
  };
});

vi.mock('../src/coach/captura', () => ({
  conectarDibujos: vi.fn(async (opciones: Record<string, unknown>) => {
    h.captura.llamadas.push(opciones);
    if (h.captura.diferida) return h.captura.diferida.promesa;
    return { desconectar: h.captura.desconectar ?? vi.fn() };
  }),
}));

import * as db from '../src/data/db';
import { crearChart } from '../src/features/chart/orchestrator';
import { ctxFalso, instalarGlobales, type NodoFalso } from './ayuda/fakes';

type Espias = Record<string, ReturnType<typeof vi.fn>>;

function dataset(symbol = 'EURUSD', extra: Partial<DatasetRecord> = {}): DatasetRecord {
  return {
    symbol,
    timeframe: '1m',
    count: 3,
    from: 1,
    to: 3,
    savedAt: 1,
    columns: [],
    ...extra,
  } as unknown as DatasetRecord;
}

function vela(time: number, close: number) {
  return { time, open: close, high: close + 1, low: close - 1, close };
}

function permisos(extra: Partial<Record<string, boolean>> = {}) {
  return {
    replay: true,
    descargar: true,
    descargarUno: false,
    exportar: true,
    importar: true,
    papel: true,
    script: true,
    mt5: true,
    coachVisible: true,
    lectura: false,
    ...extra,
  };
}

describe('gráfico', () => {
  let entorno: ReturnType<typeof instalarGlobales>;

  beforeEach(() => {
    entorno = instalarGlobales();
    h.widgets.length = 0;
    h.papers.length = 0;
    h.feeds.length = 0;
    h.barras = [vela(1_000, 1.1), vela(2_000, 1.12), vela(3_000, 1.14)];
    h.fuente = null;
    h.captura.llamadas.length = 0;
    h.cuentaPaper = null;
    h.captura.desconectar = vi.fn();
    h.captura.diferida = null;
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      cb();
      return 1;
    });
    vi.mocked(db.loadInstrument).mockResolvedValue(undefined);
    vi.mocked(db.saveInstrument).mockResolvedValue();
    vi.mocked(db.getMeta).mockResolvedValue(undefined);
    vi.mocked(db.setMeta).mockResolvedValue();
  });

  afterEach(() => {
    entorno.quitar();
    vi.restoreAllMocks();
  });

  test('un dataset sin velas no toca el gráfico ni el estado', async () => {
    const ctx = ctxFalso();
    h.barras = [];

    await expect(crearChart(() => ctx).cargar(dataset())).resolves.toBe(false);

    expect(h.widgets).toHaveLength(0);
    expect(ctx.estado.get().dataset).toBeNull();
  });

  test('cargar crea el widget, fija el estado y emite dataset:changed', async () => {
    const ctx = ctxFalso();
    const hechos: string[] = [];
    ctx.bus.on('dataset:changed', (dato) => hechos.push(dato.motivo));
    const chart = crearChart(() => ctx);

    await expect(chart.cargar(dataset())).resolves.toBe(true);

    expect(h.widgets).toHaveLength(1);
    expect((h.widgets[0] as { setData: ReturnType<typeof vi.fn> }).setData).toHaveBeenCalledWith(
      h.barras,
    );
    expect(ctx.estado.get().dataset?.symbol).toBe('EURUSD');
    expect((ctx.dom.sym as unknown as NodoFalso).textContent).toBe('EURUSD');
    expect((ctx.dom.empty as unknown as NodoFalso).hidden).toBe(true);
    expect(ctx.journal.usarFicha).toHaveBeenCalled();
    expect(db.saveInstrument).toHaveBeenCalled();
    expect(hechos).toEqual(['carga']);
    expect(chart.precioMarca()).toBe(1.14);
    expect(chart.barras()).toHaveLength(3);
  });

  test('con ficha guardada no vuelve a inferirla', async () => {
    const ctx = ctxFalso();
    const spec = { symbol: 'EURUSD', currency: 'EUR' } as InstrumentSpec;
    vi.mocked(db.loadInstrument).mockResolvedValue(spec);

    await crearChart(() => ctx).cargar(dataset());

    expect(db.saveInstrument).not.toHaveBeenCalled();
    expect(ctx.journal.usarFicha).toHaveBeenCalledWith(spec);
  });

  test('con fuente para la clase de activo instala el cargador de historia', async () => {
    const ctx = ctxFalso();
    h.fuente = { id: 'fundida' };

    await crearChart(() => ctx).cargar(dataset());

    expect(h.feeds).toHaveLength(1);
    expect((h.feeds[0] as { createHistoryLoader: ReturnType<typeof vi.fn> }).createHistoryLoader)
      .toHaveBeenCalled();
    expect(
      (h.widgets[0] as { chart: { setHistoryLoader: ReturnType<typeof vi.fn> } }).chart
        .setHistoryLoader,
    ).toHaveBeenCalled();
  });

  test('los fills y las posiciones del adaptador llegan al diario', async () => {
    const ctx = ctxFalso();
    (ctx.dom.sheet as unknown as NodoFalso).open = true;
    await crearChart(() => ctx).cargar(dataset());

    const paper = h.papers[0] as Record<string, unknown> & {
      disparar(tipo: string, dato: unknown): void;
    };
    paper.disparar('fill', { positionId: 'p1' });
    paper.disparar('positions', [{ id: 'p1' }]);

    expect(ctx.journal.registrarFill).toHaveBeenCalledWith({ positionId: 'p1' });
    expect(ctx.journal.sincronizarPosiciones).toHaveBeenCalled();
    await vi.waitFor(() => expect(ctx.journal.render).toHaveBeenCalled());
  });

  test('el paso del replay mueve el precio de marca y pide excursiones', async () => {
    const ctx = ctxFalso();
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());

    const widget = h.widgets[0] as { disparar(tipo: string, dato: unknown): void };
    widget.disparar('replayStep', { barIndex: 0 });

    expect(chart.precioMarca()).toBe(1.1);
    expect(ctx.journal.actualizarExcursiones).toHaveBeenCalledWith(h.barras[0]);
    expect(ctx.journal.renderLimitado).toHaveBeenCalled();

    widget.disparar('replayStep', {});
    expect(chart.precioMarca()).toBe(1.14);
  });

  // Paso 4: operar durante el replay usa el precio del paso vigente (el
  // ticket no se pausa ni se bloquea) y, al salir, la marca propia vuelve
  // al cierre de la última vela — el mismo precio que la librería devuelve
  // al papel con `returnMarkToLive`, para que dock, papel y diario no
  // queden desincronizados tras la reproducción.
  test('Paso 4: durante el replay la orden a mercado usa el precio del paso', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const paper = h.papers[0] as { placeOrder: ReturnType<typeof vi.fn> };
    const widget = h.widgets[0] as { disparar(tipo: string, dato: unknown): void };

    widget.disparar('replayStep', { barIndex: 0 });
    await expect(chart.colocarOrden({ side: 'buy', quantity: 1 })).resolves.toEqual({ ok: true });
    expect(paper.placeOrder).toHaveBeenLastCalledWith({
      side: 'buy',
      type: 'market',
      price: 1.1,
      quantity: 1,
    });

    widget.disparar('replayStep', { barIndex: 1 });
    await expect(chart.colocarOrden({ side: 'sell', quantity: 1 })).resolves.toEqual({ ok: true });
    expect(paper.placeOrder).toHaveBeenLastCalledWith({
      side: 'sell',
      type: 'market',
      price: 1.12,
      quantity: 1,
    });
  });

  test('Paso 4: al salir del replay la marca vuelve al último cierre', async () => {
    const ctx = ctxFalso();
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const paper = h.papers[0] as { setMarkPrice: ReturnType<typeof vi.fn> };
    const chartFalso = (h.widgets[0] as {
      chart: { setCurrentPrice: ReturnType<typeof vi.fn> };
    }).chart;
    const widget = h.widgets[0] as { disparar(tipo: string, dato: unknown): void };
    const precios: number[] = [];
    ctx.bus.on('precio:changed', (dato) => precios.push(dato.precio));
    paper.setMarkPrice.mockClear();
    chartFalso.setCurrentPrice.mockClear();

    widget.disparar('replayStep', { barIndex: 0 });
    expect(chart.precioMarca()).toBe(1.1);

    // Pausar no es salir: la marca sigue donde está el replay.
    widget.disparar('replayState', { state: 'paused' });
    expect(chart.precioMarca()).toBe(1.1);

    widget.disparar('replayState', { state: 'stopped' });
    expect(chart.precioMarca()).toBe(1.14);
    expect(precios).toEqual([1.1, 1.14]);
    // Papel y línea de precio del gráfico alineados con la marca restaurada.
    expect(paper.setMarkPrice).toHaveBeenLastCalledWith(1.14, 3_000);
    expect(chartFalso.setCurrentPrice).toHaveBeenLastCalledWith(1.14);
  });

  test('el rango visible alimenta el punto de arranque del replay', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const widget = h.widgets[0] as {
      disparar(tipo: string, dato: unknown): void;
      replayFrom: ReturnType<typeof vi.fn>;
    };

    widget.disparar('visibleRangeChange', { from: 2_000 });
    chart.replayDesdeVisible();

    expect(widget.replayFrom).toHaveBeenCalledWith(1, false);

    widget.disparar('visibleRangeChange', { fromTime: 3_000 });
    chart.replayDesdeVisible();
    expect(widget.replayFrom).toHaveBeenLastCalledWith(2, false);
  });

  test('el replay respeta el derecho y avisa si no hay datos', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos({ replay: false }));
    const chart = crearChart(() => ctx);

    chart.replayDesdeVisible();
    expect(ctx.shell.toast).toHaveBeenCalledTimes(1);

    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    chart.replayDesdeVisible();
    expect(ctx.shell.toast).toHaveBeenCalledTimes(2);
  });

  test('indiceDesde devuelve la primera vela que alcanza el tiempo', async () => {
    const ctx = ctxFalso();
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());

    expect(chart.indiceDesde(0)).toBe(0);
    expect(chart.indiceDesde(2_000)).toBe(1);
    expect(chart.indiceDesde(2_500)).toBe(2);
    expect(chart.indiceDesde(9_999)).toBe(2);
  });

  test('activar falla con aviso si el activo no existe o no tiene velas', async () => {
    const ctx = ctxFalso();
    const chart = crearChart(() => ctx);
    (ctx.store as unknown as Espias).loadDataset.mockResolvedValue(null);

    await expect(chart.activar('EURUSD')).resolves.toBe(false);
    expect(ctx.shell.toast).toHaveBeenCalled();

    (ctx.store as unknown as Espias).loadDataset.mockResolvedValue(dataset());
    h.barras = [];
    await expect(chart.activar('EURUSD')).resolves.toBe(false);
    expect(ctx.shell.toast).toHaveBeenCalledTimes(2);
  });

  test('activar carga, guarda el activo y emite active:changed', async () => {
    const ctx = ctxFalso();
    (ctx.store as unknown as Espias).loadDataset.mockResolvedValue(dataset());
    const hechos: string[] = [];
    ctx.bus.on('active:changed', (dato) => hechos.push(dato.symbol));

    await expect(crearChart(() => ctx).activar('EURUSD')).resolves.toBe(true);

    expect((ctx.store as unknown as Espias).setMeta).toHaveBeenCalledWith('active', 'EURUSD');
    expect(hechos).toEqual(['EURUSD']);
  });

  test('recargar rehace el widget del dataset actual y no hace nada sin activo', async () => {
    const ctx = ctxFalso();
    const chart = crearChart(() => ctx);

    await chart.recargar();
    expect(h.widgets).toHaveLength(0);

    ctx.estado.set({ dataset: dataset() });
    await chart.recargar();
    expect(h.widgets).toHaveLength(1);
  });

  test('limpiar desmonta, vacía el estado y emite el borrado', async () => {
    const ctx = ctxFalso();
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const hechos: Array<string | null> = [];
    ctx.bus.on('dataset:changed', (dato) => hechos.push(dato.dataset?.symbol ?? null));

    chart.limpiar();

    expect(ctx.estado.get().dataset).toBeNull();
    expect((ctx.dom.sym as unknown as NodoFalso).textContent).toBe('KLINARIO');
    expect((ctx.dom.empty as unknown as NodoFalso).hidden).toBe(false);
    expect(chart.widget()).toBeNull();
    expect(chart.barras()).toEqual([]);
    expect(chart.precioMarca()).toBe(0);
    expect(hechos).toEqual([null]);
  });

  test('desmontar corta ejecución, alimentación y captura', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    h.fuente = {};
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    // La conexión de captura es asíncrona: hay que esperarla antes de desmontar.
    await vi.waitFor(() => expect(h.captura.llamadas).toHaveLength(1));
    const widget = h.widgets[0] as { chart: Record<string, ReturnType<typeof vi.fn>> };

    chart.limpiar();

    expect(widget.chart.disconnectExecution).toHaveBeenCalled();
    expect((h.widgets[0] as { destroy: ReturnType<typeof vi.fn> }).destroy).toHaveBeenCalled();
    expect((h.feeds[0] as { setSource: ReturnType<typeof vi.fn> }).setSource).toHaveBeenCalledWith(
      null,
    );
    expect(h.captura.desconectar).toHaveBeenCalled();
  });

  test('montar escucha la licencia, la ficha y el botón de replay', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    chart.montar();
    await chart.cargar(dataset());
    await vi.waitFor(() => expect(h.captura.llamadas.length).toBe(1));

    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(
      permisos({ replay: false, coachVisible: false }),
    );
    ctx.bus.emit('entitlement:changed', { derecho: null });
    expect(h.captura.desconectar).toHaveBeenCalled();

    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    ctx.bus.emit('entitlement:changed', { derecho: null });
    await vi.waitFor(() => expect(h.captura.llamadas.length).toBe(2));

    ctx.bus.emit('instrument:changed', { symbol: 'EURUSD' });
    await vi.waitFor(() => expect(h.widgets.length).toBe(2));

    (ctx.dom.replay as unknown as NodoFalso).click();
    await vi.waitFor(() =>
      expect(
        (h.widgets[1] as { replayFrom: ReturnType<typeof vi.fn> }).replayFrom,
      ).toHaveBeenCalled(),
    );
  });

  test('sin permiso de coach no conecta la captura de dibujos', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos({ coachVisible: false }));
    ctx.estado.set({ dataset: dataset() });
    const chart = crearChart(() => ctx);

    await chart.conectarCaptura();

    expect(h.captura.llamadas).toHaveLength(0);
  });

  test('sin widget o sin dataset tampoco conecta', async () => {
    const ctx = ctxFalso();
    const chart = crearChart(() => ctx);
    await chart.conectarCaptura();

    ctx.estado.set({ dataset: dataset() });
    await chart.conectarCaptura();

    expect(h.captura.llamadas).toHaveLength(0);
  });

  test('conecta una vez por widget y guarda los almacenes de dibujos', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    ctx.estado.set({ dataset: dataset() });
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    await vi.waitFor(() => expect(h.captura.llamadas).toHaveLength(1));

    await chart.conectarCaptura();
    expect(h.captura.llamadas).toHaveLength(1);

    const opciones = h.captura.llamadas[0] as {
      symbol: string;
      almacen: { guardar(registro: unknown): Promise<unknown> };
    };
    expect(opciones.symbol).toBe('EURUSD');
    await opciones.almacen.guardar({ id: 'd1' });
    expect((ctx.store as unknown as Espias).saveDrawing).toHaveBeenCalled();
  });

  test('si el chart cambia mientras carga la captura, no deja oyentes viejos', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    ctx.estado.set({ dataset: dataset() });
    let liberar: (captura: unknown) => void = () => undefined;
    const pendiente = new Promise<unknown>((resolver) => {
      liberar = resolver;
    });
    h.captura.diferida = { promesa: pendiente, resolver: () => undefined };
    const chart = crearChart(() => ctx);
    const vieja = vi.fn();

    await chart.cargar(dataset('EURUSD'));
    await vi.waitFor(() => expect(h.captura.llamadas).toHaveLength(1));

    h.captura.diferida = null;
    h.barras = [vela(1_000, 2), vela(2_000, 3), vela(3_000, 4)];
    await chart.cargar(dataset('BTCUSDT'));
    await vi.waitFor(() => expect(h.captura.llamadas).toHaveLength(2));

    liberar({ desconectar: vieja });
    await vi.waitFor(() => expect(vieja).toHaveBeenCalled());
  });

  test('cargar restaura la temporalidad y el rango guardados', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    vi.mocked(db.getMeta).mockResolvedValue({ timeframe: '5m', from: 1_500, to: 2_500 });
    const chart = crearChart(() => ctx);

    await chart.cargar(dataset());

    const widget = h.widgets[0] as {
      setTimeframe: ReturnType<typeof vi.fn>;
      chart: { setVisibleRange: ReturnType<typeof vi.fn> };
    };
    expect(widget.setTimeframe).toHaveBeenCalledWith('5m');
    expect(widget.chart.setVisibleRange).toHaveBeenCalledWith(1_500, 2_500);
  });

  test('guarda la temporalidad y el rango al mover la vista', async () => {
    vi.useFakeTimers();
    try {
      const ctx = ctxFalso();
      (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
      const chart = crearChart(() => ctx);
      await chart.cargar(dataset());
      // El rAF inicial marca la vista como restaurada antes de aceptar eventos.
      vi.runAllTimers();
      vi.mocked(db.setMeta).mockClear();

      const widget = h.widgets[0] as { disparar(tipo: string, dato: unknown): void };
      widget.disparar('timeframeChange', { timeframe: '15m', previous: '1m' });
      widget.disparar('visibleRangeChange', { from: 1_500, to: 2_500 });
      vi.advanceTimersByTime(400);

      expect(db.setMeta).toHaveBeenCalledWith('chart:EURUSD', {
        timeframe: '15m',
        from: 1_500,
        to: 2_500,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  test('los accesores leen el estado vivo del widget y del adaptador', async () => {
    const ctx = ctxFalso();
    const chart = crearChart(() => ctx);
    expect(chart.chart()).toBeNull();
    expect(chart.paper()).toBeNull();

    await chart.cargar(dataset());
    expect(chart.chart()).toBe((h.widgets[0] as { chart: unknown }).chart);
    expect(chart.paper()).toBe(h.papers[0]);

    chart.limpiar();
    expect(chart.chart()).toBeNull();
    expect(chart.paper()).toBeNull();
  });

  test('el almacén de dibujos lista y borra contra el puerto del contexto', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    await crearChart(() => ctx).cargar(dataset());
    await vi.waitFor(() => expect(h.captura.llamadas).toHaveLength(1));

    const opciones = h.captura.llamadas[0] as {
      almacen: { listar(symbol: string): Promise<unknown>; borrar(id: string): Promise<unknown> };
    };
    await opciones.almacen.listar('EURUSD');
    await opciones.almacen.borrar('d1');

    const store = ctx.store as unknown as Espias;
    expect(store.listDrawings).toHaveBeenCalledWith('EURUSD');
    expect(store.deleteDrawing).toHaveBeenCalledWith('d1');
  });

  test('B4: el tipo y la precisión del gráfico salen de la ficha, no fijos', async () => {
    const ctx = ctxFalso();
    // EURUSD inferido: forex con tickSize 0.0001 -> 4 decimales de precio.
    await crearChart(() => ctx).cargar(dataset('EURUSD'));
    let opciones = (h.widgets[0] as {
      opciones: { symbols: Array<{ type?: string; pricePrecision?: number }> };
    }).opciones;
    expect(opciones.symbols[0].type).toBe('forex');
    expect(opciones.symbols[0].pricePrecision).toBe(4);

    // BTCUSDT inferido: crypto con tickSize 0.01 -> 2 decimales.
    h.barras = [vela(1_000, 100), vela(2_000, 101), vela(3_000, 102)];
    await crearChart(() => ctx).cargar(dataset('BTCUSDT'));
    opciones = (h.widgets[1] as {
      opciones: { symbols: Array<{ type?: string; pricePrecision?: number }> };
    }).opciones;
    expect(opciones.symbols[0].type).toBe('crypto');
    expect(opciones.symbols[0].pricePrecision).toBe(2);
  });

  test('Paso 1: la etiqueta nativa usa precisión de ficha, botones y P&L localizado', async () => {
    const ctx = ctxFalso();
    await crearChart(() => ctx).cargar(dataset('EURUSD'));

    const chartFalso = (h.widgets[0] as {
      chart: { setTradingConfig: ReturnType<typeof vi.fn>; setCurrentPrice: ReturnType<typeof vi.fn> };
    }).chart;
    expect(chartFalso.setTradingConfig).toHaveBeenCalledTimes(1);
    // Sin precio actual en el manager estático la etiqueta sale sin P&L.
    expect(chartFalso.setCurrentPrice).toHaveBeenCalledTimes(1);

    const cfg = chartFalso.setTradingConfig.mock.calls[0][0] as {
      pricePrecision: number;
      fillMarks: boolean;
      lineButtons: Record<string, boolean>;
      positionLabel: (ctx: Record<string, unknown>) => string;
    };
    expect(cfg.pricePrecision).toBe(4); // EURUSD: tickSize 0.0001.
    expect(cfg.fillMarks).toBe(true);
    expect(cfg.lineButtons).toEqual({
      cancel: true,
      close: true,
      reverse: true,
      removeStops: true,
      trailStop: true,
      addStops: true,
    });

    const etiqueta = cfg.positionLabel;
    expect(
      etiqueta({
        side: 'buy',
        quantity: 0.01,
        closedQuantity: 0,
        openQuantity: 0.01,
        entryPrice: 1.1,
        currentPrice: 1.102,
        pnl: 2,
        pnlPct: -1.234,
        precision: 4,
      }),
    ).toMatch(/^Comprar 0\.01 \| \+2[.,]00 \(-1[.,]2%\)$/);

    expect(
      etiqueta({
        side: 'sell',
        quantity: 1,
        closedQuantity: 0,
        openQuantity: 1,
        entryPrice: 100,
        currentPrice: 99,
        pnl: -10,
        pnlPct: 3.456,
        precision: 2,
      }),
    ).toMatch(/^Vender 1 \| -10[.,]00 \(\+3[.,]5%\)$/);
  });

  test('una ficha sin divisa cae a USD y una temporalidad rara a 1m', async () => {
    const ctx = ctxFalso();
    vi.mocked(db.loadInstrument).mockResolvedValue({
      symbol: 'EURUSD',
      currency: '',
      timezone: 'UTC',
      assetClass: 'forex',
    } as InstrumentSpec);

    await crearChart(() => ctx).cargar(dataset('EURUSD', { timeframe: '5x' }));

    const opciones = (h.widgets[0] as { opciones: { timeframe: string; symbols: Array<{ currency: string }> } })
      .opciones;
    expect(opciones.timeframe).toBe('1m');
    expect(opciones.symbols[0].currency).toBe('USD');
  });

  test('el cargador de historia consulta la temporalidad visible y la primera vela', async () => {
    const ctx = ctxFalso();
    h.fuente = { id: 'fundida' };
    await crearChart(() => ctx).cargar(dataset());

    const feed = h.feeds[0] as { createHistoryLoader: ReturnType<typeof vi.fn> };
    const opciones = feed.createHistoryLoader.mock.calls[0][1] as {
      timeframe(): string;
      since(): number | undefined;
    };
    expect(opciones.timeframe()).toBe('1m');
    expect(opciones.since()).toBe(1_000);
  });

  test('sin widget en el frame de pintado no intenta fijar el rango visible', async () => {
    const ctx = ctxFalso();
    const pendientes: Array<() => void> = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      pendientes.push(cb);
      return 1;
    });
    const chart = crearChart(() => ctx);

    await chart.cargar(dataset());
    chart.limpiar();
    expect(() => pendientes.forEach((cb) => cb())).not.toThrow();
  });

  test('con el panel cerrado las posiciones no repintan el diario', async () => {
    const ctx = ctxFalso();
    (ctx.dom.sheet as unknown as NodoFalso).open = false;
    await crearChart(() => ctx).cargar(dataset());

    const paper = h.papers[0] as { disparar(tipo: string, dato: unknown): void };
    paper.disparar('positions', []);

    expect(ctx.journal.sincronizarPosiciones).toHaveBeenCalled();
    expect(ctx.journal.render).not.toHaveBeenCalled();
  });

  test('un rango visible inválido no mueve el punto de arranque', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const widget = h.widgets[0] as {
      disparar(tipo: string, dato: unknown): void;
      replayFrom: ReturnType<typeof vi.fn>;
    };

    widget.disparar('visibleRangeChange', { from: 'ayer' });
    chart.replayDesdeVisible();

    expect(widget.replayFrom).toHaveBeenCalledWith(0, false);
  });

  test('un paso de replay fuera de rango no toca el precio ni las excursiones', async () => {
    const ctx = ctxFalso();
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());

    (h.widgets[0] as { disparar(tipo: string, dato: unknown): void }).disparar('replayStep', {
      barIndex: 99,
    });

    expect(chart.precioMarca()).toBe(1.14);
    expect(ctx.journal.actualizarExcursiones).not.toHaveBeenCalled();
  });

  test('un cambio de símbolo vuelve a conectar la captura con el nuevo chart', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset('EURUSD'));
    await vi.waitFor(() => expect(h.captura.llamadas).toHaveLength(1));

    h.barras = [vela(1_000, 2), vela(2_000, 3), vela(3_000, 4)];
    await chart.cargar(dataset('BTCUSDT'));

    await vi.waitFor(() => expect(h.captura.llamadas).toHaveLength(2));
    expect((h.captura.llamadas[1] as { symbol: string }).symbol).toBe('BTCUSDT');
    expect(ctx.journal.usarFicha).toHaveBeenCalledTimes(2);
  });

  test('colocarOrden sin paper devuelve no_dataset sin tocar la red', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);

    await expect(chart.colocarOrden({ side: 'buy', quantity: 1 })).resolves.toEqual({
      ok: false,
      motivo: 'no_dataset',
    });
  });

  test('colocarOrden valida cantidad y precio antes de llamar al adaptador', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const paper = h.papers[0] as { placeOrder: ReturnType<typeof vi.fn> };

    await expect(chart.colocarOrden({ side: 'buy', quantity: 0 })).resolves.toEqual({
      ok: false,
      motivo: 'invalid_quantity',
    });
    await expect(chart.colocarOrden({ side: 'buy', quantity: -1 })).resolves.toEqual({
      ok: false,
      motivo: 'invalid_quantity',
    });
    await expect(chart.colocarOrden({ side: 'buy', quantity: Number.NaN })).resolves.toEqual({
      ok: false,
      motivo: 'invalid_quantity',
    });
    expect(paper.placeOrder).not.toHaveBeenCalled();

    chart.limpiar();
    await expect(chart.colocarOrden({ side: 'buy', quantity: 1 })).resolves.toEqual({
      ok: false,
      motivo: 'no_dataset',
    });
  });

  test('colocarOrden ok incluye stopLoss/takeProfit solo cuando son números', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const paper = h.papers[0] as { placeOrder: ReturnType<typeof vi.fn> };

    await expect(
      chart.colocarOrden({ side: 'buy', quantity: 2, stopLoss: 1.05, takeProfit: 1.2 }),
    ).resolves.toEqual({ ok: true });
    expect(paper.placeOrder).toHaveBeenCalledWith({
      side: 'buy',
      type: 'market',
      price: 1.14,
      quantity: 2,
      stopLoss: 1.05,
      takeProfit: 1.2,
    });

    await expect(chart.colocarOrden({ side: 'sell', quantity: 1 })).resolves.toEqual({ ok: true });
    expect(paper.placeOrder).toHaveBeenLastCalledWith({
      side: 'sell',
      type: 'market',
      price: 1.14,
      quantity: 1,
    });
  });

  // Paso 2 (RED): el ticket del dock ya no es solo a mercado. Cada tipo debe
  // llegar al papel con el payload que el motor 3.x entiende: limit usa
  // `price`, stop usa `price=stopPrice`, stop-limit usa ambos, y el trailing
  // convive con SL/TP como distancia en precio.
  test('Paso 2: colocarOrden pasa tipo, precio, stopPrice y trailing al papel', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const paper = h.papers[0] as { placeOrder: ReturnType<typeof vi.fn> };
    // markPrice tras cargar EURUSD = 1.14 (último cierre de la serie falsa).

    await expect(
      chart.colocarOrden({ side: 'buy', quantity: 1, type: 'limit', price: 1.13 }),
    ).resolves.toEqual({ ok: true });
    expect(paper.placeOrder).toHaveBeenLastCalledWith({
      side: 'buy',
      type: 'limit',
      price: 1.13,
      quantity: 1,
    });

    await expect(
      chart.colocarOrden({ side: 'buy', quantity: 1, type: 'stop', price: 1.15 }),
    ).resolves.toEqual({ ok: true });
    expect(paper.placeOrder).toHaveBeenLastCalledWith({
      side: 'buy',
      type: 'stop',
      price: 1.15,
      stopPrice: 1.15,
      quantity: 1,
    });

    await expect(
      chart.colocarOrden({
        side: 'sell',
        quantity: 2,
        type: 'stopLimit',
        price: 1.12,
        stopPrice: 1.13,
        stopLoss: 1.14,
        takeProfit: 1.1,
        trailingStop: 0.005,
      }),
    ).resolves.toEqual({ ok: true });
    expect(paper.placeOrder).toHaveBeenLastCalledWith({
      side: 'sell',
      type: 'stopLimit',
      price: 1.12,
      stopPrice: 1.13,
      quantity: 2,
      stopLoss: 1.14,
      takeProfit: 1.1,
      trailingStop: 0.005,
    });
  });

  test('Paso 2: colocarOrden valida el precio por tipo antes de llamar al papel', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const paper = h.papers[0] as { placeOrder: ReturnType<typeof vi.fn> };

    // limit/stop/stopLimit sin precio o con precio no positivo: no_price.
    await expect(
      chart.colocarOrden({ side: 'buy', quantity: 1, type: 'limit' }),
    ).resolves.toEqual({ ok: false, motivo: 'no_price' });
    await expect(
      chart.colocarOrden({ side: 'buy', quantity: 1, type: 'stop', price: 0 }),
    ).resolves.toEqual({ ok: false, motivo: 'no_price' });
    await expect(
      chart.colocarOrden({ side: 'buy', quantity: 1, type: 'stopLimit', price: 1.15 }),
    ).resolves.toEqual({ ok: false, motivo: 'no_price' });
    // Trailing no positivo se ignora, no rompe la orden (solo viaja si > 0).
    await expect(
      chart.colocarOrden({ side: 'buy', quantity: 1, trailingStop: 0 }),
    ).resolves.toEqual({ ok: true });
    expect(paper.placeOrder).toHaveBeenCalledTimes(1);
    expect(paper.placeOrder).toHaveBeenLastCalledWith({
      side: 'buy',
      type: 'market',
      price: 1.14,
      quantity: 1,
    });
  });

  // Paso 5: la intención del ticket (setup/invalidación/nota) se anota en el
  // diario ANTES de llamar al papel, para que el fill de apertura la encuentre.
  test('Paso 5: colocarOrden anota la intencion en el diario antes del papel', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const paper = h.papers[0] as { placeOrder: ReturnType<typeof vi.fn> };
    (ctx.journal as unknown as { anotarIntencion: ReturnType<typeof vi.fn> }).anotarIntencion.mockClear();

    await expect(
      chart.colocarOrden({
        side: 'buy',
        quantity: 1,
        intencion: { setup: 'Ruptura', invalidacion: 'Bajo el mínimo', nota: 'Plan fijo' },
      }),
    ).resolves.toEqual({ ok: true });

    const j = ctx.journal as unknown as { anotarIntencion: ReturnType<typeof vi.fn> };
    expect(j.anotarIntencion).toHaveBeenCalledTimes(1);
    expect(j.anotarIntencion).toHaveBeenCalledWith({ setup: 'Ruptura', invalidacion: 'Bajo el mínimo', nota: 'Plan fijo' });
    // El papel recibe la orden sin intención: es asunto del diario, no del motor.
    expect(paper.placeOrder).toHaveBeenLastCalledWith({
      side: 'buy',
      type: 'market',
      price: 1.14,
      quantity: 1,
    });
  });

  test('Paso 5: sin intencion no se anota nada en el diario', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    (ctx.journal as unknown as { anotarIntencion: ReturnType<typeof vi.fn> }).anotarIntencion.mockClear();

    await expect(chart.colocarOrden({ side: 'buy', quantity: 1 })).resolves.toEqual({ ok: true });

    const j = ctx.journal as unknown as { anotarIntencion: ReturnType<typeof vi.fn> };
    expect(j.anotarIntencion).not.toHaveBeenCalled();
  });

  test('colocarOrden traduce el error del adaptador (Error y valor no-Error)', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const paper = h.papers[0] as { placeOrder: ReturnType<typeof vi.fn> };

    paper.placeOrder.mockRejectedValueOnce(new Error('orden rechazada'));
    await expect(chart.colocarOrden({ side: 'buy', quantity: 1 })).resolves.toEqual({
      ok: false,
      motivo: 'orden rechazada',
    });

    paper.placeOrder.mockRejectedValueOnce('fallo crudo');
    await expect(chart.colocarOrden({ side: 'buy', quantity: 1 })).resolves.toEqual({
      ok: false,
      motivo: 'fallo crudo',
    });
  });

  // Paso 3: al cargar, el papel nace con cuenta (balance = capital del diario,
  // apalancamiento 100 de bróker forex y multiplicador de la ficha), `cuenta()`
  // lee su resumen y cada evento `account` del papel se traduce al bus.
  test('Paso 3: el papel se crea con cuenta y cuenta() la lee', async () => {
    const ctx = ctxFalso();
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset('EURUSD'));

    const opciones = (h.papers[0] as { opciones: Record<string, unknown> }).opciones;
    expect(opciones).toMatchObject({ balance: 1_000, leverage: 100 });
    expect(opciones.multiplier).toBeTypeOf('number');

    const resumen = {
      balance: 1_000,
      equity: 1_010,
      unrealisedPnl: 10,
      realisedPnl: 0,
      marginUsed: 11,
      freeMargin: 999,
      commission: 0,
    };
    h.cuentaPaper = resumen;
    expect(chart.cuenta()).toEqual(resumen);
  });

  test('Paso 3: el evento account del papel emite cuenta:changed en el bus', async () => {
    const ctx = ctxFalso();
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset('EURUSD'));
    const recibidos: unknown[] = [];
    ctx.bus.on('cuenta:changed', (dato) => recibidos.push(dato));

    const resumen = {
      balance: 990,
      equity: 985,
      unrealisedPnl: -5,
      realisedPnl: -10,
      marginUsed: 11,
      freeMargin: 974,
      commission: 0,
    };
    const paper = h.papers[0] as { disparar(tipo: string, dato: unknown): void };
    paper.disparar('account', resumen);

    expect(recibidos).toEqual([{ cuenta: resumen }]);
  });

  // Fase 0 Esencial: sin papel, con replay solo pasa market manual sin
  // SL/TP automáticos ni trailing; limit y protecciones se rechazan.
  test('Fase 0 Esencial: solo market manual sin SL/TP ni trailing', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos({ papel: false, exportar: false }));
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const paper = h.papers[0] as { placeOrder: ReturnType<typeof vi.fn> };

    await expect(chart.colocarOrden({ side: 'buy', quantity: 1 })).resolves.toEqual({ ok: true });
    expect(paper.placeOrder).toHaveBeenCalledTimes(1);
    expect(paper.placeOrder).toHaveBeenLastCalledWith({
      side: 'buy',
      type: 'market',
      price: 1.14,
      quantity: 1,
    });

    const bloqueada = await chart.colocarOrden({ side: 'buy', quantity: 1, type: 'limit', price: 1.13 });
    expect(bloqueada.ok).toBe(false);
    if (!bloqueada.ok) expect(bloqueada.motivo).toContain('a mercado');

    const conSl = await chart.colocarOrden({ side: 'buy', quantity: 1, stopLoss: 1.1 });
    expect(conSl.ok).toBe(false);
    if (!conSl.ok) expect(conSl.motivo).toContain('a mercado');

    const conTrailing = await chart.colocarOrden({ side: 'buy', quantity: 1, trailingStop: 0.005 });
    expect(conTrailing.ok).toBe(false);
    if (!conTrailing.ok) expect(conTrailing.motivo).toContain('a mercado');

    expect(paper.placeOrder).toHaveBeenCalledTimes(1);
  });

  test('Fase 0 Esencial: sin replay el aviso sigue siendo el de papel', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos({ papel: false, exportar: false, replay: false }));
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    const paper = h.papers[0] as { placeOrder: ReturnType<typeof vi.fn> };

    const resultado = await chart.colocarOrden({ side: 'buy', quantity: 1 });
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.motivo).toContain('cuenta papel completa');
    expect(paper.placeOrder).not.toHaveBeenCalled();
  });

  test('Fase 0 Esencial: cargar rechaza rangos de más de 31 días sin crear widget', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos({ papel: false, exportar: false }));
    h.barras = [vela(0, 1.1), vela(32 * 86_400_000, 1.12)];
    const chart = crearChart(() => ctx);

    await expect(chart.cargar(dataset())).resolves.toBe(false);
    expect(h.widgets).toHaveLength(0);
    expect(ctx.shell.toast).toHaveBeenCalledWith(expect.stringContaining('31 días'));
    expect(ctx.estado.get().dataset).toBeNull();
  });

  test('Fase 0 Esencial: un rango de exactamente 31 días sí carga', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos({ papel: false, exportar: false }));
    h.barras = [vela(0, 1.1), vela(31 * 86_400_000, 1.12)];
    const chart = crearChart(() => ctx);

    await expect(chart.cargar(dataset())).resolves.toBe(true);
    expect(h.widgets).toHaveLength(1);
  });

  test('colocarOrden con precio de marca cero devuelve no_price', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    const chart = crearChart(() => ctx);
    await chart.cargar(dataset());
    // Sin velas vivas el precio de marca puede quedar en 0 tras un paso
    // de replay fuera de rango no lo toca; forzamos el caso limpiando y
    // volviendo a cargar con la serie vacía de precio 0 no es posible:
    // el único camino real es que markPrice sea 0 con paper presente,
    // que ocurre justo antes del primer replayStep con cierre 0.
    h.barras = [vela(1_000, 0)];
    await chart.cargar(dataset('BTCUSDT'));
    const paper = h.papers[1] as { placeOrder: ReturnType<typeof vi.fn> };

    await expect(chart.colocarOrden({ side: 'buy', quantity: 1 })).resolves.toEqual({
      ok: false,
      motivo: 'no_price',
    });
    expect(paper.placeOrder).not.toHaveBeenCalled();
  });
});

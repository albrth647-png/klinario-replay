import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { FillEvent } from '@tradecanvas/chart';

import type { DatasetRecord, TradeRecord } from '../src/data/db';
import { inferInstrument, normalizeSpec, type InstrumentSpec } from '../src/data/instruments';
import { crearDiario } from '../src/features/journal/orchestrator';
import { ctxFalso, instalarGlobales, nodoFalso, type NodoFalso } from './ayuda/fakes';

type Espias = Record<string, ReturnType<typeof vi.fn>>;

function dataset(symbol = 'EURUSD'): DatasetRecord {
  return {
    symbol,
    timeframe: '1m',
    count: 10,
    from: 0,
    to: 1,
    savedAt: 1,
    columns: [],
  } as unknown as DatasetRecord;
}

function trade(extra: Partial<TradeRecord> = {}): TradeRecord {
  return {
    symbol: 'EURUSD',
    side: 'buy',
    entry: 1.1,
    exit: 1.12,
    quantity: 1,
    pnl: 0.02,
    openedAt: 1,
    closedAt: 2,
    reason: 'close',
    ...extra,
  } as TradeRecord;
}

function fill(extra: Partial<FillEvent> = {}): FillEvent {
  return {
    positionId: 'p1',
    orderId: 'o1',
    side: 'buy',
    price: 1.1,
    quantity: 1,
    time: 1_000,
    reason: 'open',
    ...extra,
  } as FillEvent;
}

function fichaConCostes(): InstrumentSpec {
  return normalizeSpec({
    ...inferInstrument('EURUSD'),
    currency: 'GBP',
    spread: 0.0002,
    commission: 1,
  });
}

describe('diario', () => {
  let entorno: ReturnType<typeof instalarGlobales>;

  beforeEach(() => {
    entorno = instalarGlobales();
  });

  afterEach(() => {
    entorno.quitar();
    vi.restoreAllMocks();
  });

  test('render pinta el diario y el coach con una sola lectura de operaciones', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.listTrades.mockResolvedValue([trade()]);
    const diario = crearDiario(() => ctx);

    await diario.render();

    expect(store.listTrades).toHaveBeenCalledTimes(1);
    expect((ctx.dom.tradeList as unknown as NodoFalso).innerHTML).toContain('Compra');
  });

  test('renderLimitado no pinta con el panel cerrado', () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    diario.renderLimitado();

    expect(store.listTrades).not.toHaveBeenCalled();
  });

  test('renderLimitado limita la frecuencia a 400 ms con el panel abierto', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    (ctx.dom.sheet as unknown as NodoFalso).open = true;
    const ahora = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const diario = crearDiario(() => ctx);

    diario.renderLimitado();
    await vi.waitFor(() => expect(store.listTrades).toHaveBeenCalledTimes(1));

    diario.renderLimitado();
    expect(store.listTrades).toHaveBeenCalledTimes(1);

    // R7-2: tras el throttle, el repintado de replay reusa el lote en memoria
    // en vez de releer todo el diario de IndexedDB en cada paso.
    ahora.mockReturnValue(1_500);
    diario.renderLimitado();
    await vi.waitFor(() => expect(store.listTrades).toHaveBeenCalledTimes(1));
  });

  test('R7-2: render() relee siempre; una alta invalida la cache del replay', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    (ctx.dom.sheet as unknown as NodoFalso).open = true;
    const diario = crearDiario(() => ctx);
    store.listTrades.mockResolvedValue([trade()]);

    await diario.render();
    expect(store.listTrades).toHaveBeenCalledTimes(1);
    await diario.render();
    expect(store.listTrades).toHaveBeenCalledTimes(2);

    // Objetivo del hallazgo: repintar por replay no relee el lote.
    diario.renderLimitado();
    await new Promise((r) => setTimeout(r, 10));
    expect(store.listTrades).toHaveBeenCalledTimes(2);
  });

  test('refreshBadge muestra el total y oculta la insignia a cero', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    store.listTrades.mockResolvedValue([trade(), trade()]);
    await diario.refreshBadge();
    expect((ctx.dom.opsBadge as unknown as NodoFalso).textContent).toBe('2');
    expect((ctx.dom.opsBadge as unknown as NodoFalso).hidden).toBe(false);

    store.listTrades.mockResolvedValue([]);
    await diario.refreshBadge();
    expect((ctx.dom.opsBadge as unknown as NodoFalso).hidden).toBe(true);
  });

  test('una apertura solo se recuerda: no escribe operación', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    await diario.registrarFill(fill());

    expect(store.addTrade).not.toHaveBeenCalled();
  });

  test('el cierre anota la operación, el R y emite journal:changed', async () => {
    const ctx = ctxFalso();
    ctx.estado.set({ dataset: dataset() });
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    const hechos: number[] = [];
    ctx.bus.on('journal:changed', (dato) => hechos.push(dato.total));

    await diario.registrarFill(fill());
    diario.sincronizarPosiciones([{ id: 'p1', stopLoss: 1.09, takeProfit: 1.13 } as never]);
    store.listTrades.mockResolvedValue([trade()]);
    await diario.registrarFill(fill({ side: 'sell', price: 1.12, time: 2_000, reason: 'close' }));

    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada).toMatchObject({
      symbol: 'EURUSD',
      side: 'buy',
      entry: 1.1,
      exit: 1.12,
      stopLoss: 1.09,
      takeProfit: 1.13,
    });
    expect(guardada.pnl).toBeCloseTo(0.02, 10);
    expect(guardada.r).toBeCloseTo(2, 5);
    expect(hechos).toEqual([1]);
  });

  // Paso 5: la intención anotada al enviar la orden (setup, invalidación,
  // nota) se guarda en la posición abierta y sale en el TradeRecord al
  // cerrar. Sin intención, la operación se guarda igual, sin esos campos.
  test('Paso 5: la intención de la apertura persiste en el cierre', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    ctx.estado.set({ dataset: dataset() });

    diario.anotarIntencion({ setup: 'Ruptura con retest', invalidacion: 'Cierre bajo el mínimo', nota: 'Sin FOMO' });
    await diario.registrarFill(fill());
    await diario.registrarFill(fill({ side: 'sell', price: 1.12, time: 2_000, reason: 'close' }));

    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada.setup).toBe('Ruptura con retest');
    expect(guardada.invalidacion).toBe('Cierre bajo el mínimo');
    expect(guardada.nota).toBe('Sin FOMO');
  });

  test('Paso 5: sin intención la operación se guarda igual, sin campos de intención', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    await diario.registrarFill(fill());
    await diario.registrarFill(fill({ side: 'sell', price: 1.12, time: 2_000, reason: 'close' }));

    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada.setup).toBeUndefined();
    expect(guardada.invalidacion).toBeUndefined();
    expect(guardada.nota).toBeUndefined();
  });

  test('Paso 5: una intención vacía o solo espacios no se anota', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    diario.anotarIntencion({});
    diario.anotarIntencion({ setup: '   ', invalidacion: ' ', nota: '' });
    await diario.registrarFill(fill());
    await diario.registrarFill(fill({ side: 'sell', price: 1.12, time: 2_000, reason: 'close' }));

    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada.setup).toBeUndefined();
    expect(guardada.invalidacion).toBeUndefined();
    expect(guardada.nota).toBeUndefined();
  });

  test('Paso 5: una intención parcial guarda solo el campo con texto', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    diario.anotarIntencion({ setup: 'Solo ruptura' });
    await diario.registrarFill(fill());
    await diario.registrarFill(fill({ side: 'sell', price: 1.12, time: 2_000, reason: 'close' }));

    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada.setup).toBe('Solo ruptura');
    expect(guardada.invalidacion).toBeUndefined();
    expect(guardada.nota).toBeUndefined();
  });

  test('Paso 5: la cola de intenciones descarta la más vieja al pasar de 50', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    for (let i = 0; i <= 50; i++) diario.anotarIntencion({ setup: `s${i}` });
    await diario.registrarFill(fill());
    await diario.registrarFill(fill({ side: 'sell', price: 1.12, time: 2_000, reason: 'close' }));

    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada.setup).toBe('s1');
  });

  test('un cierre solo con orderId, sin motivo y cantidad cero usa el respaldo 1', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    await diario.registrarFill(fill({ positionId: undefined, orderId: 'o9', price: 1.1, quantity: 0 }));
    await diario.registrarFill(fill({ positionId: undefined, orderId: 'o9', side: 'sell', price: 1.12, time: 2_000, quantity: 0, reason: undefined }));

    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada.side).toBe('buy');
    expect(guardada.quantity).toBe(1);
    expect(guardada.reason).toBe('close');
  });

  test('si la apertura llega con cantidad cero, manda la del cierre', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    await diario.registrarFill(fill({ quantity: 0 }));
    await diario.registrarFill(fill({ side: 'sell', quantity: 2, price: 1.12, time: 2_000, reason: 'close' }));

    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada.quantity).toBe(2);
  });

  test('ignora un segundo fill de cierre del mismo id', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    await diario.registrarFill(fill({ reason: 'close', side: 'sell' }));
    await diario.registrarFill(fill({ reason: 'close', side: 'sell' }));

    expect(store.addTrade).toHaveBeenCalledTimes(1);
  });

  // Fase 0 Esencial: el diario guarda hasta 10 operaciones creadas; al
  // llegar al tope no se anota la siguiente (las existentes se siguen viendo).
  function permisosEsencial() {
    return {
      replay: true,
      descargar: false,
      descargarUno: true,
      exportar: false,
      importar: true,
      papel: false,
      script: false,
      mt5: false,
      coachVisible: false,
      lectura: false,
    };
  }

  test('Fase 0 Esencial: con 10 operaciones no anota la siguiente', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisosEsencial());
    const store = ctx.store as unknown as Espias;
    store.listTrades.mockResolvedValue(Array.from({ length: 10 }, () => trade()));
    const diario = crearDiario(() => ctx);

    await diario.registrarFill(fill());
    await diario.registrarFill(fill({ side: 'sell', price: 1.12, time: 2_000, reason: 'close' }));

    expect(store.addTrade).not.toHaveBeenCalled();
    expect(ctx.shell.toast).toHaveBeenCalledWith(expect.stringContaining('10 operaciones'));
  });

  test('Fase 0 Esencial: con 9 operaciones todavía anota la décima', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisosEsencial());
    const store = ctx.store as unknown as Espias;
    store.listTrades.mockResolvedValue(Array.from({ length: 9 }, () => trade()));
    const diario = crearDiario(() => ctx);

    await diario.registrarFill(fill());
    await diario.registrarFill(fill({ side: 'sell', price: 1.12, time: 2_000, reason: 'close' }));

    expect(store.addTrade).toHaveBeenCalledTimes(1);
  });

  test('usa el pnl del motor cuando llega, y el contrario si no hay apertura previa', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    await diario.registrarFill(fill({ reason: 'stopLoss', side: 'buy', pnl: -3.5 }));

    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada.side).toBe('sell');
    expect(guardada.pnl).toBe(-3.5);
  });

  test('con ficha de costes guarda neto, costes y el cambio aplicado', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    diario.usarFicha(fichaConCostes());
    diario.montar();

    // Cuenta en EUR y libra a 1,25: el R y lo pintado se convierten una vez.
    (ctx.dom.tradeList as unknown as NodoFalso).dispatch('change', {
      target: Object.assign(nodoFalso('cuenta'), { dataset: { portfolio: 'account' }, value: 'EUR' }),
    });
    (ctx.dom.tradeList as unknown as NodoFalso).dispatch('change', {
      target: Object.assign(nodoFalso('fx'), { dataset: { fx: 'GBP' }, value: '1,25' }),
    });

    await diario.registrarFill(fill({ quantity: 2, price: 1.1 }));
    await diario.registrarFill(fill({ side: 'sell', quantity: 2, price: 1.2, reason: 'close' }));

    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada.currency).toBe('GBP');
    expect(guardada.fxRate).toBe(1.25);
    expect(guardada.fees).toBeGreaterThan(0);
    expect(guardada.grossPnl).toBeTypeOf('number');
    expect(guardada.exit).toBeLessThan(1.2);
  });

  test('MFE/MAE se miden por lado de la posición abierta', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    diario.usarFicha({ ...fichaConCostes(), spread: 0, commission: 0, multiplier: 2 });

    await diario.registrarFill(fill({ quantity: 2 }));
    diario.sincronizarPosiciones([{ id: 'p1' } as never]);
    diario.actualizarExcursiones({ high: 1.15, low: 1.08 });
    await diario.registrarFill(fill({ side: 'sell', quantity: 2, price: 1.12, reason: 'close' }));

    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada.mfe).toBeCloseTo((1.15 - 1.1) * 2 * 2, 6);
    expect(guardada.mae).toBeCloseTo((1.1 - 1.08) * 2 * 2, 6);
  });

  test('el coach se oculta sin derecho y arranca con la primera operación', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    await diario.renderCoach([]);
    expect((entorno.doc.getElementById('coachPanel') as unknown as NodoFalso).hidden).toBe(true);

    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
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
    });
    await diario.renderCoach([]);

    const panel = entorno.doc.getElementById('coachPanel') as unknown as NodoFalso;
    expect(panel.hidden).toBe(false);
    expect((entorno.doc.getElementById('coachEstado') as unknown as NodoFalso).textContent).toContain(
      'Sin operaciones cerradas',
    );

    await diario.renderCoach([trade()]);
    expect((entorno.doc.getElementById('coachEstado') as unknown as NodoFalso).textContent).toContain(
      '1 operación cerrada',
    );
    expect(store.listTrades).not.toHaveBeenCalled();
  });

  test('el coach resume con muestra suficiente y cae a su texto sin veredicto', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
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
    });
    store.listTrades.mockResolvedValue([
      trade({ pnl: 1 }),
      trade({ pnl: 1 }),
      trade({ pnl: 1 }),
      trade({ pnl: -1 }),
      trade({ pnl: 0 }),
    ]);

    await diario.renderCoach();

    expect((entorno.doc.getElementById('coachEstado') as unknown as NodoFalso).textContent).toContain(
      '5',
    );
    expect((entorno.doc.getElementById('coachInsight') as unknown as NodoFalso).textContent).toContain(
      'Ganaste',
    );
  });

  // T4-6: el orquestador lee la hora del coach desde el contexto inyectable
  // (AppCtx.ahora), no de Date.now directo: con la hora inyectada dentro del
  // bloqueo, el análisis no avanza (no se evalúa, no se resetea).
  test('T4-6: el reloj del coach se puede inyectar por contexto', async () => {
    const AHORA = 1_700_000_000_000;
    const guardado: Record<string, unknown> = {};
    const ctx = ctxFalso({ ahora: () => AHORA });
    const store = ctx.store as unknown as Espias;
    store.getMeta.mockImplementation(async (clave: string) => guardado[clave]);
    store.setMeta.mockImplementation(async (clave: string, valor: unknown) => {
      guardado[clave] = valor;
    });
    const diario = crearDiario(() => ctx);
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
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
    });
    // La rama con serie exige dataset + ≥3 barras; sin ella no hay estado.
    ctx.estado.set({
      dataset: dataset('EURUSD'),
      derecho: ctx.estado.get().derecho,
      vista: 'inicio',
      pendingCorporate: [],
    });
    (ctx.chart as unknown as Espias).barras.mockReturnValue([
      { time: 1, open: 1, high: 1, low: 1, close: 1 },
      { time: 2, open: 1, high: 1, low: 1, close: 1 },
      { time: 3, open: 1, high: 1, low: 1, close: 1 },
    ]);
    const { claveEstadoCoach, crearEstadoInicial } = await import('../src/coach/estado');
    const simbolo = 'EURUSD';
    const inicial = crearEstadoInicial(simbolo);
    const bloqueado = { ...inicial, bloqueadoHasta: AHORA + 60_000 };
    guardado[claveEstadoCoach(simbolo)] = bloqueado;
    await diario.renderCoach([]);
    // Bloqueado: no se evalúa — el estado persistido queda intacto.
    const trasBloqueo = guardado[claveEstadoCoach(simbolo)] as typeof bloqueado;
    expect(trasBloqueo.bloqueadoHasta).toBe(AHORA + 60_000);
    // Al desbloquear, la siguiente evaluación usa la hora inyectada: el
    // estado se persiste con actualizado = AHORA (no con el reloj real).
    // (hash previo distinto al actual: es lo que marca análisis nuevo.)
    guardado[claveEstadoCoach(simbolo)] = { ...inicial, ultimoHash: 'hash-previo-distinto' };
    await diario.renderCoach([trade({ closedAt: AHORA })]);
    const trasEvaluar = guardado[claveEstadoCoach(simbolo)] as typeof inicial;
    expect(trasEvaluar.actualizado).toBe(AHORA);
  });

  test('sin panel en el marcado el coach no intenta pintar', async () => {
    const ctx = ctxFalso();
    const getElementById = vi.spyOn(entorno.doc, 'getElementById').mockReturnValue(null);
    const diario = crearDiario(() => ctx);

    await expect(diario.renderCoach()).resolves.toBeUndefined();

    getElementById.mockRestore();
  });

  test('cambiar la sesión persiste la ficha y emite instrument:changed', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    const hechos: string[] = [];
    ctx.bus.on('instrument:changed', (dato) => hechos.push(dato.symbol));
    diario.usarFicha(inferInstrument('EURUSD'));
    diario.montar();

    const sesion = Object.assign(nodoFalso('sesion'), {
      dataset: { spec: 'session' },
      value: 'equity-us',
    });
    (ctx.dom.instrument as unknown as NodoFalso).dispatch('change', { target: sesion });
    await vi.waitFor(() => expect(hechos).toEqual(['EURUSD']));

    expect(store.saveInstrument).toHaveBeenCalled();
    expect(diario.ficha()?.session).toBe('equity');
  });

  test('una sesión desconocida no cambia la ficha', () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    const antes = inferInstrument('EURUSD');
    diario.usarFicha(antes);
    diario.montar();

    (ctx.dom.instrument as unknown as NodoFalso).dispatch('change', {
      target: Object.assign(nodoFalso('s'), { dataset: { spec: 'session' }, value: 'inventada' }),
    });

    expect(store.saveInstrument).not.toHaveBeenCalled();
    expect(diario.ficha()).toBe(antes);
  });

  test('valores de ficha inválidos se rechazan y repintan', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    diario.usarFicha(inferInstrument('EURUSD'));
    diario.montar();

    (ctx.dom.instrument as unknown as NodoFalso).dispatch('change', {
      target: Object.assign(nodoFalso('x'), { dataset: { spec: 'multiplier' }, value: '0' }),
    });
    await vi.waitFor(() => expect(store.listTrades).toHaveBeenCalled());

    (ctx.dom.instrument as unknown as NodoFalso).dispatch('change', {
      target: Object.assign(nodoFalso('y'), { dataset: { spec: 'tickSize' }, value: '-1' }),
    });

    expect(store.saveInstrument).not.toHaveBeenCalled();
  });

  test('cambiar un campo numérico de la ficha lo normaliza y guarda', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    diario.usarFicha(inferInstrument('EURUSD'));
    diario.montar();

    (ctx.dom.instrument as unknown as NodoFalso).dispatch('change', {
      target: Object.assign(nodoFalso('z'), { dataset: { spec: 'spread' }, value: '0,5' }),
    });
    await vi.waitFor(() => expect(store.saveInstrument).toHaveBeenCalled());

    expect(diario.ficha()?.spread).toBe(0.5);
  });

  test('un cambio sin clave de ficha se ignora', () => {
    const ctx = ctxFalso();
    const diario = crearDiario(() => ctx);
    diario.usarFicha(inferInstrument('EURUSD'));
    diario.montar();

    (ctx.dom.instrument as unknown as NodoFalso).dispatch('change', {
      target: Object.assign(nodoFalso('n'), { dataset: {} }),
    });

    expect((ctx.store as unknown as Espias).saveInstrument).not.toHaveBeenCalled();
  });

  test('un tipo de cambio vacío se olvida en vez de quedarse viejo', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    diario.montar();
    const fx = Object.assign(nodoFalso('fx'), {
      dataset: { fx: 'GBP' },
      value: '1.25',
    });

    (ctx.dom.tradeList as unknown as NodoFalso).dispatch('input', { target: fx });
    await vi.waitFor(() => expect(store.setMeta).toHaveBeenCalled());

    fx.value = '';
    (ctx.dom.tradeList as unknown as NodoFalso).dispatch('input', { target: fx });
    await vi.waitFor(() => expect(store.setMeta).toHaveBeenCalledTimes(2));

    expect(store.setMeta).toHaveBeenLastCalledWith('fxRates', {});
  });

  test('exportar respeta el permiso y descarga el diario', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    await diario.exportar();
    expect(ctx.shell.toast).toHaveBeenCalled();
    expect(entorno.creados).toHaveLength(0);

    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({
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
    });
    store.listTrades.mockResolvedValue([trade()]);
    await diario.exportar();

    expect(entorno.creados).toHaveLength(1);
    expect(entorno.creados[0].id).toBe('a');
  });

  test('borrar pide confirmación y deja el diario vacío', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    (entorno.win.confirm as ReturnType<typeof vi.fn>).mockReturnValue(false);
    await diario.borrar();
    expect(store.clearTrades).not.toHaveBeenCalled();

    (entorno.win.confirm as ReturnType<typeof vi.fn>).mockReturnValue(true);
    const hechos: number[] = [];
    ctx.bus.on('journal:changed', (dato) => hechos.push(dato.total));
    await diario.borrar();

    expect(store.clearTrades).toHaveBeenCalled();
    expect(hechos).toEqual([0]);
  });

  test('hidratar recupera capital, cuenta y cambios válidos', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    store.getMeta.mockImplementation(async (clave: string) =>
      clave === 'capital'
        ? 5_000
        : clave === 'accountCurrency'
          ? 'EUR'
          : clave === 'fxRates'
            ? { GBP: 1.25, USD: -1, JPY: 0 }
            : undefined,
    );
    store.listTrades.mockResolvedValue([trade({ currency: 'GBP' })]);

    await diario.hidratar();

    expect(diario.capital()).toBe(5_000);
    await diario.render();
    expect((ctx.dom.tradeList as unknown as NodoFalso).innerHTML).toContain('GBP→EUR');
    expect((ctx.dom.tradeList as unknown as NodoFalso).innerHTML).not.toContain('JPY→EUR');
  });

  test('hidratar ignora valores de almacenamiento inválidos', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    store.getMeta.mockResolvedValue(null);

    await diario.hidratar();

    expect(diario.capital()).toBe(1_000);
  });

  test('montar cablea la puerta de licencia, capital, cierre y abrir', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    diario.montar();

    ctx.bus.emit('entitlement:changed', { derecho: null });
    expect((ctx.dom.exportBtn as unknown as NodoFalso).disabled).toBe(true);

    const capital = Object.assign(nodoFalso('cap'), {
      dataset: { capital: '500' },
      closest: () => capital,
    });
    (ctx.dom.capitalChips as unknown as NodoFalso).dispatch('click', { target: capital });
    await vi.waitFor(() => expect(store.setMeta).toHaveBeenCalledWith('capital', 500));

    (ctx.dom.ops as unknown as NodoFalso).click();
    expect((ctx.dom.sheet as unknown as NodoFalso).open).toBe(true);

    (ctx.dom.sheetClose as unknown as NodoFalso).click();
    expect((ctx.dom.sheet as unknown as NodoFalso).open).toBe(false);

    (ctx.dom.btnOpenDiario as unknown as NodoFalso).click();
    expect((ctx.dom.sheet as unknown as NodoFalso).open).toBe(true);
  });
});

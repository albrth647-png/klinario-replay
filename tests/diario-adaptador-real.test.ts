/**
 * Auditoría del diario con el adaptador real del gráfico.
 *
 * Los tests de `orquestador-diario.test.ts` construyen `FillEvent` a mano y usan
 * `reason: 'open'`, que no existe en el contrato (`FillReason` es
 * `order | close | reverse | stopLoss | takeProfit`). Eso deja sin cubrir el
 * único camino que ocurre de verdad: lo que emite `PaperExecutionAdapter`.
 * Aquí se conecta el adaptador real y se comprueba qué acaba en `addTrade`.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { PaperExecutionAdapter, type OrderPlaceIntent } from '@tradecanvas/chart';

import type { DatasetRecord, TradeRecord } from '../src/data/db';
import { inferInstrument } from '../src/data/instruments';
import { crearDiario } from '../src/features/journal/orchestrator';
import { ctxFalso, instalarGlobales } from './ayuda/fakes';

type Espias = Record<string, ReturnType<typeof vi.fn>>;

/** Orden a mercado con el `price` que el contrato exige en `placeOrder`. */
function mercado(
  side: 'buy' | 'sell',
  price: number,
  extra: Partial<OrderPlaceIntent> = {},
): OrderPlaceIntent {
  return { side, type: 'market', price, quantity: 1, ...extra };
}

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

describe('auditoría: el diario con el adaptador real', () => {
  let entorno: ReturnType<typeof instalarGlobales>;

  beforeEach(() => {
    entorno = instalarGlobales();
  });

  afterEach(() => {
    entorno.quitar();
    vi.restoreAllMocks();
  });

  /** El aviso de fill llega en caliente; guardar espera lecturas del almacén. */
  function conectar(): {
    ctx: ReturnType<typeof ctxFalso>;
    store: Espias;
    diario: ReturnType<typeof crearDiario>;
    paper: PaperExecutionAdapter;
  } {
    const ctx = ctxFalso();
    ctx.estado.set({ dataset: dataset() });
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    const paper = new PaperExecutionAdapter({ markPrice: 1.1 });
    paper.on('fill', (evento) => {
      void diario.registrarFill(evento.data as never);
    });
    return { ctx, store, diario, paper };
  }

  test('una compra a mercado que se cierra a mano deja una operación', async () => {
    const { store, paper } = conectar();

    await paper.placeOrder(mercado('buy', 1.1));
    paper.setMarkPrice(1.12, 2_000);
    await paper.closePosition({ positionId: paper.getPositions()[0]!.id });

    expect(store.addTrade).toHaveBeenCalledTimes(1);
    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada).toMatchObject({ symbol: 'EURUSD', side: 'buy', entry: 1.1, exit: 1.12 });
    expect(guardada.pnl).toBeCloseTo(0.02, 10);
  });

  test('un stop-loss tocado por el precio deja una operación', async () => {
    const { store, paper } = conectar();

    await paper.placeOrder(mercado('buy', 1.1, { stopLoss: 1.09 }));
    paper.setMarkPrice(1.085, 3_000);
    // El adaptador comprueba SL/TP cuando cambia la marca.
    paper.setMarkPrice(1.084, 3_100);

    // El adaptador avisa del fill sin esperar al diario: guardar una
    // operación lleva lecturas del almacén (el tope de Esencial), así que
    // la comprobación espera a que la promesa del diario termine.
    await vi.waitFor(() => expect(store.addTrade).toHaveBeenCalledTimes(1));
    const guardada = store.addTrade.mock.calls[0][0] as TradeRecord;
    expect(guardada.reason).toBe('stopLoss');
    expect(guardada.pnl).toBeLessThan(0);
  });

  test('al cambiar de símbolo los ids de posición se reinician y no se pisan', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    // Primer símbolo: el adaptador numera pos1. `usarFicha` es lo que llama
    // `chart.cargar()` al cargar un dataset, justo antes de crear el adaptador.
    diario.usarFicha(inferInstrument('EURUSD'));
    ctx.estado.set({ dataset: dataset('EURUSD') });
    const primero = new PaperExecutionAdapter({ markPrice: 1.1 });
    primero.on('fill', (evento) => void diario.registrarFill(evento.data as never));
    await primero.placeOrder(mercado('buy', 1.1));
    primero.setMarkPrice(1.12, 2_000);
    await primero.closePosition({ positionId: primero.getPositions()[0]!.id });

    // Segundo símbolo: adaptador nuevo, vuelve a empezar por pos1.
    diario.usarFicha(inferInstrument('GBPUSD'));
    ctx.estado.set({ dataset: dataset('GBPUSD') });
    const segundo = new PaperExecutionAdapter({ markPrice: 1.3 });
    segundo.on('fill', (evento) => void diario.registrarFill(evento.data as never));
    await segundo.placeOrder(mercado('buy', 1.3));
    segundo.setMarkPrice(1.32, 4_000);
    await segundo.closePosition({ positionId: segundo.getPositions()[0]!.id });

    await vi.waitFor(() => expect(store.addTrade).toHaveBeenCalledTimes(2));
  });

  test('una apertura contraria en otro símbolo no se anota como cierre ajeno', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);

    // EURUSD deja una posición viva (pos1 comprada) sin cerrar.
    diario.usarFicha(inferInstrument('EURUSD'));
    ctx.estado.set({ dataset: dataset('EURUSD') });
    const primero = new PaperExecutionAdapter({ markPrice: 1.1 });
    primero.on('fill', (evento) => void diario.registrarFill(evento.data as never));
    await primero.placeOrder(mercado('buy', 1.1));

    // GBPUSD abre en venta con el mismo id pos1: no es el cierre de la anterior.
    diario.usarFicha(inferInstrument('GBPUSD'));
    ctx.estado.set({ dataset: dataset('GBPUSD') });
    const segundo = new PaperExecutionAdapter({ markPrice: 1.3 });
    segundo.on('fill', (evento) => void diario.registrarFill(evento.data as never));
    await segundo.placeOrder(mercado('sell', 1.3));

    expect(store.addTrade).not.toHaveBeenCalled();
  });

  test('si IndexedDB rechaza la escritura, el cierre puede reintentarse', async () => {
    const ctx = ctxFalso();
    ctx.estado.set({ dataset: dataset() });
    const store = ctx.store as unknown as Espias;
    const diario = crearDiario(() => ctx);
    const paper = new PaperExecutionAdapter({ markPrice: 1.1 });
    paper.on('fill', (evento) => void diario.registrarFill(evento.data as never));

    store.addTrade.mockRejectedValueOnce(new Error('QuotaExceeded'));
    await paper.placeOrder(mercado('buy', 1.1));
    paper.setMarkPrice(1.12, 2_000);
    await paper.closePosition({ positionId: paper.getPositions()[0]!.id });
    expect(store.addTrade).toHaveBeenCalledTimes(1);

    // Un segundo fill del mismo cierre está en el contrato: no debe darse por
    // anotado lo que nunca llegó a IndexedDB.
    await diario.registrarFill({
      orderId: 'o9',
      positionId: 'pos1',
      side: 'sell',
      price: 1.12,
      quantity: 1,
      time: 2_000,
      reason: 'close',
    } as never);

    expect(store.addTrade).toHaveBeenCalledTimes(2);
    expect(store.addTrade.mock.calls[1][0]).toMatchObject({ side: 'buy', exit: 1.12 });
  });

  test('un reverse deja la operación cerrada y abre la contraria', async () => {
    const { store, paper } = conectar();

    await paper.placeOrder(mercado('buy', 1.1));
    paper.setMarkPrice(1.11, 4_000);
    await paper.reversePosition({ positionId: paper.getPositions()[0]!.id });
    paper.setMarkPrice(1.09, 5_000);
    await paper.closePosition({ positionId: paper.getPositions()[0]!.id });

    expect(store.addTrade).toHaveBeenCalledTimes(2);
    const [primera, segunda] = store.addTrade.mock.calls.map((c) => c[0] as TradeRecord);
    expect(primera).toMatchObject({ side: 'buy', reason: 'reverse' });
    expect(segunda).toMatchObject({ side: 'sell', reason: 'close' });
    expect(segunda.pnl).toBeGreaterThan(0);
  });
});

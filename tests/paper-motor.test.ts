/**
 * Paso 0: sonda del motor paper real (`PaperExecutionAdapter` 2.17.1).
 *
 * Verifica contra el adaptador instalado lo que la propuesta estilo bróker
 * asume: mercado llena al mark, limit/stop/stopLimit quedan pendientes y solo
 * disparan con `setMarkPrice`, SL/TP cierran al tocarse, el trailing mueve el
 * stop sin retroceder, y modify/cancel/reverse cierran/abren. También deja
 * escritos los payloads de `fill`/`orders`/`positions` y el hueco conocido:
 * el cierre es siempre total; `closedQuantity` solo afecta a reverse/etiquetas.
 */

import { describe, expect, it, vi } from 'vitest';

import { PaperExecutionAdapter, type FillEvent, type TradingOrder, type TradingPosition } from '@tradecanvas/chart';

const T = (s: number): number => s * 1000;

function crear(mark = 1.1): PaperExecutionAdapter {
  const paper = new PaperExecutionAdapter({ markPrice: mark });
  paper.connect({});
  return paper;
}

describe('Paso 0 · sonda del PaperExecutionAdapter real', () => {
  it('mercado llena al mark y emite fill(order) + positions/orders', async () => {
    const paper = crear(1.1);
    const fills: FillEvent[] = [];
    const ordenes: TradingOrder[][] = [];
    const posiciones: TradingPosition[][] = [];
    paper.on<FillEvent>('fill', (e) => fills.push(e.data));
    paper.on<TradingOrder[]>('orders', (e) => ordenes.push(e.data));
    paper.on<TradingPosition[]>('positions', (e) => posiciones.push(e.data));

    const orden = await paper.placeOrder({ side: 'buy', type: 'market', price: 1.1, quantity: 2 });
    expect(fills).toHaveLength(1);
    expect(fills[0]).toMatchObject({ side: 'buy', price: 1.1, quantity: 2, reason: 'order', positionId: expect.any(String) });
    expect(orden.id).toBe(fills[0]!.orderId);
    expect(paper.getOrders()).toHaveLength(0);
    expect(paper.getPositions()).toHaveLength(1);
    expect(paper.getPositions()[0]).toMatchObject({ side: 'buy', entryPrice: 1.1, quantity: 2 });
    expect(posiciones.at(-1)).toHaveLength(1);
    expect(ordenes.at(-1)).toHaveLength(0);
  });

  it('limit comprador por debajo del mark queda pendiente y llena a su precio al tocarlo', async () => {
    const paper = crear(1.1);
    const orden = await paper.placeOrder({ side: 'buy', type: 'limit', price: 1.09, quantity: 1, stopLoss: 1.08, takeProfit: 1.12 });
    expect(paper.getOrders()).toHaveLength(1);
    expect(paper.getPositions()).toHaveLength(0);

    paper.setMarkPrice(1.095, T(1));
    expect(paper.getPositions()).toHaveLength(0);

    paper.setMarkPrice(1.088, T(2));
    const pos = paper.getPositions()[0]!;
    expect(pos.entryPrice).toBe(1.09);
    expect(pos.stopLoss).toBe(1.08);
    expect(pos.takeProfit).toBe(1.12);
    expect(paper.getOrders()).toHaveLength(0);
    expect(orden.id).toBeDefined();
  });

  it('stop comprador por encima del mark dispara al cruzar y llena al stopPrice', async () => {
    const paper = crear(1.1);
    await paper.placeOrder({ side: 'buy', type: 'stop', price: 1.12, stopPrice: 1.12, quantity: 3 });
    paper.setMarkPrice(1.115, T(1));
    expect(paper.getPositions()).toHaveLength(0);
    paper.setMarkPrice(1.121, T(2));
    expect(paper.getPositions()).toHaveLength(1);
    expect(paper.getPositions()[0]!.entryPrice).toBe(1.12);
  });

  it('stopLimit en 2.17.1 se comporta como stop: llena al stopPrice ignorando el límite', async () => {
    const paper = crear(1.1);
    await paper.placeOrder({ side: 'buy', type: 'stopLimit', price: 1.121, stopPrice: 1.12, quantity: 1 });
    paper.setMarkPrice(1.119, T(1));
    expect(paper.getPositions()).toHaveLength(0);
    paper.setMarkPrice(1.12, T(2));
    // Hallazgo Paso 0: `isTriggered` usa stopPrice y `fill` usa stopPrice??price,
    // así que el límite (price) no protege: llena a 1.12 aunque suba de golpe.
    expect(paper.getPositions()).toHaveLength(1);
    expect(paper.getPositions()[0]!.entryPrice).toBe(1.12);
    expect(paper.getOrders()).toHaveLength(0);
  });

  it('SL y TP cierran al tocarse con reason y pnl del motor', async () => {
    const paper = crear(1.1);
    const fills: FillEvent[] = [];
    paper.on<FillEvent>('fill', (e) => fills.push(e.data));
    await paper.placeOrder({ side: 'buy', type: 'market', price: 1.1, quantity: 2, stopLoss: 1.09, takeProfit: 1.12 });

    paper.setMarkPrice(1.13, T(1));
    expect(paper.getPositions()).toHaveLength(0);
    const cierreTp = fills.find((f) => f.reason === 'takeProfit')!;
    expect(cierreTp).toMatchObject({ side: 'sell', price: 1.12, quantity: 2 });
    expect(cierreTp.pnl).toBeCloseTo(0.04, 10);

    const paper2 = crear(1.1);
    const fills2: FillEvent[] = [];
    paper2.on<FillEvent>('fill', (e) => fills2.push(e.data));
    await paper2.placeOrder({ side: 'sell', type: 'market', price: 1.1, quantity: 1, stopLoss: 1.11 });
    paper2.setMarkPrice(1.112, T(1));
    expect(paper2.getPositions()).toHaveLength(0);
    expect(fills2.find((f) => f.reason === 'stopLoss')).toMatchObject({ side: 'buy', price: 1.11 });
  });

  it('trailing sube el stop con el precio, no retrocede y cierra al tocarlo', async () => {
    const paper = crear(1.1);
    await paper.placeOrder({ side: 'buy', type: 'market', price: 1.1, quantity: 1, trailingStop: 0.02 });
    paper.setMarkPrice(1.15, T(1));
    expect(paper.getPositions()[0]!.stopLoss).toBeCloseTo(1.13, 10);
    // Retrocede pero sigue por encima del stop trailado: el stop no baja.
    paper.setMarkPrice(1.135, T(2));
    expect(paper.getPositions()[0]!.stopLoss).toBeCloseTo(1.13, 10);
    // Toca el stop trailado: cierra a ese precio.
    paper.setMarkPrice(1.129, T(3));
    expect(paper.getPositions()).toHaveLength(0);
  });

  it('modifyOrder cambia el precio; cancelOrder retira la pendiente', async () => {
    const paper = crear(1.1);
    const orden = await paper.placeOrder({ side: 'buy', type: 'limit', price: 1.09, quantity: 1 });
    await paper.modifyOrder({ orderId: orden.id, newPrice: 1.095 });
    expect(paper.getOrders()[0]!.price).toBe(1.095);
    await paper.cancelOrder({ orderId: orden.id });
    expect(paper.getOrders()).toHaveLength(0);
    paper.setMarkPrice(1.08, T(1));
    expect(paper.getPositions()).toHaveLength(0);
  });

  it('reverse cierra al mark y abre la contraria con el mismo tamaño', async () => {
    const paper = crear(1.1);
    const fills: FillEvent[] = [];
    paper.on<FillEvent>('fill', (e) => fills.push(e.data));
    await paper.placeOrder({ side: 'buy', type: 'market', price: 1.1, quantity: 2 });
    paper.setMarkPrice(1.105, T(1));
    await paper.reversePosition({ positionId: paper.getPositions()[0]!.id });
    expect(paper.getPositions()).toHaveLength(1);
    expect(paper.getPositions()[0]).toMatchObject({ side: 'sell', entryPrice: 1.105, quantity: 2 });
    expect(fills.map((f) => f.reason)).toEqual(['order', 'reverse', 'order']);
  });

  it('modifyPosition mueve SL/TP y el trailing; null elimina el trailing', async () => {
    const paper = crear(1.1);
    await paper.placeOrder({ side: 'buy', type: 'market', price: 1.1, quantity: 1, stopLoss: 1.09 });
    const id = paper.getPositions()[0]!.id;
    await paper.modifyPosition({ positionId: id, stopLoss: 1.095, trailingStop: 0.03 });
    expect(paper.getPositions()[0]).toMatchObject({ stopLoss: 1.095, trailingStop: 0.03 });
    paper.setMarkPrice(1.14, T(1));
    expect(paper.getPositions()[0]!.stopLoss).toBeCloseTo(1.11, 10);
    await paper.modifyPosition({ positionId: id, trailingStop: null });
    expect(paper.getPositions()[0]!.trailingStop).toBeUndefined();
    expect(paper.getPositions()[0]!.stopLoss).toBeCloseTo(1.11, 10);
  });

  it('hueco conocido: closePosition cierra TODO; closedQuantity solo recorta el reverse', async () => {
    const paper = crear(1.1);
    await paper.placeOrder({ side: 'buy', type: 'market', price: 1.1, quantity: 4 });
    const pos = paper.getPositions()[0]!;
    // El motor no acepta partial close: close() usa quantity - closedQuantity y borra la posición.
    await paper.closePosition({ positionId: pos.id });
    expect(paper.getPositions()).toHaveLength(0);
    expect(pos.closedQuantity).toBeUndefined();
  });

  it('setMarkPrice sin tiempo usa Date.now(); con tiempo sella los fills', async () => {
    const paper = crear(1.1);
    const fills: FillEvent[] = [];
    paper.on<FillEvent>('fill', (e) => fills.push(e.data));
    paper.setMarkPrice(1.1, T(42));
    await paper.placeOrder({ side: 'buy', type: 'market', price: 1.1, quantity: 1 });
    expect(fills[0]!.time).toBe(T(42));
  });

  it('el evento orders refleja pendientes: la app hoy no lo escucha', async () => {
    const paper = crear(1.1);
    const eventos = vi.fn();
    paper.on<TradingOrder[]>('orders', eventos);
    await paper.placeOrder({ side: 'sell', type: 'limit', price: 1.12, quantity: 1 });
    expect(eventos).toHaveBeenCalled();
    expect(eventos.mock.calls.at(-1)![0].data).toHaveLength(1);
  });
});

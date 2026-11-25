import { describe, expect, test } from 'vitest';

import { applyCosts, type InstrumentSpec } from '../src/data/instruments';

/** Comparación con tolerancia: los precios son dobles y 1,1001 no es exacto. */
function cerca(actual: number, esperado: number): void {
  expect(Math.abs(actual - esperado), `esperado ${esperado}, obtenido ${actual}`).toBeLessThan(1e-9);
}

function ficha(over: Partial<InstrumentSpec> = {}): InstrumentSpec {
  return {
    symbol: 'EURUSD',
    assetClass: 'forex',
    tickSize: 0.0001,
    multiplier: 1,
    minQuantity: 0.01,
    spread: 0,
    commission: 0,
    commissionPerUnit: 0,
    slippageTicks: 0,
    currency: 'USD',
    session: 'forex',
    timezone: 'UTC',
    ...over,
  };
}

describe('applyCosts', () => {
  test('sin costes el resultado es exactamente (salida − entrada) × cantidad', () => {
    const c = applyCosts({ side: 'buy', entry: 1.1, exit: 1.105, quantity: 1000, spec: ficha() });
    expect(c.pnl).toBe((1.105 - 1.1) * 1000);
    expect(c.fees).toBe(0);
  });

  test('el spread se reparte entre los dos lados y siempre va en contra', () => {
    const c = applyCosts({ side: 'buy', entry: 1.1, exit: 1.105, quantity: 1000, spec: ficha({ spread: 0.0002 }) });
    cerca(c.entry, 1.1001);
    cerca(c.exit, 1.1049);
    cerca(c.pnl, (1.1049 - 1.1001) * 1000);
    cerca(c.spreadCost, (0.0001 + 0.0001) * 1000);
  });

  test('en una venta el spread va en contra y el resultado conserva el signo', () => {
    const c = applyCosts({ side: 'sell', entry: 1.1, exit: 1.095, quantity: 1000, spec: ficha({ spread: 0.0002 }) });
    cerca(c.entry, 1.0999);
    cerca(c.exit, 1.0951);
    // Se vende más barato y se recompra más caro: se gana (1,0999 − 1,0951) × 1000.
    cerca(c.gross, (1.0999 - 1.0951) * 1000);
    expect(c.pnl).toBeGreaterThan(0);
  });

  test('una venta perdedora da resultado negativo', () => {
    const c = applyCosts({ side: 'sell', entry: 1.1, exit: 1.11, quantity: 1000, spec: ficha({ spread: 0.0002 }) });
    expect(c.pnl).toBeLessThan(0);
  });

  test('el deslizamiento se cobra por lado en ticks', () => {
    const c = applyCosts({ side: 'buy', entry: 1.1, exit: 1.105, quantity: 1000, spec: ficha({ slippageTicks: 2 }) });
    cerca(c.entry, 1.1002);
    cerca(c.exit, 1.1048);
  });

  test('la comisión se cobra por lado y se convierte de la cuenta a la divisa del activo', () => {
    // 2 USD por lado en una cuenta EUR (1 EUR = 1,25 USD): 2 USD = 1,6 EUR por lado.
    const c = applyCosts({
      side: 'buy',
      entry: 1.1,
      exit: 1.105,
      quantity: 1000,
      spec: ficha({ commission: 2 }),
      fxRate: 1.25,
    });
    cerca(c.commissionCost, (2 / 1.25) * 2);
    cerca(c.pnl, (1.105 - 1.1) * 1000 - c.commissionCost);
  });

  test('sin tipo de cambio la comisión no se convierte y el resultado sigue siendo finito', () => {
    const c = applyCosts({ side: 'buy', entry: 1.1, exit: 1.105, quantity: 1000, spec: ficha({ commission: 2 }) });
    expect(c.commissionCost).toBe(4);
    expect(Number.isFinite(c.pnl)).toBe(true);
  });

  test('un tipo de cambio absurdo no rompe el cálculo', () => {
    const c = applyCosts({ side: 'buy', entry: 1.1, exit: 1.105, quantity: 1000, spec: ficha({ commission: 2 }), fxRate: 0 });
    expect(c.commissionCost).toBe(4); // 0 no es un cambio válido: se ignora
  });

  test('el multiplicador de la ficha escala el resultado', () => {
    const c = applyCosts({ side: 'buy', entry: 100, exit: 101, quantity: 2, spec: ficha({ multiplier: 10 }) });
    expect(c.pnl).toBe(20);
  });
});

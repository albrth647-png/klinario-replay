import { describe, expect, test } from 'vitest';

import { computeTradePnl } from '../src/shared/pnl';

describe('computeTradePnl', () => {
  test('sin conversión devuelve las mismas cifras', () => {
    const p = computeTradePnl({ pnl: 120, fees: 4, risk: 80, fxRate: 1 });
    expect(p.rate).toBe(1);
    expect(p.net).toBe(120);
    expect(p.fees).toBe(4);
    expect(p.risk).toBe(80);
    expect(p.r).toBeCloseTo(1.5, 10);
  });

  test('convierte neto, costes y riesgo a la divisa de la cuenta', () => {
    // Instrumento en USD, cuenta en EUR: 1 USD = 0,9 EUR.
    const p = computeTradePnl({ pnl: 100, fees: 5, risk: 50, fxRate: 0.9 });
    expect(p.net).toBeCloseTo(90, 10);
    expect(p.fees).toBeCloseTo(4.5, 10);
    expect(p.risk).toBeCloseTo(45, 10);
    // El R es adimensional: convertir numerador y denominador no lo cambia.
    expect(p.r).toBeCloseTo(2, 10);
  });

  test('un tipo de cambio inválido se trata como 1', () => {
    for (const fxRate of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      const p = computeTradePnl({ pnl: 10, risk: 5, fxRate });
      expect(p.rate).toBe(1);
      expect(p.net).toBe(10);
      expect(p.r).toBeCloseTo(2, 10);
    }
  });

  test('un pnl no finito no contamina la cifra', () => {
    const p = computeTradePnl({ pnl: Number.NaN, risk: 5 });
    expect(p.net).toBe(0);
    expect(p.r).toBe(0);
  });

  test('sin riesgo no se inventa un R', () => {
    expect(computeTradePnl({ pnl: 50 }).r).toBeNull();
    expect(computeTradePnl({ pnl: 50, risk: 0 }).r).toBeNull();
    expect(computeTradePnl({ pnl: 50, risk: -10 }).r).toBeNull();
  });

  test('sin costes el fee es cero, no undefined', () => {
    expect(computeTradePnl({ pnl: 10 }).fees).toBe(0);
  });

  test('una pérdida conserva el signo y su R negativo', () => {
    const p = computeTradePnl({ pnl: -40, risk: 80, fxRate: 2 });
    expect(p.net).toBe(-80);
    expect(p.r).toBeCloseTo(-0.5, 10);
  });

  test('una operación sin ficha (sin fxRate) se queda en su divisa y conserva el R', () => {
    // Sin spec no hay moneda ni tipo de cambio: se asume 1:1 en vez de perder la fila.
    const p = computeTradePnl({ pnl: 25, risk: 10 });
    expect(p.rate).toBe(1);
    expect(p.net).toBe(25);
    expect(p.r).toBeCloseTo(2.5, 10);
  });

  test('acepta una operación guardada tal cual (tipos estructurales)', () => {
    const trade = { pnl: 30, fees: 2, risk: 15, fxRate: 0.5 };
    const p = computeTradePnl(trade);
    expect(p.net).toBe(15);
    expect(p.fees).toBe(1);
    expect(p.risk).toBe(7.5);
    expect(p.r).toBeCloseTo(2, 10);
  });
});

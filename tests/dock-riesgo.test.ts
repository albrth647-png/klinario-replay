import { describe, expect, it } from 'vitest';

import { lotesDesdeRiesgo, redondearLotes, riesgoDesdeLotes, riesgoPorLote } from '../src/features/dock/riesgo';

describe('riesgo de la operación', () => {
  const eurusd = { entry: 1.6, stop: 1.598, contractSize: 100_000, conversion: 1 };

  it('un lote con 20 pips de stop arriesga 200 dólares', () => {
    expect(riesgoPorLote(eurusd)).toBeCloseTo(200, 6);
  });

  it('10 dólares de riesgo con 20 pips son 0.05 lotes', () => {
    expect(lotesDesdeRiesgo(10, eurusd)).toBeCloseTo(0.05, 6);
  });

  it('0.05 lotes con 20 pips arriesgan 10 dólares', () => {
    expect(riesgoDesdeLotes(0.05, eurusd)).toBeCloseTo(10, 6);
  });

  it('redondea al mínimo operable y no inventa lotaje sin stop', () => {
    expect(redondearLotes(0.004)).toBe(0.01);
    expect(redondearLotes(0)).toBe(0);
    expect(lotesDesdeRiesgo(10, { ...eurusd, stop: 1.6 })).toBe(0);
  });

  it('convierte el riesgo de una cotización en yenes a dólares', () => {
    // USDJPY a 150: 20 pips (0.20) por lote son 20.000 JPY ≈ 133.33 USD.
    const usdjpy = { entry: 150, stop: 149.8, contractSize: 100_000, conversion: 1 / 150 };
    expect(riesgoPorLote(usdjpy)).toBeCloseTo(133.333, 2);
  });
});

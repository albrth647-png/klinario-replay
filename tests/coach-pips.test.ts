import { describe, expect, test } from 'vitest';

import { medirTramo, textoMedida } from '../src/coach/pips';
import { precioLinea } from '../src/coach/etiquetas';
import type { DrawingState } from '@tradecanvas/commons';

const EUR: { assetClass: string; tickSize: number; symbol: string } = {
  assetClass: 'forex',
  tickSize: 0.0001,
  symbol: 'EURUSD',
};
const ORO: { assetClass: string; tickSize: number; symbol: string } = {
  assetClass: 'commodity',
  tickSize: 0.01,
  symbol: 'XAUUSD',
};

describe('medirTramo', () => {
  test('EURUSD: 6,8 pips y porcentaje', () => {
    const medida = medirTramo(
      { time: 1, price: 1.0842 },
      { time: 2, price: 1.08352 },
      EUR,
    );
    expect(medida.texto).toBe('6.8 pips');
    expect(medida.porcentaje).toBeCloseTo(-0.0627, 3);
    expect(textoMedida(medida, (n) => `${n} velas`)).toContain('6.8 pips');
  });

  test('XAUUSD: dólares, nunca la palabra pips', () => {
    const medida = medirTramo(
      { time: 1, price: 2400 },
      { time: 2, price: 2402.48 },
      ORO,
    );
    expect(medida.texto).toBe('2.48 USD');
    expect(medida.texto.toLowerCase()).not.toContain('pip');
  });

  test('cuenta las velas entre los dos anclajes', () => {
    const medida = medirTramo(
      { time: 10, price: 1 },
      { time: 30, price: 1.001 },
      EUR,
      [{ time: 10 }, { time: 20 }, { time: 30 }, { time: 40 }],
    );
    expect(medida.velas).toBe(3);
  });
});

describe('precioLinea', () => {
  const estado = (tipo: string, anclas: DrawingState['anchors']): DrawingState =>
    ({
      id: 'd',
      type: tipo,
      anchors: anclas,
      style: { color: '#fff', lineWidth: 1, lineStyle: 'solid' },
      visible: true,
      locked: false,
    }) as DrawingState;

  test('horizontal usa su precio', () => {
    expect(precioLinea(estado('horizontalLine', [{ time: 1, price: 100 }]), 500)).toBe(100);
  });

  test('tendencia interpola y extrapola', () => {
    const linea = estado('trendLine', [
      { time: 10, price: 100 },
      { time: 20, price: 110 },
    ]);
    expect(precioLinea(linea, 15)).toBe(105);
    expect(precioLinea(linea, 25)).toBe(115);
  });
});

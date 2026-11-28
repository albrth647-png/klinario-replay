import { describe, expect, it } from 'vitest';

import { aUnidad, distanciaEnUnidades, formatearUnidad, unidadDe } from '../src/coach/unidades';

describe('unidades · unidadDe', () => {
  it('forex EUR/USD: pips, factor 0,0001', () => {
    const info = unidadDe({ assetClass: 'forex', tickSize: 0.0001, symbol: 'EUR/USD' });
    expect(info.unidad).toBe('pips');
    expect(info.factor).toBe(0.0001);
    expect(info.etiqueta).toBe('pips');
  });

  it('forex 5 decimales: pip = 10 ticks', () => {
    const info = unidadDe({ assetClass: 'forex', tickSize: 0.00001, symbol: 'EUR/USD' });
    expect(info.factor).toBe(0.0001);
  });

  it('forex JPY: pip = 0,01', () => {
    const info = unidadDe({ assetClass: 'forex', tickSize: 0.001, symbol: 'USD/JPY' });
    expect(info.factor).toBe(0.01);
  });

  it('crypto: dólares', () => {
    const info = unidadDe({ assetClass: 'crypto', tickSize: 0.01, symbol: 'BTC/USD' });
    expect(info.unidad).toBe('dolares');
    expect(info.factor).toBe(1);
  });

  it('índice: puntos con tickSize', () => {
    const info = unidadDe({ assetClass: 'index', tickSize: 0.25, symbol: 'US30' });
    expect(info.unidad).toBe('puntos');
    expect(info.factor).toBe(0.25);
  });
});

describe('unidades · aUnidad y distancia', () => {
  it('convierte precio a pips', () => {
    const spec = { assetClass: 'forex', tickSize: 0.0001, symbol: 'EUR/USD' };
    expect(aUnidad(0.0012, spec)).toBe(12);
  });

  it('distancia absoluta', () => {
    const spec = { assetClass: 'forex', tickSize: 0.0001, symbol: 'EUR/USD' };
    expect(distanciaEnUnidades(1.1000, 1.1012, spec)).toBe(12);
  });

  it('formatea con unidad', () => {
    const spec = { assetClass: 'forex', tickSize: 0.0001, symbol: 'EUR/USD' };
    expect(formatearUnidad(0.0012, spec)).toBe('12.0 pips');
  });

  it('NaN → 0', () => {
    const spec = { assetClass: 'forex', tickSize: 0.0001, symbol: 'EUR/USD' };
    expect(aUnidad(NaN, spec)).toBe(0);
  });
});

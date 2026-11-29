import { describe, expect, test } from 'vitest';

import {
  assetClassLabel,
  costeDeOperacion,
  inferInstrument,
  isInstrumentSpec,
  normalizeSpec,
  sessionLabel,
  type InstrumentSpec,
} from '../src/data/instruments';

describe('inferInstrument', () => {
  test('reconoce un par de forex y su tamaño de tick', () => {
    const spec = inferInstrument('EURUSD');
    expect(spec.assetClass).toBe('forex');
    expect(spec.tickSize).toBe(0.0001);
    expect(spec.currency).toBe('USD');
    expect(spec.session).toBe('forex');
  });

  test('los pares con yenes usan tick de 0,01', () => {
    const spec = inferInstrument('USDJPY');
    expect(spec.assetClass).toBe('forex');
    expect(spec.tickSize).toBe(0.01);
    expect(spec.currency).toBe('JPY');
  });

  test('reconoce el oro como materia prima, no como forex', () => {
    const spec = inferInstrument('XAUUSD');
    expect(spec.assetClass).toBe('commodity');
    expect(spec.tickSize).toBe(0.01);
    expect(spec.currency).toBe('USD');
  });

  test('reconoce cripto y su divisa de cotización', () => {
    expect(inferInstrument('BTCUSDT').assetClass).toBe('crypto');
    expect(inferInstrument('ETHEUR').currency).toBe('EUR');
  });

  test('reconoce índices y su tick especial', () => {
    const us30 = inferInstrument('US30');
    expect(us30.assetClass).toBe('index');
    expect(us30.tickSize).toBe(0.1);
    expect(us30.timezone).toBe('America/New_York');

    const dax = inferInstrument('GER40');
    expect(dax.assetClass).toBe('index');
    expect(dax.timezone).toBe('Europe/Berlin');
  });

  test('lo que no reconoce queda como genérico y neutro, sin inventar P&L', () => {
    const spec = inferInstrument('MIACTIVO');
    expect(spec.assetClass).toBe('generic');
    expect(spec.tickSize).toBe(0.01);
    expect(spec.multiplier).toBe(1);
    expect(spec.spread).toBe(0);
  });

  test('un símbolo vacío no revienta', () => {
    expect(inferInstrument('   ').assetClass).toBe('generic');
  });

  test('acepta minúsculas y espacios alrededor', () => {
    const spec = inferInstrument('  eurusd  ');
    expect(spec.assetClass).toBe('forex');
    expect(spec.symbol).toBe('eurusd');
  });
});

describe('normalizeSpec', () => {
  const base: InstrumentSpec = {
    symbol: 'AAA',
    assetClass: 'generic',
    tickSize: 0.01,
    multiplier: 1,
    minQuantity: 0.01,
    spread: 0,
    commission: 0,
    commissionPerUnit: 0,
    slippageTicks: 0,
    currency: 'USD',
    session: '24x7',
    timezone: 'UTC',
  };

  test('rellena lo que falta en fichas antiguas', () => {
    const vieja = { symbol: 'AAA', assetClass: 'generic', tickSize: 0.01 } as InstrumentSpec;
    const spec = normalizeSpec(vieja);
    expect(spec.multiplier).toBe(1);
    expect(spec.currency).toBe('USD');
    expect(spec.timezone).toBe('UTC');
    expect(spec.session).toBe('24x7');
  });

  test('no acepta valores imposibles', () => {
    const spec = normalizeSpec({ ...base, tickSize: 0, multiplier: -3, spread: -1, currency: '', timezone: '' });
    expect(spec.tickSize).toBeGreaterThan(0);
    expect(spec.multiplier).toBeGreaterThan(0);
    expect(spec.spread).toBe(0);
    expect(spec.currency).toBe('USD');
    expect(spec.timezone).toBe('UTC');
  });

  test('respeta los valores válidos que ya tenía', () => {
    const spec = normalizeSpec({ ...base, multiplier: 100, spread: 0.5, currency: 'EUR' });
    expect(spec.multiplier).toBe(100);
    expect(spec.spread).toBe(0.5);
    expect(spec.currency).toBe('EUR');
  });
});

describe('isInstrumentSpec', () => {
  const completa = {
    symbol: 'AAA',
    assetClass: 'generic',
    tickSize: 0.01,
    multiplier: 1,
    currency: 'USD',
    session: '24x7',
    timezone: 'UTC',
  };

  test('acepta una ficha completa', () => {
    expect(isInstrumentSpec(completa)).toBe(true);
  });

  test('rechaza fichas incompletas, que se normalizan al cargar', () => {
    expect(isInstrumentSpec({ symbol: 'AAA', tickSize: 0.01 })).toBe(false);
    expect(isInstrumentSpec({ ...completa, currency: undefined })).toBe(false);
    expect(isInstrumentSpec({ ...completa, tickSize: 0 })).toBe(false);
    expect(isInstrumentSpec({ ...completa, multiplier: 0 })).toBe(false);
  });

  test('rechaza lo que no es una ficha', () => {
    expect(isInstrumentSpec(null)).toBe(false);
    expect(isInstrumentSpec(undefined)).toBe(false);
    expect(isInstrumentSpec('AAA')).toBe(false);
    expect(isInstrumentSpec({})).toBe(false);
    expect(isInstrumentSpec({ ...completa, symbol: 42 })).toBe(false);
  });
});

describe('costeDeOperacion', () => {
  const spec: InstrumentSpec = {
    symbol: 'EURUSD',
    assetClass: 'forex',
    tickSize: 0.0001,
    multiplier: 1,
    minQuantity: 0.01,
    spread: 0.0002,
    commission: 0,
    commissionPerUnit: 0,
    slippageTicks: 1,
    currency: 'USD',
    session: 'forex',
    timezone: 'UTC',
  };

  test('suma el spread y los dos deslizamientos en precio', () => {
    expect(costeDeOperacion(spec)).toBeCloseTo(0.0004, 10);
  });

  test('convierte la comisión fija a precio con la cantidad', () => {
    expect(costeDeOperacion({ ...spec, spread: 0, slippageTicks: 0, commission: 1 })).toBeCloseTo(2, 10);
    expect(
      costeDeOperacion(
        { ...spec, spread: 0, slippageTicks: 0, commission: 1, multiplier: 100 },
        { cantidad: 1 },
      ),
    ).toBeCloseTo(0.02, 10);
  });

  test('convierte la comisión por unidad y respeta el tipo de cambio', () => {
    const s = { ...spec, spread: 0, slippageTicks: 0, commission: 0, commissionPerUnit: 1 };
    expect(costeDeOperacion(s, { cantidad: 2, fxRate: 2 })).toBeCloseTo(1, 10);
  });

  test('sanea valores imposibles sin devolver NaN', () => {
    const raro = {
      ...spec,
      tickSize: 0,
      multiplier: 0,
      spread: -1,
      slippageTicks: -1,
      commission: -1,
      commissionPerUnit: -1,
    };
    expect(costeDeOperacion(raro)).toBe(0);
  });
});

describe('etiquetas', () => {
  test('traduce clases de activo', () => {
    expect(assetClassLabel('forex')).toBe('Forex');
    expect(assetClassLabel('commodity')).toBe('Materia prima');
    expect(assetClassLabel('crypto')).toBe('Cripto');
  });

  test('describe la sesión con su zona horaria', () => {
    const base = inferInstrument('EURUSD');
    expect(sessionLabel({ ...base, session: '24x7', timezone: 'UTC' })).toBe('24/7 · UTC');
    expect(sessionLabel({ ...base, session: 'forex', timezone: 'Europe/London' })).toBe('24/5 · Europe/London');
    expect(sessionLabel({ ...base, session: 'equity', timezone: 'America/New_York' })).toBe('RTH · America/New_York');
    expect(sessionLabel({ ...base, session: 'custom', timezone: 'UTC' })).toBe('Personalizada · UTC');
  });
});

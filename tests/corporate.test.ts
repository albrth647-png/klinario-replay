import { describe, expect, test } from 'vitest';

import { applyCorporateActions } from '../src/data/corporate';
import type { Parsed } from '../src/data/csv';
import type { CorporateAction } from '../src/data/db';

const DIA = 86_400_000;
const T0 = Date.UTC(2024, 0, 1);

function parsed(n = 3): Parsed {
  const time = new Float64Array(n);
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    time[i] = T0 + i * DIA;
    open[i] = 100;
    high[i] = 110;
    low[i] = 90;
    close[i] = 105;
    volume[i] = 1000;
  }
  return {
    symbol: 'AAA',
    timeframe: '1d',
    count: n,
    from: time[0],
    to: time[n - 1],
    columns: { time, open, high, low, close, volume },
    quality: { gaps: 0, duplicates: 0, invalid: 0, outOfOrder: false, skipped: 0 },
    meta: { delimiter: ',', hasHeader: true, source: 'CSV', timezone: 'UTC' },
  };
}

describe('applyCorporateActions', () => {
  test('sin acciones no toca nada', () => {
    const p = parsed();
    const r = applyCorporateActions(p, []);
    expect(r).toBe(p);
  });

  test('un split 2:1 divide los precios previos y multiplica el volumen', () => {
    const p = parsed();
    const acciones: CorporateAction[] = [{ id: 'a', type: 'split', date: T0 + 1.5 * DIA, ratio: 2 }];
    const r = applyCorporateActions(p, acciones);
    // Velas anteriores al split: dos (0 y 1); la del día 2 no se toca.
    expect(r.columns.open[0]).toBe(50);
    expect(r.columns.high[0]).toBe(55);
    expect(r.columns.close[1]).toBe(52.5);
    expect(r.columns.volume[0]).toBe(2000);
    expect(r.columns.open[2]).toBe(100);
    expect(r.columns.volume[2]).toBe(1000);
  });

  test('un dividendo resta el importe a los precios previos', () => {
    const p = parsed();
    const r = applyCorporateActions(p, [{ id: 'b', type: 'dividend', date: T0 + 2.5 * DIA, amount: 5 }]);
    expect(r.columns.open[0]).toBe(95);
    expect(r.columns.close[0]).toBe(100);
    expect(r.columns.volume[0]).toBe(1000); // el dividendo no toca el volumen
  });

  test('un rollover suma el salto a los precios previos', () => {
    const p = parsed();
    const r = applyCorporateActions(p, [{ id: 'c', type: 'rollover', date: T0 + 2.5 * DIA, adjustment: 3 }]);
    expect(r.columns.open[0]).toBe(103);
    expect(r.columns.low[0]).toBe(93);
  });

  test('aplica varias acciones en orden de fecha, no de llegada', () => {
    const p = parsed();
    const r = applyCorporateActions(p, [
      { id: 'b', type: 'dividend', date: T0 + 2.5 * DIA, amount: 5 },
      { id: 'a', type: 'split', date: T0 + 1.5 * DIA, ratio: 2 },
    ]);
    // Primero el split (100 → 50) y luego el dividendo (50 → 45) sobre la vela 0.
    expect(r.columns.open[0]).toBe(45);
  });

  test('se niega a dejar precios en cero o negativos', () => {
    const p = parsed();
    expect(() =>
      applyCorporateActions(p, [{ id: 'x', type: 'dividend', date: T0 + 2.5 * DIA, amount: 200 }]),
    ).toThrow(/cero o negativos/i);
  });

  test('no mutila el resto de campos del archivo', () => {
    const p = parsed();
    const r = applyCorporateActions(p, [{ id: 'a', type: 'split', date: T0 + 1.5 * DIA, ratio: 2 }]);
    expect(r.symbol).toBe('AAA');
    expect(r.count).toBe(3);
    expect(r.quality.duplicates).toBe(0);
  });

  test('D6-4: no muta las columnas de la entrada', () => {
    const p = parsed();
    const r = applyCorporateActions(p, [{ id: 'a', type: 'split', date: T0 + 1.5 * DIA, ratio: 2 }]);
    expect(r.columns.open[0]).toBe(50);
    expect(p.columns.open[0]).toBe(100); // la entrada queda intacta
    expect(p.columns.volume[0]).toBe(1000);
    expect(r.columns).not.toBe(p.columns);
  });
});

import { describe, expect, test } from 'vitest';

import { computeStats } from '../src/features/journal/model';
import type { TradeRecord } from '../src/data/db';

let id = 0;

function trade(over: Partial<TradeRecord> = {}): TradeRecord {
  id += 1;
  return {
    symbol: 'EURUSD',
    side: 'buy',
    entry: 1.1,
    exit: 1.101,
    quantity: 1,
    pnl: 100,
    risk: 0,
    r: null,
    openedAt: 1_000,
    closedAt: 1_000 + id,
    reason: 'close',
    ...over,
  };
}

describe('computeStats', () => {
  test('sin operaciones no divide por cero', () => {
    const s = computeStats([]);
    expect(s.trades).toBe(0);
    expect(s.winRate).toBe(0);
    expect(s.profitFactor).toBeNull();
    expect(s.maxDrawdown).toBe(0);
    expect(s.best).toBeNull();
  });

  test('el neto y el drawdown se miden en la misma divisa (la de la cuenta)', () => {
    // Dos operaciones en JPY: 1 JPY = 0,0067 USD. Si el drawdown no convierte,
    // sale miles de veces mayor que el neto.
    const trades = [
      trade({ pnl: 10_000, fxRate: 0.0067, currency: 'JPY' }),
      trade({ pnl: -5_000, fxRate: 0.0067, currency: 'JPY' }),
    ];
    const s = computeStats(trades, 1_000);
    expect(Math.round(s.net)).toBe(Math.round((10_000 - 5_000) * 0.0067));
    expect(Math.round(s.maxDrawdown)).toBe(Math.round(5_000 * 0.0067));
    expect(Math.round(s.equity)).toBe(Math.round(1_000 + 5_000 * 0.0067));
  });

  test('best y worst también se convierten a la divisa de la cuenta', () => {
    const s = computeStats([trade({ pnl: 10_000, fxRate: 0.5 }), trade({ pnl: -2_000, fxRate: 0.5 })]);
    expect(s.best).toBe(5_000);
    expect(s.worst).toBe(-1_000);
  });

  test('el R medio se calcula con neto y riesgo en la misma unidad', () => {
    const s = computeStats([trade({ pnl: 100, risk: 50, fxRate: 0.9, r: null })]);
    expect(s.net).toBeCloseTo(90, 10);
    expect(s.rAverage).toBeCloseTo(2, 10);
  });

  test('los costes también se convierten a la divisa de la cuenta', () => {
    const s = computeStats([trade({ pnl: 100, fees: 5, fxRate: 0.5 })]);
    expect(s.fees).toBe(2.5);
  });

  test('sin tipo de cambio se usa 1 y se cuentan las operaciones afectadas', () => {
    const s = computeStats([trade({ pnl: 100 }), trade({ pnl: -40, fxRate: 2 })]);
    expect(s.net).toBe(100 - 80);
    expect(s.sinCambio).toBe(1);
  });

  test('la racha se mide en cuenta, no en la divisa del activo', () => {
    const s = computeStats([
      trade({ pnl: 10, fxRate: 0.5 }),
      trade({ pnl: -10, fxRate: 0.5 }),
      trade({ pnl: 10, fxRate: 0.5 }),
      trade({ pnl: 10, fxRate: 0.5 }),
    ]);
    expect(s.maxStreak).toBe(2);
  });

  test('el drawdown es la mayor caída desde un máximo, no la suma de pérdidas', () => {
    const s = computeStats([trade({ pnl: 100 }), trade({ pnl: -30 }), trade({ pnl: 10 }), trade({ pnl: -50 })]);
    // equity: 100 → 70 → 80 → 30. Caída desde el máximo 100 hasta 30 = 70.
    expect(s.maxDrawdown).toBe(70);
  });

  test('con muchas operaciones no se desborda la pila al buscar máximo y mínimo', () => {
    const trades: TradeRecord[] = [];
    for (let i = 0; i < 200_000; i++) trades.push(trade({ pnl: i % 2 === 0 ? 1 : -1 }));
    const s = computeStats(trades);
    expect(s.best).toBe(1);
    expect(s.worst).toBe(-1);
    expect(s.trades).toBe(200_000);
  });

  test('el profit factor sale null cuando no hay pérdidas, en vez de infinito', () => {
    const s = computeStats([trade({ pnl: 100 }), trade({ pnl: 50 })]);
    expect(s.grossLoss).toBe(0);
    expect(s.profitFactor).toBeNull();
  });

  test('cuenta aciertos por resultado neto, no por racha bruta', () => {
    const s = computeStats([trade({ pnl: 10 }), trade({ pnl: -5 }), trade({ pnl: 0 })]);
    expect(s.wins).toBe(1);
    expect(s.losses).toBe(1);
    expect(s.winRate).toBeCloseTo(33.3, 1);
  });
});

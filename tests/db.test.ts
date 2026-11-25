import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, test } from 'vitest';

import {
  addTrade,
  clearTrades,
  deleteDataset,
  getMeta,
  listDatasets,
  listTrades,
  loadDataset,
  loadInstrument,
  saveDataset,
  saveInstrument,
  setMeta,
  type DatasetRecord,
  type TradeRecord,
} from '../src/data/db';

function dataset(symbol: string, from = 1_000, to = 2_000): DatasetRecord {
  return {
    symbol,
    timeframe: '1m',
    count: 2,
    from,
    to,
    savedAt: 1,
    columns: {
      time: new Float64Array([from, to]),
      open: new Float64Array([1, 2]),
      high: new Float64Array([2, 3]),
      low: new Float64Array([0.5, 1.5]),
      close: new Float64Array([1.5, 2.5]),
      volume: new Float64Array([10, 20]),
    },
  };
}

function trade(closedAt: number, pnl = 10): TradeRecord {
  return {
    symbol: 'EURUSD',
    side: 'buy',
    entry: 1,
    exit: 1.1,
    quantity: 1,
    pnl,
    risk: 0,
    r: null,
    openedAt: closedAt - 1,
    closedAt,
    reason: 'close',
  };
}

describe('datasets', () => {
  test('guarda, lee, lista y borra', async () => {
    await saveDataset(dataset('BBB'));
    await saveDataset(dataset('AAA'));

    expect(await loadDataset('AAA')).toMatchObject({ symbol: 'AAA', count: 2 });
    const lista = await listDatasets();
    expect(lista.map((d) => d.symbol)).toEqual(['AAA', 'BBB']); // ordenado

    await deleteDataset('AAA');
    expect(await loadDataset('AAA')).toBeUndefined();
  });

  test('conserva las columnas numéricas al pasar por IndexedDB', async () => {
    await saveDataset(dataset('CCC'));
    const leido = await loadDataset('CCC');
    expect(leido?.columns.close[1]).toBe(2.5);
    expect(leido?.columns.time.length).toBe(2);
  });

  test('guardar dos veces el mismo símbolo reemplaza, no duplica', async () => {
    await saveDataset(dataset('DDD', 1_000, 2_000));
    await saveDataset(dataset('DDD', 5_000, 6_000));
    const leido = await loadDataset('DDD');
    expect(leido?.from).toBe(5_000);
  });
});

describe('operaciones', () => {
  beforeEach(async () => {
    await clearTrades();
  });

  test('añade y devuelve en orden cronológico', async () => {
    await addTrade(trade(3_000));
    await addTrade(trade(1_000));
    await addTrade(trade(2_000));
    const lista = await listTrades();
    expect(lista.map((t) => t.closedAt)).toEqual([1_000, 2_000, 3_000]);
  });

  test('asigna un id autoincremental distinto a cada operación', async () => {
    await addTrade(trade(1_000));
    await addTrade(trade(2_000));
    const lista = await listTrades();
    expect(lista[0]!.id).toBeTypeOf('number');
    expect(lista[0]!.id).not.toBe(lista[1]!.id);
  });

  test('vaciar el diario no toca los datasets', async () => {
    await saveDataset(dataset('EEE'));
    await addTrade(trade(1_000));
    await clearTrades();
    expect(await listTrades()).toEqual([]);
    expect(await loadDataset('EEE')).toBeTruthy();
  });
});

describe('fichas de instrumento', () => {
  test('guarda y recupera una ficha completa', async () => {
    await saveInstrument({
      symbol: 'XAUUSD',
      assetClass: 'commodity',
      tickSize: 0.01,
      multiplier: 100,
      minQuantity: 0.01,
      spread: 0.02,
      commission: 0,
      commissionPerUnit: 0,
      slippageTicks: 1,
      currency: 'USD',
      session: 'custom',
      timezone: 'America/New_York',
    });
    const leida = await loadInstrument('XAUUSD');
    expect(leida?.multiplier).toBe(100);
    expect(leida?.spread).toBe(0.02);
    expect(leida?.updatedAt).toBeGreaterThan(0);
  });

  test('devuelve undefined si el símbolo no existe', async () => {
    expect(await loadInstrument('NOEXISTE')).toBeUndefined();
  });
});

describe('metadatos', () => {
  test('guarda y lee valores de cualquier tipo', async () => {
    await setMeta('accountCurrency', 'EUR');
    await setMeta('fxRates', { JPY: 0.0067 });
    expect(await getMeta<string>('accountCurrency')).toBe('EUR');
    expect(await getMeta<{ JPY: number }>('fxRates')).toEqual({ JPY: 0.0067 });
  });

  test('devuelve undefined si la clave no existe', async () => {
    expect(await getMeta('no-existe')).toBeUndefined();
  });
});

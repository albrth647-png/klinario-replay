import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, test } from 'vitest';

import {
  addTrade,
  clearTrades,
  deleteDataset,
  deleteDrawing,
  getMeta,
  listCoachInformes,
  listDatasets,
  listDrawings,
  listTrades,
  loadCoachInforme,
  loadDataset,
  loadInstrument,
  saveCoachInforme,
  saveDataset,
  saveDrawing,
  saveInstrument,
  setMeta,
  type CoachInformeRecord,
  type DatasetRecord,
  type DrawingRecord,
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

function drawing(id: string, symbol: string, updatedAt: number): DrawingRecord {
  return {
    id,
    symbol,
    timeframe: '1h',
    updatedAt,
    state: {
      id,
      type: 'trendLine',
      anchors: [
        { time: 1_000, price: 1 },
        { time: 2_000, price: 2 },
      ],
      style: { color: '#fff', lineWidth: 1, lineStyle: 'solid' },
      visible: true,
      locked: false,
    },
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

describe('informes del coach', () => {
  function informe(hash: string, datosHash: string, creado: number): CoachInformeRecord {
    return { hash, datosHash, creado, informe: { hash, datos: { hash: datosHash } } };
  }

  test('guarda, lee por hash y lista por dataset', async () => {
    await saveCoachInforme(informe('h1', 'd1', 1));
    await saveCoachInforme(informe('h2', 'd1', 2));
    await saveCoachInforme(informe('h3', 'd2', 3));

    expect((await loadCoachInforme('h2'))?.creado).toBe(2);
    expect((await listCoachInformes('d1')).map((r) => r.hash)).toEqual(['h2', 'h1']);
    expect((await listCoachInformes()).map((r) => r.hash)).toEqual(['h3', 'h2', 'h1']);
  });

  test('el mismo hash reemplaza, no duplica', async () => {
    await saveCoachInforme(informe('h4', 'd3', 1));
    await saveCoachInforme(informe('h4', 'd3', 9));
    const lista = await listCoachInformes('d3');
    expect(lista).toHaveLength(1);
    expect(lista[0]!.creado).toBe(9);
  });
});

describe('dibujos', () => {
  test('guarda, lista por símbolo y borra', async () => {
    await saveDrawing(drawing('d1', 'DRAW1', 1));
    await saveDrawing(drawing('d2', 'DRAW1', 2));
    await saveDrawing(drawing('d3', 'DRAW2', 3));

    expect((await listDrawings('DRAW1')).map((d) => d.id)).toEqual(['d1', 'd2']);
    expect((await listDrawings('DRAW2')).map((d) => d.id)).toEqual(['d3']);

    await deleteDrawing('d1');
    expect((await listDrawings('DRAW1')).map((d) => d.id)).toEqual(['d2']);
  });

  test('guardar el mismo id reemplaza, no duplica', async () => {
    await saveDrawing(drawing('d4', 'DRAW3', 1));
    await saveDrawing({ ...drawing('d4', 'DRAW3', 5), timeframe: '15m' });

    const lista = await listDrawings('DRAW3');
    expect(lista).toHaveLength(1);
    expect(lista[0]!.timeframe).toBe('15m');
    expect(lista[0]!.updatedAt).toBe(5);
  });

  test('conserva anclas y estado del dibujo', async () => {
    await saveDrawing(drawing('d5', 'DRAW4', 1));
    const leido = await listDrawings('DRAW4');
    expect(leido[0]!.state.anchors).toEqual([
      { time: 1_000, price: 1 },
      { time: 2_000, price: 2 },
    ]);
    expect(leido[0]!.state.visible).toBe(true);
  });
});

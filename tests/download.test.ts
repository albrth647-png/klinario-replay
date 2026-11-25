import { describe, expect, test } from 'vitest';

import { downloadDataset } from '../src/data/sources/download';
import { M1Store } from '../src/data/sources/m1store';
import { FakeDataSource, type BarRequest, type MarketDataSource } from '../src/data/sources/types';

const MIN = 60_000;
const NOW = Date.UTC(2024, 0, 2, 12, 0, 0);

/** Fuente vacía, para el camino de error. */
class FuenteVacia extends FakeDataSource implements MarketDataSource {
  override async fetchBars(_request: BarRequest) {
    return [];
  }
}

describe('downloadDataset', () => {
  test('descarga la ventana pedida, la guarda y devuelve el registro', async () => {
    const store = new M1Store();
    const source = new FakeDataSource();
    const progreso: number[] = [];

    const { record, pages } = await downloadDataset({
      source,
      symbol: 'BTCUSDT',
      days: 1,
      now: NOW,
      store,
      onProgress: (p) => progreso.push(p.bars),
    });

    expect(record.count).toBe(1440); // un día de M1
    expect(record.timeframe).toBe('1m');
    expect(record.symbol).toBe('BTCUSDT');
    expect(record.from).toBe(NOW - 1440 * MIN);
    expect(record.to).toBe(NOW - MIN);
    expect(record.columns.time).toHaveLength(1440);
    expect(record.columns.close[0]).toBeGreaterThan(0);
    expect(pages).toBe(2); // 1000 + 440

    expect(progreso).toEqual([1000, 1440]);
  });

  test('guarda la fuente, la licencia y la fecha de descarga', async () => {
    const { record } = await downloadDataset({
      source: new FakeDataSource(),
      symbol: 'BTCUSDT',
      days: 1,
      now: NOW,
      store: new M1Store(),
    });

    expect(record.sourceId).toBe('fake');
    expect(record.license?.name).toContain('sintéticos');
    expect(record.license?.url).toBeTruthy();
    expect(record.fetchedAt).toBeTypeOf('number');
    expect(record.assetClass).toBe('crypto');
    expect(record.source).toContain('prueba');
  });

  test('deja las velas en el almacén por meses', async () => {
    const store = new M1Store();
    await downloadDataset({
      source: new FakeDataSource(),
      symbol: 'BTCUSDT',
      days: 2,
      now: NOW,
      store,
    });

    const cobertura = await store.coverage('BTCUSDT', 'M1');
    // Dos días hacia atrás desde el 2 de enero cruzan el cambio de mes.
    expect(cobertura.months).toEqual(['2023-12', '2024-01']);
    const guardadas = await store.getBars('BTCUSDT', 'M1', 0, Number.MAX_SAFE_INTEGER);
    expect(guardadas).toHaveLength(2880);
  });

  test('una segunda descarga no borra lo que ya había', async () => {
    const store = new M1Store();
    const source = new FakeDataSource();
    await downloadDataset({ source, symbol: 'BTCUSDT', days: 2, now: NOW, store });
    await downloadDataset({ source, symbol: 'BTCUSDT', days: 1, now: NOW, store });

    const guardadas = await store.getBars('BTCUSDT', 'M1', 0, Number.MAX_SAFE_INTEGER);
    expect(guardadas).toHaveLength(2880);
  });

  test('sin velas falla en vez de guardar un activo vacío', async () => {
    await expect(
      downloadDataset({
        source: new FuenteVacia(),
        symbol: 'BTCUSDT',
        days: 1,
        now: NOW,
        store: new M1Store(),
      }),
    ).rejects.toThrow(/no devolvió velas/);
  });

  test('fetchSymbol permite pedir al bróker un nombre distinto al canónico', async () => {
    class FuenteEspia extends FakeDataSource {
      pedidos: string[] = [];
      override async fetchBars(req: BarRequest) {
        this.pedidos.push(req.symbol);
        return super.fetchBars(req);
      }
    }
    const fuente = new FuenteEspia();
    const store = new M1Store();
    const { record } = await downloadDataset({
      source: fuente,
      symbol: 'EURUSD',
      fetchSymbol: 'EURUSD.a',
      days: 1,
      now: NOW,
      store,
    });

    expect(record.symbol).toBe('EURUSD');
    expect(fuente.pedidos.length).toBeGreaterThan(0);
    expect(fuente.pedidos.every((s) => s === 'EURUSD.a')).toBe(true);
    const guardadas = await store.getBars('EURUSD', 'M1', 0, Number.MAX_SAFE_INTEGER);
    expect(guardadas).toHaveLength(1440);
    const delBroker = await store.getBars('EURUSD.a', 'M1', 0, Number.MAX_SAFE_INTEGER);
    expect(delBroker).toHaveLength(0);
  });

  test('acota los días a un rango razonable', async () => {
    const { record } = await downloadDataset({
      source: new FakeDataSource(),
      symbol: 'BTCUSDT',
      days: 0,
      now: NOW,
      store: new M1Store(),
    });
    expect(record.count).toBe(1440); // 0 días se interpreta como 1
  });
});

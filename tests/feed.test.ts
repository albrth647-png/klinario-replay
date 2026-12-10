import { describe, expect, test } from 'vitest';

import { DataFeed } from '../src/data/sources/feed';
import { getCatalog } from '../src/data/sources/registry';
import {
  FakeDataSource,
  type Bar,
  type BarRequest,
  type MarketDataSource,
  type SourceCapabilities,
} from '../src/data/sources/types';

const MIN = 60_000;
const T0 = Date.UTC(2024, 0, 1, 0, 0, 0);

/** Fuente de prueba: genera M1 hacia atrás desde `before`, con tope por llamada. */
class FuenteStub implements MarketDataSource {
  id = 'fake' as const;
  label = 'stub';
  calls: BarRequest[] = [];
  private readonly tope: number;
  private readonly hasta: number;

  constructor(tope = 1000, hasta = T0 - 5_000 * MIN) {
    this.tope = tope;
    this.hasta = hasta;
  }

  capabilities(): SourceCapabilities {
    return { timeframes: ['M1'], historyFrom: T0 - 100 * 24 * 60 * MIN, maxPerCall: this.tope };
  }

  license() {
    return { name: 'stub', commercialUse: true, url: 'https://example.com' };
  }

  async searchInstruments() {
    return [];
  }

  async fetchBars(request: BarRequest): Promise<Bar[]> {
    this.calls.push(request);
    const out: Bar[] = [];
    for (let i = 0; i < request.limit; i++) {
      const time = request.before - MIN * (i + 1);
      if (time < this.hasta) break;
      out.unshift({ time, open: 1, high: 1.1, low: 0.9, close: 1.05, volume: 1 });
    }
    return out;
  }
}

describe('catálogo de fuentes', () => {
  test('no inventa una fuente para una clase que no tiene', () => {
    const catalogo = getCatalog();
    expect(catalogo.forAssetClass('generic')).toBeNull();
    expect(catalogo.forAssetClass('stock')).toBeNull();
    expect(catalogo.forAssetClass('future')).toBeNull();
    expect(catalogo.forAssetClass('crypto')).toBeTruthy();
    expect(catalogo.forAssetClass('forex')).toBeTruthy();
  });
});

describe('createHistoryLoader', () => {
  test('entrega velas de la temporalidad pedida, nunca M1', async () => {
    const feed = new DataFeed(new FuenteStub());
    const loader = feed.createHistoryLoader('EURUSD', { timeframe: () => '45m' });
    const velas = await loader(T0, 10);

    expect(velas.length).toBeGreaterThan(0);
    for (const v of velas) {
      expect(v.time % (45 * MIN), `vela fuera de bloque de 45m: ${v.time}`).toBe(0);
      expect(v.time).toBeLessThan(T0);
    }
    expect(velas).toHaveLength(10);
  });

  test('pide a la fuente suficientes velas M1 para llenar la temporalidad', async () => {
    const fuente = new FuenteStub();
    const feed = new DataFeed(fuente);
    const loader = feed.createHistoryLoader('EURUSD', { timeframe: () => '4h' });
    const velas = await loader(T0, 5);

    expect(velas).toHaveLength(5);
    // 5 velas de 4 h son 1.200 minutos de M1: debe haber pedido más de 1.000.
    const pedidas = fuente.calls.reduce((suma, c) => suma + c.limit, 0);
    expect(pedidas).toBeGreaterThanOrEqual(1200);
  });

  test('devuelve las velas de más antigua a más nueva', async () => {
    const feed = new DataFeed(new FuenteStub());
    const velas = await feed.createHistoryLoader('EURUSD', { timeframe: () => '1m' })(T0, 10);
    const ordenadas = [...velas].sort((a, b) => a.time - b.time);
    expect(velas.map((v) => v.time)).toEqual(ordenadas.map((v) => v.time));
  });

  test('no pide nada si no hay historia anterior al dataset', async () => {
    const fuente = new FuenteStub();
    const feed = new DataFeed(fuente);
    const loader = feed.createHistoryLoader('EURUSD', { timeframe: () => '1d', since: () => T0 });
    expect(await loader(T0, 10)).toEqual([]);
    expect(fuente.calls).toHaveLength(0);
  });

  test('sin fuente devuelve vacío en vez de fallar o inventar velas', async () => {
    const loader = new DataFeed(null).createHistoryLoader('EURUSD', { timeframe: () => '15m' });
    expect(await loader(T0, 10)).toEqual([]);
  });

  test('si la fuente falla sirve lo que tenga y no revienta', async () => {
    const base = new FuenteStub();
    const rota: MarketDataSource = {
      id: 'fake',
      label: 'rota',
      capabilities: () => base.capabilities(),
      license: () => base.license(),
      searchInstruments: async () => [],
      fetchBars: async () => {
        throw new Error('sin red');
      },
    };
    const loader = new DataFeed(rota).createHistoryLoader('EURUSD', { timeframe: () => '1m' });
    expect(await loader(T0, 10)).toEqual([]);
  });

  test('la fuente sintética se sigue pudiendo usar a propósito, pero no como respaldo', async () => {
    const feed = new DataFeed(new FakeDataSource(100, 0.5));
    const velas = await feed.createHistoryLoader('FAKEUSD', { timeframe: () => '1m' })(T0, 5);
    expect(velas).toHaveLength(5);
    expect(velas.every((v) => v.time < T0)).toBe(true);
  });

  test('un límite de cero no pide nada', async () => {
    const fuente = new FuenteStub();
    expect(await new DataFeed(fuente).createHistoryLoader('EURUSD', { timeframe: () => '1m' })(T0, 0)).toEqual([]);
    expect(fuente.calls).toHaveLength(0);
  });

  test('en 1M pide historia de un mes por vela, no un día (D6-3)', async () => {
    const fuente = new FuenteStub(50_000, T0 - 90 * 24 * 60 * MIN);
    const feed = new DataFeed(fuente);
    const loader = feed.createHistoryLoader('EURUSD', { timeframe: () => '1M' });
    const velas = await loader(T0, 3);
    // Antes del arreglo minutosDe('1M') caía a 1440 minutos (1 día) y solo
    // llegaba ~1/30 de la historia: con 3 meses pedidos deben pedirse del
    // orden de tres meses de M1 (~130.000), nunca 3×1440.
    const pedidas = fuente.calls.reduce((suma, c) => suma + c.limit, 0);
    expect(pedidas).toBeGreaterThan(60_000);
    for (const v of velas) {
      expect(new Date(v.time).getUTCDate()).toBe(1);
    }
  });
});

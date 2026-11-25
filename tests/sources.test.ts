import { describe, expect, test } from 'vitest';

import {
  M1Store,
  monthEndFromKey,
  monthKeyFromTime,
  monthStartFromKey,
  type MonthBlock,
} from '../src/data/sources/m1store';
import { FakeDataSource, type Bar, type SourceId } from '../src/data/sources/types';
import { getCatalog, setCatalog } from '../src/data/sources/registry';
import * as barrel from '../src/data/sources/index';

const MIN = 60_000;
const DIA = 86_400_000;

function velas(n: number, desde = Date.UTC(2024, 0, 1)): Bar[] {
  return Array.from({ length: n }, (_, i) => ({
    time: desde + i * MIN,
    open: 1,
    high: 2,
    low: 0.5,
    close: 1.5,
    volume: 10,
  }));
}

function bloque(mes: string, bars: Bar[]): MonthBlock {
  return {
    month: mes,
    bars,
    from: bars[0]!.time,
    to: bars[bars.length - 1]!.time,
    sourceId: 'fake',
    savedAt: 1,
  };
}

describe('claves de mes', () => {
  test('saca la clave de una fecha', () => {
    expect(monthKeyFromTime(Date.UTC(2024, 0, 15))).toBe('2024-01');
    expect(monthKeyFromTime(Date.UTC(2024, 11, 31, 23, 59))).toBe('2024-12');
  });

  test('la clave vuelve al primer y al último instante del mes', () => {
    expect(monthStartFromKey('2024-02')).toBe(Date.UTC(2024, 1, 1));
    expect(monthEndFromKey('2024-02')).toBe(Date.UTC(2024, 1, 29, 23, 59, 59, 999)); // bisiesto
    expect(monthEndFromKey('2023-02')).toBe(Date.UTC(2023, 1, 28, 23, 59, 59, 999));
  });
});

describe('M1Store', () => {
  test('guarda bloques y los devuelve ordenados por mes', async () => {
    const store = new M1Store();
    await store.putBlock('EURUSD', 'M1', bloque('2024-03', velas(5, Date.UTC(2024, 2, 1))));
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', velas(5, Date.UTC(2024, 0, 1))));

    expect(store.getBlocks('EURUSD', 'M1').map((b) => b.month)).toEqual(['2024-01', '2024-03']);
    expect(store.getBlock('EURUSD', 'M1', '2024-03')?.month).toBe('2024-03');
    expect(store.getBlock('EURUSD', 'M1', '2020-01')).toBeUndefined();
  });

  test('fusiona el bloque si se vuelve a guardar el mismo mes', async () => {
    const store = new M1Store();
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', velas(3)));
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', velas(10)));
    expect(store.getBlocks('EURUSD', 'M1')).toHaveLength(1);
    expect(await store.getBars('EURUSD', 'M1', 0, Number.MAX_SAFE_INTEGER)).toHaveLength(10);
  });

  test('una descarga parcial no borra las velas ya guardadas', async () => {
    const store = new M1Store();
    const bars = velas(10);
    // Primero el mes completo y después solo dos velas del mismo mes.
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', bars));
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', bars.slice(4, 6)));

    const guardadas = await store.getBars('EURUSD', 'M1', 0, Number.MAX_SAFE_INTEGER);
    expect(guardadas.map((b) => b.time)).toEqual(bars.map((b) => b.time));
  });

  test('filtra por rango y devuelve de antiguo a nuevo', async () => {
    const store = new M1Store();
    const bars = velas(10);
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', bars));

    const rango = await store.getBars('EURUSD', 'M1', bars[2]!.time, bars[5]!.time);
    expect(rango).toHaveLength(4);
    expect(rango[0]!.time).toBe(bars[2]!.time);
    expect(rango[3]!.time).toBe(bars[5]!.time);
  });

  test('informa de la cobertura', async () => {
    const store = new M1Store();
    expect(await store.coverage('EURUSD', 'M1')).toMatchObject({ months: [], from: null, to: null });

    const bars = velas(5);
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', bars));
    expect(await store.coverage('EURUSD', 'M1')).toMatchObject({ months: ['2024-01'], from: bars[0]!.time, to: bars[4]!.time });
    expect(await store.firstTime('EURUSD', 'M1')).toBe(bars[0]!.time);
    expect(await store.lastTime('EURUSD', 'M1')).toBe(bars[4]!.time);
  });

  test('sin datos las fechas son null', async () => {
    const store = new M1Store();
    expect(await store.firstTime('NADA', 'M1')).toBeNull();
    expect(await store.lastTime('NADA', 'M1')).toBeNull();
    expect(store.getBlocks('NADA', 'M1')).toEqual([]);
    expect(await store.getBars('NADA', 'M1', 0, DIA)).toEqual([]);
  });

  test('separa símbolos y limpia', async () => {
    const store = new M1Store();
    await store.putBlock('AAA', 'M1', bloque('2024-01', velas(5)));
    await store.putBlock('BBB', 'M1', bloque('2024-01', velas(5, Date.UTC(2024, 0, 2))));

    expect(store.getBlocks('AAA', 'M1')[0]!.from).not.toBe(store.getBlocks('BBB', 'M1')[0]!.from);
    await store.clear('AAA', 'M1');
    expect(store.getBlocks('AAA', 'M1')).toEqual([]);
    expect(store.getBlocks('BBB', 'M1')).toHaveLength(1);
    await store.clearAll();
    expect(store.getBlocks('BBB', 'M1')).toEqual([]);
  });
});

describe('registro de fuentes', () => {
  test('expone las fuentes registradas y las busca por id', () => {
    const catalogo = getCatalog();
    expect(catalogo.sources.length).toBeGreaterThanOrEqual(4);
    expect(catalogo.get('fake')?.id).toBe('fake');
    // En tiempo de ejecución puede llegar cualquier cadena: no debe romper.
    expect(catalogo.get('no-existe' as SourceId)).toBeUndefined();
  });

  test('busca símbolos en las fuentes sin salir a la red', async () => {
    const resultados = await getCatalog().search('fake');
    expect(resultados.some((r) => r.source.id === 'fake')).toBe(true);
    expect(resultados.every((r) => typeof r.symbol === 'string')).toBe(true);
  });

  test('una búsqueda sin resultados devuelve lista vacía', async () => {
    expect(await getCatalog().search('zzzz-no-existe')).toEqual([]);
  });

  test('se puede sustituir el catálogo (para pruebas y arranque)', () => {
    const original = getCatalog();
    const falso = {
      sources: [],
      get: () => undefined,
      forAssetClass: () => null,
      search: async () => [],
    };
    setCatalog(falso);
    expect(getCatalog().sources).toEqual([]);
    setCatalog(original);
    expect(getCatalog().sources.length).toBeGreaterThan(0);
  });

  test('el índice del paquete reexporta lo importante', () => {
    expect(typeof barrel.FakeDataSource).toBe('function');
    expect(typeof barrel.BinanceDataSource).toBe('function');
    expect(typeof barrel.downloadMonthlyZip).toBe('function');
  });
});

describe('FakeDataSource', () => {
  test('declara sus capacidades y su licencia', () => {
    const fuente = new FakeDataSource();
    expect(fuente.capabilities().timeframes).toEqual(['M1']);
    expect(fuente.capabilities().maxPerCall).toBe(1000);
    expect(fuente.license().commercialUse).toBe(true);
  });

  test('genera exactamente las velas pedidas, hacia atrás desde before', async () => {
    const antes = Date.UTC(2024, 0, 1);
    const bars = await new FakeDataSource().fetchBars({ symbol: 'FAKEUSD', timeframe: 'M1', before: antes, limit: 7 });
    expect(bars).toHaveLength(7);
    expect(bars.every((b) => b.time < antes)).toBe(true);
    expect(bars[0]!.time).toBe(antes - 7 * MIN);
    expect(bars[6]!.time).toBe(antes - MIN);
  });

  test('es determinista: dos llamadas dan los mismos valores', async () => {
    const fuente = new FakeDataSource();
    const peticion = { symbol: 'FAKEUSD', timeframe: 'M1' as const, before: Date.UTC(2024, 0, 1), limit: 5 };
    expect(await fuente.fetchBars(peticion)).toEqual(await fuente.fetchBars(peticion));
  });

  test('busca sus propios símbolos', async () => {
    const fuente = new FakeDataSource();
    expect(await fuente.searchInstruments('fake')).toHaveLength(1);
    expect(await fuente.searchInstruments('test')).toHaveLength(1);
    expect(await fuente.searchInstruments('nada')).toEqual([]);
  });
});

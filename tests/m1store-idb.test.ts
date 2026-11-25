import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { MonthBlock } from '../src/data/sources/m1store';

const MIN = 60_000;
const T0 = Date.UTC(2024, 0, 1);

function velas(n: number, desde = T0) {
  return Array.from({ length: n }, (_, i) => ({
    time: desde + i * MIN,
    open: 1 + i,
    high: 1.5 + i,
    low: 0.5 + i,
    close: 1.2 + i,
    volume: 10,
  }));
}

function bloque(month: string, bars: ReturnType<typeof velas>): MonthBlock {
  return {
    month,
    bars,
    from: bars[0]!.time,
    to: bars[bars.length - 1]!.time,
    sourceId: 'fake',
    savedAt: 1,
  };
}

/** Conexiones abiertas: sin cerrarlas, borrar la base se queda bloqueado. */
const conexiones: IDBDatabase[] = [];

/** El módulo de la base cachea la conexión: cada test necesita uno nuevo. */
async function cargarStore() {
  vi.resetModules();
  const mod = await import('../src/data/sources/m1store');
  const base = await import('../src/data/db');
  conexiones.push(await base.db());
  return { store: new mod.IndexedDbM1Store(), mod };
}

async function cerrarTodo() {
  for (const c of conexiones.splice(0)) {
    try {
      c.close();
    } catch {
      // ya cerrada
    }
  }
  const bases = await indexedDB.databases();
  await Promise.all(
    bases
      .map((b) => b.name)
      .filter((n): n is string => !!n)
      .map(
        (nombre) =>
          new Promise<void>((done) => {
            const r = indexedDB.deleteDatabase(nombre);
            const fin = () => done();
            r.onsuccess = fin;
            r.onerror = fin;
            r.onblocked = fin;
            setTimeout(fin, 300);
          }),
      ),
  );
}

describe('IndexedDbM1Store', () => {
  beforeEach(async () => {
    await cerrarTodo();
  });

  afterEach(async () => {
    for (const c of conexiones.splice(0)) {
      try {
        c.close();
      } catch {
        // ya cerrada
      }
    }
  });

  test('guarda bloques y los recupera tras "reiniciar" la app', async () => {
    const { store } = await cargarStore();
    const bars = velas(5);
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', bars));

    // Otra instancia del almacén lee lo mismo: viene de IndexedDB, no de memoria.
    const otra = new (await import('../src/data/sources/m1store')).IndexedDbM1Store();

    const cobertura = await otra.coverage('EURUSD', 'M1');
    expect(cobertura.months).toEqual(['2024-01']);
    expect(cobertura.from).toBe(bars[0]!.time);
    expect(cobertura.to).toBe(bars[4]!.time);

    const guardadas = await otra.getBars('EURUSD', 'M1', 0, Number.MAX_SAFE_INTEGER);
    expect(guardadas.map((b) => b.time)).toEqual(bars.map((b) => b.time));
  });

  test('filtra por rango y por símbolo', async () => {
    const { store } = await cargarStore();
    const bars = velas(10);
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', bars));
    await store.putBlock('GBPUSD', 'M1', bloque('2024-01', velas(3, Date.UTC(2024, 1, 1))));

    const rango = await store.getBars('EURUSD', 'M1', bars[2]!.time, bars[5]!.time);
    expect(rango).toHaveLength(4);
    expect(rango[0]!.time).toBe(bars[2]!.time);

    const otro = await store.getBars('GBPUSD', 'M1', 0, Number.MAX_SAFE_INTEGER);
    expect(otro).toHaveLength(3);
    expect(await store.getBars('NADA', 'M1', 0, Number.MAX_SAFE_INTEGER)).toEqual([]);
  });

  test('fusiona una descarga parcial sin perder velas', async () => {
    const { store } = await cargarStore();
    const bars = velas(10);
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', bars));
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', bars.slice(4, 6)));

    const guardadas = await store.getBars('EURUSD', 'M1', 0, Number.MAX_SAFE_INTEGER);
    expect(guardadas).toHaveLength(10);
  });

  test('devuelve primera y última vela, o null si no hay datos', async () => {
    const { store } = await cargarStore();
    expect(await store.firstTime('EURUSD', 'M1')).toBeNull();
    expect(await store.lastTime('EURUSD', 'M1')).toBeNull();

    const bars = velas(4);
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', bars));
    expect(await store.firstTime('EURUSD', 'M1')).toBe(bars[0]!.time);
    expect(await store.lastTime('EURUSD', 'M1')).toBe(bars[3]!.time);
  });

  test('limpia un símbolo o todo el almacén', async () => {
    const { store } = await cargarStore();
    await store.putBlock('EURUSD', 'M1', bloque('2024-01', velas(3)));
    await store.putBlock('GBPUSD', 'M1', bloque('2024-01', velas(3, Date.UTC(2024, 1, 1))));

    await store.clear('EURUSD', 'M1');
    expect(await store.getBars('EURUSD', 'M1', 0, Number.MAX_SAFE_INTEGER)).toEqual([]);
    expect(await store.getBars('GBPUSD', 'M1', 0, Number.MAX_SAFE_INTEGER)).toHaveLength(3);

    await store.clearAll();
    expect(await store.getBars('GBPUSD', 'M1', 0, Number.MAX_SAFE_INTEGER)).toEqual([]);
  });

  test('separa meses distintos del mismo símbolo', async () => {
    const { store } = await cargarStore();
    await store.putBlock('BTCUSDT', 'M1', bloque('2024-01', velas(3)));
    await store.putBlock('BTCUSDT', 'M1', bloque('2024-02', velas(3, Date.UTC(2024, 1, 1))));

    const cobertura = await store.coverage('BTCUSDT', 'M1');
    expect(cobertura.months).toEqual(['2024-01', '2024-02']);
  });
});

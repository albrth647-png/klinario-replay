import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const APP = 'klinario';

type Contenido = {
  datasets?: Array<{ symbol: string; count: number }>;
  trades?: Array<{ closedAt: number; pnl: number }>;
  meta?: Array<[string, unknown]>;
};

/** Crea una base con el esquema de una versión anterior de la app. */
function crearBase(nombre: string, contenido: Contenido, version = 1): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(nombre, version);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('datasets')) db.createObjectStore('datasets', { keyPath: 'symbol' });
      if (!db.objectStoreNames.contains('trades')) db.createObjectStore('trades', { keyPath: 'id', autoIncrement: true });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(['datasets', 'trades', 'meta'], 'readwrite');
      for (const d of contenido.datasets ?? []) tx.objectStore('datasets').put(d);
      for (const t of contenido.trades ?? []) {
        const { id: _id, ...rest } = t as { id?: number };
        tx.objectStore('trades').put(rest);
      }
      for (const [k, v] of contenido.meta ?? []) tx.objectStore('meta').put(v, k);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

async function crearBaseAjena(nombre: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(nombre, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('otraCosa');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
  });
}

/** Conexiones abiertas por los tests: sin cerrarlas, borrar una base se bloquea. */
const conexiones: IDBDatabase[] = [];

function borrarBase(nombre: string): Promise<void> {
  return new Promise((done) => {
    const r = indexedDB.deleteDatabase(nombre);
    const terminar = () => done();
    r.onsuccess = terminar;
    r.onerror = terminar;
    r.onblocked = terminar;
    setTimeout(terminar, 500); // nunca colgar un test por una base bloqueada
  });
}

async function borrarTodas(): Promise<void> {
  const bases = await indexedDB.databases();
  await Promise.all(
    bases
      .map((b) => b.name)
      .filter((n): n is string => !!n)
      .map((n) => borrarBase(n)),
  );
}

/** Abre la app y apunta su conexión, para poder cerrarla al terminar el test. */
async function abrir(app: Awaited<ReturnType<typeof cargarApp>>): Promise<void> {
  conexiones.push(await app.db());
}

/** El módulo cachea la conexión: cada test necesita uno nuevo. */
async function cargarApp() {
  vi.resetModules();
  return import('../src/data/db');
}

describe('migración desde la base anterior', () => {
  beforeEach(async () => {
    await borrarTodas();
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

  test('trae datasets, diario y preferencias, y borra la base vieja', async () => {
    await crearBase('klinario-v1', {
      datasets: [{ symbol: 'EURUSD', count: 100 }],
      trades: [{ closedAt: 2_000, pnl: 25 }],
      meta: [['accountCurrency', 'EUR']],
    });

    const app = await cargarApp();
    await abrir(app);

    expect((await app.listDatasets()).map((d) => d.symbol)).toEqual(['EURUSD']);
    expect(await app.listTrades()).toHaveLength(1);
    expect(await app.getMeta<string>('accountCurrency')).toBe('EUR');

    const nombres = (await indexedDB.databases()).map((b) => b.name);
    expect(nombres).toContain(APP);
    expect(nombres).not.toContain('klinario-v1');
  });

  test('una base v3 se abre en v4, conserva los datos y añade dibujos', async () => {
    await crearBase(
      'klinario-v3',
      {
        datasets: [{ symbol: 'EURUSD', count: 100 }],
        trades: [{ closedAt: 2_000, pnl: 25 }],
        meta: [['accountCurrency', 'EUR']],
      },
      3,
    );

    const app = await cargarApp();
    const database = await app.db();
    conexiones.push(database);

    expect(database.objectStoreNames.contains('drawings')).toBe(true);
    expect((await app.listDatasets()).map((d) => d.symbol)).toEqual(['EURUSD']);
    expect(await app.listTrades()).toHaveLength(1);
    expect(await app.getMeta<string>('accountCurrency')).toBe('EUR');
    expect(await app.listDrawings('EURUSD')).toEqual([]);
  });

  test('si la base nueva ya tiene datos, no los pisa', async () => {
    const app0 = await cargarApp();
    await abrir(app0);
    await app0.saveDataset({
      symbol: 'PROPIO',
      timeframe: '1m',
      count: 1,
      from: 1,
      to: 2,
      savedAt: 1,
      columns: {
        time: new Float64Array([1]),
        open: new Float64Array([1]),
        high: new Float64Array([1]),
        low: new Float64Array([1]),
        close: new Float64Array([1]),
        volume: new Float64Array([1]),
      },
    });

    await crearBase('klinario-v2', { datasets: [{ symbol: 'AJENO', count: 5 }] });

    const app = await cargarApp();
    await abrir(app);

    const simbolos = (await app.listDatasets()).map((d) => d.symbol);
    expect(simbolos).toContain('PROPIO');
    expect(simbolos).not.toContain('AJENO');
    // Aun así la base antigua se retira, para no reintentar en cada arranque.
    expect((await indexedDB.databases()).map((b) => b.name)).not.toContain('klinario-v2');
  });

  test('una base con otro esquema se ignora y no se borra', async () => {
    await crearBaseAjena('otra-app');

    const app = await cargarApp();
    await abrir(app);

    expect((await indexedDB.databases()).map((b) => b.name)).toContain('otra-app');
    expect(await app.listDatasets()).toEqual([]);
  });
});

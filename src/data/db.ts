import type { DrawingState } from '@tradecanvas/commons';

import type { Columns, Quality } from './csv';
import { isInstrumentSpec, normalizeSpec, type InstrumentSpec } from './instruments';

export type CorporateAction =
  | { id: string; type: 'split'; date: number; ratio: number }
  | { id: string; type: 'dividend'; date: number; amount: number }
  | { id: string; type: 'rollover'; date: number; adjustment: number };

export type DatasetRecord = {
  symbol: string;
  timeframe: string;
  count: number;
  from: number;
  to: number;
  savedAt: number;
  columns: Columns;
  /** Informe de calidad del archivo; ausente en datasets de versiones anteriores. */
  quality?: Quality;
  /** MT5, TradingView, Binance o CSV. */
  source?: string;
  /** Zona que declaraba el archivo. */
  timezone?: string;
  /** Clase de activo deducida del nombre. */
  assetClass?: string;
  /** Ajustes corporativos aplicados a las velas al importar. */
  adjustments?: CorporateAction[];
  /** Identificador de la fuente de datos (binance, fxabsolute, mt5, fake). */
  sourceId?: string;
  /** Información de licencia de la fuente. */
  license?: { name: string; commercialUse: boolean; attribution?: string; url: string };
  /** Marca de tiempo de cuándo se descargaron los datos. */
  fetchedAt?: number;
};

export type TradeRecord = {
  id?: number;
  symbol: string;
  side: 'buy' | 'sell';
  entry: number;
  exit: number;
  stopLoss?: number;
  takeProfit?: number;
  quantity: number;
  /** Resultado neto (incluye costes si la ficha los tiene). */
  pnl: number;
  /** Resultado antes de comisiones; ausente en operaciones antiguas. */
  grossPnl?: number;
  /** Spread + deslizamiento + comisiones descontados; ausente en operaciones antiguas. */
  fees?: number;
  /** Máxima ganancia latente durante la operación (divisa de la cuenta). */
  mfe?: number;
  /** Máxima pérdida latente durante la operación (magnitud, divisa de la cuenta). */
  mae?: number;
  /** Divisa del instrumento en que se midieron los precios. */
  currency?: string;
  /** Tipo de cambio aplicado a la moneda de la cuenta al cerrar. */
  fxRate?: number;
  risk: number;
  r: number | null;
  /** Intención escrita en el ticket al abrir (Paso 5). Ausente si no se escribió. */
  setup?: string;
  /** Invalidación escrita en el ticket al abrir (Paso 5). */
  invalidacion?: string;
  /** Nota libre escrita en el ticket al abrir (Paso 5). */
  nota?: string;
  openedAt: number;
  closedAt: number;
  // 'liquidation' llega con @tradecanvas 3.x (stop-out del papel por margen).
  reason: 'stopLoss' | 'takeProfit' | 'close' | 'reverse' | 'order' | 'manual' | 'liquidation';
};

export type DrawingRecord = {
  id: string;
  symbol: string;
  timeframe: string;
  state: DrawingState;
  updatedAt: number;
};

/** Informe inmutable del coach; `informe` es el JSON del §13.2 tal cual. */
export type CoachInformeRecord = {
  hash: string;
  datosHash: string;
  creado: number;
  informe: unknown;
};

const DB_NAME = 'klinario';
// v2 añade `instruments`; v3 añade `m1blocks`; v4 añade `drawings`;
// v5 añade `coach_informes` y `coach_indice`.
// Las bases viejas se migran sin tocar `datasets` ni `trades`.
const DB_VERSION = 5;

let handle: Promise<IDBDatabase> | null = null;
let migration: Promise<void> | null = null;

export function db(): Promise<IDBDatabase> {
  if (handle) return handle;
  handle = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('datasets')) {
        database.createObjectStore('datasets', { keyPath: 'symbol' });
      }
      if (!database.objectStoreNames.contains('trades')) {
        const store = database.createObjectStore('trades', { keyPath: 'id', autoIncrement: true });
        store.createIndex('closedAt', 'closedAt');
      }
      if (!database.objectStoreNames.contains('meta')) {
        database.createObjectStore('meta');
      }
      if (!database.objectStoreNames.contains('instruments')) {
        database.createObjectStore('instruments', { keyPath: 'symbol' });
      }
      if (!database.objectStoreNames.contains('m1blocks')) {
        const blocks = database.createObjectStore('m1blocks', { keyPath: 'key' });
        blocks.createIndex('symbol', 'symbol');
      }
      if (!database.objectStoreNames.contains('drawings')) {
        const drawings = database.createObjectStore('drawings', { keyPath: 'id' });
        drawings.createIndex('symbol', 'symbol');
      }
      if (!database.objectStoreNames.contains('coach_informes')) {
        const informes = database.createObjectStore('coach_informes', { keyPath: 'hash' });
        informes.createIndex('datosHash', 'datosHash');
      }
      if (!database.objectStoreNames.contains('coach_indice')) {
        database.createObjectStore('coach_indice', { keyPath: ['datosHash', 'hash'] });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      // Una sola vez: recoge los datos de la base anterior (si existe) y retírala.
      // Se espera a que termine de verdad. Antes había un tope de 3 s: si la
      // migración tardaba más, la app leía una base a medio migrar y perdía
      // operaciones. Un fallo sí se absorbe: no poder migrar no puede impedir abrir.
      migration ??= migrateLegacy(database).catch((error: unknown) => {
        console.warn('No se pudieron migrar los datos de la versión anterior:', error);
      });
      void migration.finally(() => resolve(database));
    };
    request.onerror = () => reject(request.error);
  });
  return handle;
}

/* ------------------------- migración desde bases viejas ------------------------- */

/** Abre una base sin imponer versión, para poder leer la que dejó una versión anterior. */
function openRaw(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

function readAll<T>(database: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const request = database.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}

function readMeta(database: IDBDatabase): Promise<Array<[IDBValidKey, unknown]>> {
  return new Promise((resolve, reject) => {
    const pairs: Array<[IDBValidKey, unknown]> = [];
    const request = database.transaction('meta', 'readonly').objectStore('meta').openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve(pairs);
        return;
      }
      pairs.push([cursor.key, cursor.value]);
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}

function countAll(database: IDBDatabase): Promise<number> {
  return new Promise((resolve, reject) => {
    const store = database.transaction('datasets', 'readonly').objectStore('datasets');
    const request = store.count();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function writeInto(
  database: IDBDatabase,
  data: { datasets: DatasetRecord[]; trades: TradeRecord[]; meta: Array<[IDBValidKey, unknown]> },
): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['datasets', 'trades', 'meta'], 'readwrite');
    const datasets = transaction.objectStore('datasets');
    const trades = transaction.objectStore('trades');
    const meta = transaction.objectStore('meta');
    for (const record of data.datasets) datasets.put(record);
    for (const record of data.trades) {
      // Sin id: el store autoincremental asigna uno nuevo.
      const { id: _id, ...rest } = record;
      trades.put(rest);
    }
    for (const [key, value] of data.meta) meta.put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/**
 * Mueve datasets, diario y preferencias desde cualquier base anterior de la app.
 * No escribe el nombre antiguo en el código: descubre las bases del origen y se
 * queda solo con las que tienen el esquema de esta aplicación.
 */
async function migrateLegacy(target: IDBDatabase): Promise<void> {
  const factory = indexedDB as IDBFactory & { databases?: () => Promise<Array<{ name?: string }>> };
  if (typeof factory.databases !== 'function') return;

  let names: Array<string | undefined>;
  try {
    names = (await factory.databases()).map((info) => info.name);
  } catch {
    return;
  }

  for (const name of names) {
    if (!name || name === DB_NAME) continue;
    let legacy: IDBDatabase | null = null;
    try {
      legacy = await openRaw(name);
      const stores = legacy.objectStoreNames;
      if (!stores.contains('datasets') || !stores.contains('trades') || !stores.contains('meta')) {
        legacy.close();
        continue;
      }
      const [datasets, trades, meta, existing] = await Promise.all([
        readAll<DatasetRecord>(legacy, 'datasets'),
        readAll<TradeRecord>(legacy, 'trades'),
        readMeta(legacy),
        countAll(target),
      ]);
      legacy.close();
      legacy = null;
      if (existing === 0) await writeInto(target, { datasets, trades, meta });
      await deleteDatabase(name);
    } catch {
      // Si la base antigua está bloqueada se deja para el siguiente arranque.
      legacy?.close();
    }
  }
}

function tx<T>(
  store:
    | 'datasets'
    | 'trades'
    | 'meta'
    | 'instruments'
    | 'm1blocks'
    | 'drawings'
    | 'coach_informes'
    | 'coach_indice',
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest,
): Promise<T> {
  return db().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(store, mode);
        const request = run(transaction.objectStore(store));
        request.onsuccess = () => resolve(request.result as T);
        request.onerror = () => reject(request.error);
      }),
  );
}

export async function saveDataset(record: DatasetRecord): Promise<void> {
  // IndexedDB clona las columnas al escribir, así que no hace falta copiarlas antes.
  await tx('datasets', 'readwrite', (s) => s.put(record));
}

export async function listDatasets(): Promise<DatasetRecord[]> {
  const all = await tx<DatasetRecord[]>('datasets', 'readonly', (s) => s.getAll());
  return all.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export async function loadDataset(symbol: string): Promise<DatasetRecord | undefined> {
  return tx<DatasetRecord | undefined>('datasets', 'readonly', (s) => s.get(symbol));
}

export async function deleteDataset(symbol: string): Promise<void> {
  await tx('datasets', 'readwrite', (s) => s.delete(symbol));
}

export async function addTrade(trade: TradeRecord): Promise<void> {
  await tx('trades', 'readwrite', (s) => s.add(trade));
}

export async function listTrades(): Promise<TradeRecord[]> {
  const all = await tx<TradeRecord[]>('trades', 'readonly', (s) => s.getAll());
  return all.sort((a, b) => a.closedAt - b.closedAt);
}

export async function saveInstrument(spec: InstrumentSpec): Promise<void> {
  await tx('instruments', 'readwrite', (s) => s.put({ ...spec, updatedAt: Date.now() }));
}

export async function loadInstrument(symbol: string): Promise<InstrumentSpec | undefined> {
  const spec = await tx<unknown>('instruments', 'readonly', (s) => s.get(symbol));
  return isInstrumentSpec(spec) ? normalizeSpec(spec) : undefined;
}

export async function saveDrawing(record: DrawingRecord): Promise<void> {
  await tx('drawings', 'readwrite', (s) => s.put(record));
}

export async function listDrawings(symbol: string): Promise<DrawingRecord[]> {
  const database = await db();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('drawings', 'readonly');
    const request = transaction.objectStore('drawings').index('symbol').getAll(symbol);
    request.onsuccess = () =>
      resolve((request.result as DrawingRecord[]).sort((a, b) => a.updatedAt - b.updatedAt));
    request.onerror = () => reject(request.error);
  });
}

export async function deleteDrawing(id: string): Promise<void> {
  await tx('drawings', 'readwrite', (s) => s.delete(id));
}

/** Guarda el informe y su entrada de índice en una sola transacción. */
export async function saveCoachInforme(record: CoachInformeRecord): Promise<void> {
  const database = await db();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(
      ['coach_informes', 'coach_indice'],
      'readwrite',
    );
    transaction.objectStore('coach_informes').put(record);
    transaction.objectStore('coach_indice').put({
      datosHash: record.datosHash,
      hash: record.hash,
    });
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function loadCoachInforme(hash: string): Promise<CoachInformeRecord | undefined> {
  return tx<CoachInformeRecord | undefined>('coach_informes', 'readonly', (s) => s.get(hash));
}

/** Informes de un dataset (o todos), del más reciente al más antiguo. */
export async function listCoachInformes(datosHash?: string): Promise<CoachInformeRecord[]> {
  const database = await db();
  const store = database.transaction('coach_informes', 'readonly').objectStore('coach_informes');
  const request = datosHash
    ? store.index('datosHash').getAll(datosHash)
    : store.getAll();
  return new Promise((resolve, reject) => {
    request.onsuccess = () =>
      resolve(
        (request.result as CoachInformeRecord[]).sort((a, b) => b.creado - a.creado),
      );
    request.onerror = () => reject(request.error);
  });
}

export async function clearTrades(): Promise<void> {
  await tx('trades', 'readwrite', (s) => s.clear());
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return tx<T | undefined>('meta', 'readonly', (s) => s.get(key));
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await tx('meta', 'readwrite', (s) => s.put(value, key));
}

/**
 * Lee y, si procede, escribe una clave de `meta` en una sola transacción.
 *
 * IndexedDB serializa las transacciones `readwrite` del mismo store: dos
 * pestañas no pueden leer el valor viejo y pisarse la una a la otra. Se
 * resuelve al completar la transacción, no solo al responder el `get`.
 */
export async function actualizarMeta<T>(
  key: string,
  decidir: (actual: T | undefined) => { valor: T; escribir: boolean },
): Promise<T> {
  const database = await db();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction('meta', 'readwrite');
    const store = transaction.objectStore('meta');
    const request = store.get(key);
    let resultado!: T;

    request.onsuccess = () => {
      try {
        const decision = decidir(request.result as T | undefined);
        resultado = decision.valor;
        if (decision.escribir) store.put(decision.valor, key);
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => resolve(resultado);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/**
 * Fase 8 — Almacenamiento de velas M1 por bloques de mes.
 *
 * Dos implementaciones del mismo contrato:
 * - `M1Store`: en memoria (tests y sesiones sin persistencia).
 * - `IndexedDbM1Store`: bloques en la base local, para no volver a descargar lo
 *   que ya está guardado al reabrir la app.
 *
 * Al guardar se **fusiona** con lo que ya hubiera en ese mes: una descarga
 * parcial nunca borra velas anteriores.
 */

import type { Bar } from './types';
import { db } from '../db';

/** Clave de un bloque mensual: "YYYY-MM". */
export type MonthKey = string;

/** Bloque de velas de un mes. */
export type MonthBlock = {
  /** Clave del mes, p. ej. "2024-11". */
  month: MonthKey;
  /** Velas del mes, ordenadas de antigua a nueva. */
  bars: Bar[];
  /** Marca de tiempo de la primera vela. */
  from: number;
  /** Marca de tiempo de la última vela. */
  to: number;
  /** Fuente de la que se obtuvieron. */
  sourceId: string;
  /** Cuándo se guardó este bloque. */
  savedAt: number;
};

/** Índice de cobertura: qué meses tienen datos guardados. */
export type CoverageIndex = {
  /** Símbolo canónico. */
  symbol: string;
  /** Temporalidad (siempre 'M1' en esta fase). */
  timeframe: 'M1';
  /** Meses con datos, ordenados de antiguo a nuevo. */
  months: MonthKey[];
  /** Marca de tiempo de la primera vela guardada (ms). */
  from: number | null;
  /** Marca de tiempo de la última vela guardada (ms). */
  to: number | null;
};

/** Lo que el feed necesita de un almacén. */
export type M1StoreLike = {
  coverage(symbol: string, timeframe: 'M1'): Promise<CoverageIndex>;
  getBars(symbol: string, timeframe: 'M1', from: number, to: number): Promise<Bar[]>;
  putBlock(symbol: string, timeframe: 'M1', block: MonthBlock): Promise<void>;
  firstTime(symbol: string, timeframe: 'M1'): Promise<number | null>;
  lastTime(symbol: string, timeframe: 'M1'): Promise<number | null>;
  clear(symbol: string, timeframe: 'M1'): Promise<void>;
  clearAll(): Promise<void>;
};

/** Convierte una marca de tiempo en ms a clave de mes "YYYY-MM". */
export function monthKeyFromTime(timeMs: number): MonthKey {
  const d = new Date(timeMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/** Convierte una clave de mes "YYYY-MM" a la marca de tiempo del primer día (ms, UTC). */
export function monthStartFromKey(key: MonthKey): number {
  const [y, m] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, 1);
}

/** Convierte una clave de mes "YYYY-MM" a la marca de tiempo del último ms del mes (ms, UTC). */
export function monthEndFromKey(key: MonthKey): number {
  const [y, m] = key.split('-').map(Number);
  return Date.UTC(y, m, 0, 23, 59, 59, 999);
}

/** Ordena las velas y recalcula los extremos del bloque. */
function normalizar(block: MonthBlock): MonthBlock {
  const bars = [...block.bars].sort((a, b) => a.time - b.time);
  return {
    month: block.month,
    bars,
    from: bars.length > 0 ? bars[0]!.time : block.from,
    to: bars.length > 0 ? bars[bars.length - 1]!.time : block.to,
    sourceId: block.sourceId,
    savedAt: block.savedAt,
  };
}

/**
 * Fusiona el bloque nuevo con el que ya hubiera en ese mes.
 * Nunca borra una vela guardada: en empate de tiempo gana la recién llegada.
 */
export function mergeMonth(existing: MonthBlock | undefined, incoming: MonthBlock): MonthBlock {
  if (!existing) return normalizar(incoming);
  const byTime = new Map<number, Bar>();
  for (const bar of existing.bars) byTime.set(bar.time, bar);
  for (const bar of incoming.bars) byTime.set(bar.time, bar);
  return normalizar({ ...incoming, bars: [...byTime.values()] });
}

/** Almacén en memoria de bloques mensuales por símbolo. */
export class M1Store implements M1StoreLike {
  private blocks = new Map<string, Map<MonthKey, MonthBlock>>();

  /** Clave compuesta símbolo+temporalidad. */
  private key(symbol: string, timeframe: string): string {
    return `${symbol}::${timeframe}`;
  }

  /** Devuelve el índice de cobertura de un símbolo. */
  async coverage(symbol: string, timeframe: 'M1'): Promise<CoverageIndex> {
    const store = this.blocks.get(this.key(symbol, timeframe));
    const months = store ? [...store.keys()].sort() : [];
    let from: number | null = null;
    let to: number | null = null;
    if (store && months.length > 0) {
      const first = store.get(months[0]!);
      const last = store.get(months[months.length - 1]!);
      if (first) from = first.from;
      if (last) to = last.to;
    }
    return { symbol, timeframe, months, from, to };
  }

  /** Guarda un bloque mensual, fusionando con lo que ya hubiera. */
  async putBlock(symbol: string, timeframe: 'M1', block: MonthBlock): Promise<void> {
    const k = this.key(symbol, timeframe);
    if (!this.blocks.has(k)) {
      this.blocks.set(k, new Map());
    }
    const store = this.blocks.get(k)!;
    store.set(block.month, mergeMonth(store.get(block.month), block));
  }

  /** Obtiene un bloque mensual. */
  getBlock(symbol: string, timeframe: 'M1', month: MonthKey): MonthBlock | undefined {
    return this.blocks.get(this.key(symbol, timeframe))?.get(month);
  }

  /** Devuelve todos los bloques de un símbolo, ordenados de antiguo a nuevo. */
  getBlocks(symbol: string, timeframe: 'M1'): MonthBlock[] {
    const store = this.blocks.get(this.key(symbol, timeframe));
    if (!store) return [];
    return [...store.keys()].sort().map((k) => store.get(k)!);
  }

  /** Devuelve todas las velas de un símbolo en un rango [from, to], ordenadas. */
  async getBars(symbol: string, timeframe: 'M1', from: number, to: number): Promise<Bar[]> {
    const result: Bar[] = [];
    for (const block of this.getBlocks(symbol, timeframe)) {
      for (const bar of block.bars) {
        if (bar.time >= from && bar.time <= to) result.push(bar);
      }
    }
    return result.sort((a, b) => a.time - b.time);
  }

  /** Primera vela guardada, o null si no hay datos. */
  async firstTime(symbol: string, timeframe: 'M1'): Promise<number | null> {
    return (await this.coverage(symbol, timeframe)).from;
  }

  /** Última vela guardada, o null si no hay datos. */
  async lastTime(symbol: string, timeframe: 'M1'): Promise<number | null> {
    return (await this.coverage(symbol, timeframe)).to;
  }

  /** Limpia todos los datos de un símbolo. */
  async clear(symbol: string, timeframe: 'M1'): Promise<void> {
    this.blocks.delete(this.key(symbol, timeframe));
  }

  /** Limpia todo el almacén. */
  async clearAll(): Promise<void> {
    this.blocks.clear();
  }
}

/* ------------------------- almacén persistente (IndexedDB) ------------------------ */

const STORE = 'm1blocks';

type BlockRecord = MonthBlock & { key: string; symbol: string; timeframe: 'M1' };

function keyOf(symbol: string, timeframe: 'M1', month: MonthKey): string {
  return `${symbol}::${timeframe}::${month}`;
}

function pedir<T>(request: IDBRequest): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error);
  });
}

/** Bloques guardados de un símbolo, ordenados de antiguo a nuevo. */
async function blocksOf(symbol: string, timeframe: 'M1'): Promise<BlockRecord[]> {
  const database = await db();
  const index = database.transaction(STORE, 'readonly').objectStore(STORE).index('symbol');
  const all = await pedir<BlockRecord[]>(index.getAll(IDBKeyRange.only(symbol)));
  return all.filter((b) => b.timeframe === timeframe).sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Almacén en IndexedDB. Cada mes es un registro, así que una vela nueva solo
 * reescribe su mes y no 25 MB.
 */
export class IndexedDbM1Store implements M1StoreLike {
  async coverage(symbol: string, timeframe: 'M1'): Promise<CoverageIndex> {
    const blocks = await blocksOf(symbol, timeframe);
    return {
      symbol,
      timeframe,
      months: blocks.map((b) => b.month),
      from: blocks.length > 0 ? blocks[0]!.from : null,
      to: blocks.length > 0 ? blocks[blocks.length - 1]!.to : null,
    };
  }

  async getBars(symbol: string, timeframe: 'M1', from: number, to: number): Promise<Bar[]> {
    const blocks = await blocksOf(symbol, timeframe);
    const result: Bar[] = [];
    for (const block of blocks) {
      if (block.to < from || block.from > to) continue;
      for (const bar of block.bars) {
        if (bar.time >= from && bar.time <= to) result.push(bar);
      }
    }
    return result.sort((a, b) => a.time - b.time);
  }

  async putBlock(symbol: string, timeframe: 'M1', block: MonthBlock): Promise<void> {
    const database = await db();
    const key = keyOf(symbol, timeframe, block.month);
    // Lectura y escritura en transacciones distintas: entre las dos no puede
    // quedar una transacción a medias por culpa de un `await`.
    const existing = await pedir<BlockRecord | undefined>(
      database.transaction(STORE, 'readonly').objectStore(STORE).get(key),
    );
    const merged = mergeMonth(existing, block);
    await pedir(
      database
        .transaction(STORE, 'readwrite')
        .objectStore(STORE)
        .put({ ...merged, key, symbol, timeframe } satisfies BlockRecord),
    );
  }

  async firstTime(symbol: string, timeframe: 'M1'): Promise<number | null> {
    return (await this.coverage(symbol, timeframe)).from;
  }

  async lastTime(symbol: string, timeframe: 'M1'): Promise<number | null> {
    return (await this.coverage(symbol, timeframe)).to;
  }

  async clear(symbol: string, timeframe: 'M1'): Promise<void> {
    const database = await db();
    const keys = (await blocksOf(symbol, timeframe)).map((b) => b.key);
    const store = database.transaction(STORE, 'readwrite').objectStore(STORE);
    for (const key of keys) store.delete(key);
    await new Promise<void>((resolve, reject) => {
      store.transaction.oncomplete = () => resolve();
      store.transaction.onerror = () => reject(store.transaction.error);
    });
  }

  async clearAll(): Promise<void> {
    const database = await db();
    const store = database.transaction(STORE, 'readwrite').objectStore(STORE);
    store.clear();
    await new Promise<void>((resolve, reject) => {
      store.transaction.oncomplete = () => resolve();
      store.transaction.onerror = () => reject(store.transaction.error);
    });
  }
}

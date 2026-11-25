/**
 * Fase 8 — Almacenamiento de velas M1 por bloques de mes.
 *
 * Guarda las velas en bloques mensuales para no reescribir 25 MB cada vez
 * que llega una vela. Mantiene un índice de cobertura para saber qué tramos
 * ya están guardados.
 */

import type { Bar } from './types';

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

/** Almacén en memoria de bloques mensuales por símbolo. */
export class M1Store {
  private blocks = new Map<string, Map<MonthKey, MonthBlock>>();

  /** Clave compuesta símbolo+temporalidad. */
  private key(symbol: string, timeframe: string): string {
    return `${symbol}::${timeframe}`;
  }

  /** Devuelve el índice de cobertura de un símbolo. */
  coverage(symbol: string, timeframe: 'M1'): CoverageIndex {
    const store = this.blocks.get(this.key(symbol, timeframe));
    const months = store ? [...store.keys()].sort() : [];
    let from: number | null = null;
    let to: number | null = null;
    if (store && months.length > 0) {
      const first = store.get(months[0]);
      const last = store.get(months[months.length - 1]);
      if (first) from = first.from;
      if (last) to = last.to;
    }
    return { symbol, timeframe, months, from, to };
  }

  /** Guarda un bloque mensual. Si ya existe, lo reemplaza. */
  putBlock(symbol: string, timeframe: 'M1', block: MonthBlock): void {
    const k = this.key(symbol, timeframe);
    if (!this.blocks.has(k)) {
      this.blocks.set(k, new Map());
    }
    this.blocks.get(k)!.set(block.month, block);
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

  /** Devuelve todas las velas de un símbolo en un rango [from, to], ordenadas de antigua a nueva. */
  getBars(symbol: string, timeframe: 'M1', from: number, to: number): Bar[] {
    const blocks = this.getBlocks(symbol, timeframe);
    const result: Bar[] = [];
    for (const block of blocks) {
      for (const bar of block.bars) {
        if (bar.time >= from && bar.time <= to) {
          result.push(bar);
        }
      }
    }
    return result.sort((a, b) => a.time - b.time);
  }

  /** Devuelve la marca de tiempo de la primera vela guardada, o null si no hay datos. */
  firstTime(symbol: string, timeframe: 'M1'): number | null {
    const blocks = this.getBlocks(symbol, timeframe);
    if (blocks.length === 0) return null;
    return blocks[0].from;
  }

  /** Devuelve la marca de tiempo de la última vela guardada, o null si no hay datos. */
  lastTime(symbol: string, timeframe: 'M1'): number | null {
    const blocks = this.getBlocks(symbol, timeframe);
    if (blocks.length === 0) return null;
    return blocks[blocks.length - 1].to;
  }

  /** Limpia todos los datos de un símbolo. */
  clear(symbol: string, timeframe: 'M1'): void {
    this.blocks.delete(this.key(symbol, timeframe));
  }

  /** Limpia todo el almacén. */
  clearAll(): void {
    this.blocks.clear();
  }
}
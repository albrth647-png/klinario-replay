/**
 * Fase 8 — Descarga de un activo completo.
 *
 * Une las piezas que antes estaban sueltas: pide la ventana de M1 que falte,
 * la guarda en el almacén mensual y devuelve un `DatasetRecord` listo para
 * `.saveDataset()`, con su fuente, su licencia y la fecha de descarga.
 *
 * Es el mismo camino para Binance, FXAbsolute y MT5: cada uno solo aporta su
 * adaptador. No escribe en la base de datos a propósito (así se prueba sin
 * IndexedDB); quien llama decide dónde guardar el registro.
 */

import type { DatasetRecord } from '../db';
import type { Bar, MarketDataSource } from './types';
import { inferInstrument } from '../instruments';
import { M1Store, monthKeyFromTime, type M1StoreLike } from './m1store';

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
/** Tope de peticiones por descarga: 400 × 1.000 velas ≈ 277 días de M1. */
const MAX_PAGES = 400;
/** Ventana por defecto: 30 días (≈43.200 velas, unos 14 MB). */
export const DEFAULT_DAYS = 30;

export type DownloadOptions = {
  source: MarketDataSource;
  /** Símbolo canónico (el del catálogo, no el del bróker). */
  symbol: string;
  /** Símbolo que se envía a la fuente al pedir velas (si difiere del canónico). */
  fetchSymbol?: string;
  /** Días hacia atrás. Por defecto 30. */
  days?: number;
  /** "Ahora" inyectable para que los tests no dependan del reloj. */
  now?: number;
  /** Almacén de bloques; por defecto uno en memoria. */
  store?: M1StoreLike;
  /** Progreso: página actual, velas acumuladas y la más antigua. */
  onProgress?: (progress: { pages: number; bars: number; oldest: number }) => void;
};

export type DownloadOutcome = {
  /** Registro listo para guardar en la biblioteca. */
  record: DatasetRecord;
  /** Peticiones hechas a la fuente. */
  pages: number;
};

/** Agrupa velas por mes y las guarda (el almacén fusiona por mes). */
async function guardarPorMes(
  store: M1StoreLike,
  symbol: string,
  bars: Bar[],
  sourceId: string,
): Promise<void> {
  const byMonth = new Map<string, Bar[]>();
  for (const bar of bars) {
    const month = monthKeyFromTime(bar.time);
    const list = byMonth.get(month);
    if (list) list.push(bar);
    else byMonth.set(month, [bar]);
  }
  for (const [month, monthBars] of byMonth) {
    const sorted = [...monthBars].sort((a, b) => a.time - b.time);
    await store.putBlock(symbol, 'M1', {
      month,
      bars: sorted,
      from: sorted[0]!.time,
      to: sorted[sorted.length - 1]!.time,
      sourceId,
      savedAt: Date.now(),
    });
  }
}

/** Convierte velas en el formato compacto de columnas que usa la app. */
function toColumns(bars: Bar[]): DatasetRecord['columns'] {
  const n = bars.length;
  const time = new Float64Array(n);
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const bar = bars[i]!;
    time[i] = bar.time;
    open[i] = bar.open;
    high[i] = bar.high;
    low[i] = bar.low;
    close[i] = bar.close;
    volume[i] = bar.volume;
  }
  return { time, open, high, low, close, volume };
}

/**
 * Descarga los últimos `days` días de M1 de un símbolo y devuelve su registro.
 * Lanza si la fuente no entrega ni una vela: es mejor fallar que guardar vacío.
 */
export async function downloadDataset(options: DownloadOptions): Promise<DownloadOutcome> {
  const { source, symbol } = options;
  const fetchSymbol = options.fetchSymbol ?? symbol;
  const days = Math.min(Math.max(options.days ?? DEFAULT_DAYS, 1), 3_650);
  const store = options.store ?? new M1Store();
  const now = options.now ?? Date.now();

  // Pedimos velas ANTERIORES a `before`; el minuto en curso se descarta solo.
  const before = Math.ceil(now / MINUTE_MS) * MINUTE_MS;
  const target = before - days * DAY_MS;
  const maxPerCall = Math.max(1, source.capabilities().maxPerCall || 1_000);
  const limit = Math.min(1_000, maxPerCall);

  const collected: Bar[] = [];
  let cursor = before;
  let pages = 0;

  while (cursor > target && pages < MAX_PAGES) {
    const bars = await source.fetchBars({ symbol: fetchSymbol, timeframe: 'M1', before: cursor, limit });
    const older = bars.filter((b) => b.time < cursor && b.time >= target);
    if (older.length === 0) break;

    older.sort((a, b) => a.time - b.time);
    await guardarPorMes(store, symbol, older, source.id);
    collected.push(...older);

    cursor = older[0]!.time;
    pages += 1;
    options.onProgress?.({ pages, bars: collected.length, oldest: cursor });
  }

  if (collected.length === 0) {
    throw new Error(`La fuente ${source.label} no devolvió velas para ${symbol}.`);
  }

  // Orden final y sin duplicados (por si la fuente repite una vela).
  const byTime = new Map<number, Bar>();
  for (const bar of collected) byTime.set(bar.time, bar);
  const bars = [...byTime.values()].sort((a, b) => a.time - b.time);

  const record: DatasetRecord = {
    symbol,
    timeframe: '1m',
    count: bars.length,
    from: bars[0]!.time,
    to: bars[bars.length - 1]!.time,
    savedAt: Date.now(),
    columns: toColumns(bars),
    source: source.label,
    timezone: 'UTC',
    assetClass: inferInstrument(symbol).assetClass,
    sourceId: source.id,
    license: source.license(),
    fetchedAt: Date.now(),
  };

  return { record, pages };
}

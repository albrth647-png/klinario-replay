/**
 * Fase 8.3 — Adaptador FXAbsolute.
 *
 * Descarga archivos binarios M1 de fxabsolute.com (CORS *, sin key).
 * Formato binario: uint32 BE (count) + N × (uint32 BE ts + 4 × float32 BE OHLC).
 * 15 instrumentos: forex, oro, índices, crypto. Sin volumen. Historia 2021-2026.
 */

import type { Bar } from './types';

const FXABSOLUTE_BASE = 'https://fxabsolute.com/data';
const MANIFEST_URL = `${FXABSOLUTE_BASE}/manifest.json`;

/** Instrumentos disponibles en FXAbsolute. */
export const FXABSOLUTE_INSTRUMENTS = [
  'AUDCAD', 'AUDUSD', 'EURGBP', 'EURJPY', 'EURUSD',
  'GBPJPY', 'GBPUSD', 'USDCAD', 'USDJPY', 'XAUUSD',
  'BTCUSD', 'SPX500', 'NAS100', 'US30', 'ETHUSD',
] as const;

export type FxAbsoluteSymbol = (typeof FXABSOLUTE_INSTRUMENTS)[number];

/** Mapa de símbolos FXAbsolute → nombre legible. */
export const FXABSOLUTE_NAMES: Record<string, string> = {
  AUDCAD: 'AUD/CAD',
  AUDUSD: 'AUD/USD',
  EURGBP: 'EUR/GBP',
  EURJPY: 'EUR/JPY',
  EURUSD: 'EUR/USD',
  GBPJPY: 'GBP/JPY',
  GBPUSD: 'GBP/USD',
  USDCAD: 'USD/CAD',
  USDJPY: 'USD/JPY',
  XAUUSD: 'XAU/USD (Oro)',
  BTCUSD: 'BTC/USD',
  SPX500: 'S&P 500',
  NAS100: 'Nasdaq 100',
  US30: 'Dow Jones 30',
  ETHUSD: 'ETH/USD',
};

/** Manifiesto: símbolo → número de barras. */
export type FxAbsoluteManifest = Record<string, number>;

/** Descarga el manifiesto de FXAbsolute. */
export async function fetchManifest(): Promise<FxAbsoluteManifest> {
  const response = await fetch(MANIFEST_URL);
  if (!response.ok) {
    throw new Error(`Error descargando manifiesto FXAbsolute: ${response.status}`);
  }
  return response.json();
}

/** Construye la URL del binario de un instrumento. */
export function buildBinaryUrl(symbol: string): string {
  return `${FXABSOLUTE_BASE}/${symbol.toUpperCase()}_M1.bin`;
}

/**
 * Parsea un ArrayBuffer binario de FXAbsolute y devuelve barras M1.
 * Formato: uint32 BE (count) + N × (uint32 BE ts + 4 × float32 BE OHLC).
 * Timestamp en segundos → convertido a milisegundos.
 */
export function parseBinary(buffer: ArrayBuffer): Bar[] {
  const view = new DataView(buffer);
  if (buffer.byteLength < 4) {
    throw new Error('Archivo binario FXAbsolute demasiado corto.');
  }

  const count = view.getUint32(0, false); // big-endian
  const expectedBytes = 4 + count * 20;
  if (buffer.byteLength < expectedBytes) {
    throw new Error(
      `Archivo binario incompleto: esperado ${expectedBytes} bytes, recibido ${buffer.byteLength}.`,
    );
  }

  const bars: Bar[] = [];
  let offset = 4;

  for (let i = 0; i < count; i++) {
    const ts = view.getUint32(offset, false); // big-endian, segundos
    const open = view.getFloat32(offset + 4, false); // big-endian
    const high = view.getFloat32(offset + 8, false);
    const low = view.getFloat32(offset + 12, false);
    const close = view.getFloat32(offset + 16, false);

    offset += 20;

    // Validar.
    if (!Number.isFinite(ts) || ts <= 0) continue;
    if (!Number.isFinite(open) || !Number.isFinite(high) ||
        !Number.isFinite(low) || !Number.isFinite(close)) continue;
    if (high < low) continue;

    bars.push({
      time: ts * 1000, // segundos → ms
      open,
      high,
      low,
      close,
      volume: 0, // FXAbsolute no incluye volumen
    });
  }

  // Ordenar por tiempo.
  bars.sort((a, b) => a.time - b.time);

  // Dedupe.
  const seen = new Set<number>();
  const unique: Bar[] = [];
  for (const bar of bars) {
    if (seen.has(bar.time)) continue;
    seen.add(bar.time);
    unique.push(bar);
  }

  return unique;
}

/**
 * Descarga y parsea un instrumento completo de FXAbsolute.
 * El archivo es ~38MB; se descarga completo y se cachea.
 *
 * @param symbol - Símbolo FXAbsolute (ej. "EURUSD")
 * @param onProgress - Callback de progreso (bytes descargados, bytes totales)
 * @returns Barras M1 ordenadas de antigua a nueva
 */
export async function downloadInstrument(
  symbol: string,
  onProgress?: (loaded: number, total: number) => void,
): Promise<Bar[]> {
  const url = buildBinaryUrl(symbol);

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Error descargando ${symbol} de FXAbsolute: ${response.status} ${response.statusText}`);
  }

  const contentLength = Number(response.headers.get('content-length') ?? 0);
  const reader = response.body?.getReader();
  if (!reader) {
    // Fallback: descargar todo de golpe.
    const buffer = await response.arrayBuffer();
    return parseBinary(buffer);
  }

  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress?.(loaded, contentLength);
  }

  // Ensamblar.
  const buffer = new Uint8Array(loaded);
  let pos = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, pos);
    pos += chunk.length;
  }

  return parseBinary(buffer.buffer);
}

/**
 * Filtra barras por rango de tiempo.
 */
export function filterByTime(bars: Bar[], fromMs: number, toMs: number): Bar[] {
  return bars.filter((b) => b.time >= fromMs && b.time <= toMs);
}

/**
 * Obtiene barras de un rango. Si no hay datos cacheados, descarga el instrumento completo.
 * Nota: en la implementación final, esto consultará el m1store (IndexedDB).
 * Por ahora, descarga siempre.
 */
export async function getBars(
  symbol: string,
  fromMs: number,
  toMs: number,
  onProgress?: (loaded: number, total: number) => void,
): Promise<Bar[]> {
  const allBars = await downloadInstrument(symbol, onProgress);
  return filterByTime(allBars, fromMs, toMs);
}

/**
 * Verifica si un símbolo es válido en FXAbsolute.
 */
export function isValidSymbol(symbol: string): boolean {
  return FXABSOLUTE_INSTRUMENTS.includes(symbol.toUpperCase() as FxAbsoluteSymbol);
}
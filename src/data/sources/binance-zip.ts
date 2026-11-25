/**
 * Fase 8.2 — Descarga de ZIP mensual de Binance Vision.
 *
 * Baja un mes completo de M1 en una sola petición (en vez de ~44 llamadas REST),
 * descomprime con `DecompressionStream('deflate-raw')` nativo (sin dependencias),
 * verifica el `.CHECKSUM` (SHA-256) y parsea el CSV interno.
 */

import type { Bar } from './types';

const VISION_BASE = 'https://data.binance.vision/data/spot/monthly/klines';

/** Resultado de una descarga de ZIP mensual. */
export type ZipDownloadResult = {
  symbol: string;
  year: number;
  month: number;
  bars: Bar[];
  checksumVerified: boolean;
};

/**
 * Construye la URL del ZIP mensual.
 * Ejemplo: https://data.binance.vision/data/spot/monthly/klines/BTCUSDT/1m/BTCUSDT-1m-2024-01.zip
 */
export function buildZipUrl(symbol: string, year: number, month: number): string {
  const mm = String(month).padStart(2, '0');
  return `${VISION_BASE}/${symbol.toUpperCase()}/1m/${symbol.toUpperCase()}-1m-${year}-${mm}.zip`;
}

/**
 * Construye la URL del CHECKSUM.
 */
export function buildChecksumUrl(symbol: string, year: number, month: number): string {
  return `${buildZipUrl(symbol, year, month)}.CHECKSUM`;
}

/**
 * Descarga un archivo como ArrayBuffer.
 */
async function fetchBuffer(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Error descargando ${url}: ${response.status} ${response.statusText}`);
  }
  return response.arrayBuffer();
}

/**
 * Extrae el primer archivo de un ZIP y devuelve sus bytes descomprimidos.
 * Implementación mínima: busca el local file header (0x04034b50), lee el
 * nombre y los tamaños, y descomprime con DecompressionStream('deflate-raw').
 */
async function extractFirstFile(zipBuffer: ArrayBuffer): Promise<ArrayBuffer> {
  const view = new DataView(zipBuffer);
  const bytes = new Uint8Array(zipBuffer);

  // Buscar el local file header (signature 0x04034b50).
  let offset = 0;
  while (offset < bytes.length - 4) {
    if (
      bytes[offset] === 0x50 &&
      bytes[offset + 1] === 0x4b &&
      bytes[offset + 2] === 0x03 &&
      bytes[offset + 3] === 0x04
    ) {
      break;
    }
    offset++;
  }

  if (offset >= bytes.length - 4) {
    throw new Error('No se encontró el local file header en el ZIP.');
  }

  // Parsear el local file header.
  const compressionMethod = view.getUint16(offset + 8, true);
  const compressedSize = view.getUint32(offset + 18, true);
  const fileNameLength = view.getUint16(offset + 26, true);
  const extraFieldLength = view.getUint16(offset + 28, true);

  if (compressionMethod !== 8) {
    throw new Error(`Método de compresión no soportado: ${compressionMethod} (se esperaba 8 = deflate).`);
  }

  const dataOffset = offset + 30 + fileNameLength + extraFieldLength;
  const compressedData = zipBuffer.slice(dataOffset, dataOffset + compressedSize);

  // Descomprimir con DecompressionStream('deflate-raw').
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(new Uint8Array(compressedData));
  writer.close();

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    totalLength += value.length;
  }

  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const chunk of chunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }

  return result.buffer;
}

/**
 * Parsea el CSV de Binance Vision y devuelve barras M1.
 * Formato: open_time,open,high,low,close,volume,close_time,...
 */
function parseBinanceCsv(text: string): Bar[] {
  const lines = text.split(/\r?\n/);
  const bars: Bar[] = [];

  for (const line of lines) {
    if (!line.trim()) continue;
    const cells = line.split(',');
    if (cells.length < 6) continue;
    // Saltar cabecera.
    if (cells[0] === 'open_time') continue;

    const time = Number(cells[0]);
    const open = Number(cells[1]);
    const high = Number(cells[2]);
    const low = Number(cells[3]);
    const close = Number(cells[4]);
    const volume = Number(cells[5]);

    if (!Number.isFinite(time) || !Number.isFinite(open) || !Number.isFinite(high) ||
        !Number.isFinite(low) || !Number.isFinite(close)) {
      continue;
    }

    bars.push({ time, open, high, low, close, volume: Number.isFinite(volume) ? volume : 0 });
  }

  // Ordenar por tiempo (por si acaso).
  bars.sort((a, b) => a.time - b.time);

  // Dedupe por time.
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
 * Verifica el CHECKSUM SHA-256 del ZIP descargado.
 */
async function verifyChecksum(zipBuffer: ArrayBuffer, expectedHash: string): Promise<boolean> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', zipBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  return hashHex.toLowerCase() === expectedHash.toLowerCase().trim();
}

/**
 * Descarga y parsea un mes completo de M1 desde Binance Vision.
 *
 * @param symbol - Símbolo Binance (ej. "BTCUSDT")
 * @param year - Año (ej. 2024)
 * @param month - Mes (1-12)
 * @param verifyChecksumFlag - Si true, verifica el SHA-256 (default true)
 * @returns Barras M1 del mes, ordenadas de antigua a nueva
 */
export async function downloadMonthlyZip(
  symbol: string,
  year: number,
  month: number,
  verifyChecksumFlag = true,
): Promise<ZipDownloadResult> {
  const zipUrl = buildZipUrl(symbol, year, month);

  // Descargar ZIP.
  const zipBuffer = await fetchBuffer(zipUrl);

  // Verificar checksum si se solicita. Si el .CHECKSUM no se puede descargar
  // (sin red, 404) se avisa y se sigue; si se descarga y NO coincide, el
  // archivo se rechaza: puede ser una descarga corrupta.
  let checksumVerified = false;
  if (verifyChecksumFlag) {
    let expectedHash: string | null = null;
    try {
      const checksumUrl = buildChecksumUrl(symbol, year, month);
      const response = await fetch(checksumUrl);
      if (response.ok) {
        // El archivo CHECKSUM contiene: "HASH  filename" o solo "HASH".
        const checksumText = await response.text();
        expectedHash = checksumText.trim().split(/\s+/)[0] ?? null;
      }
    } catch (error) {
      console.warn(`No se pudo descargar el CHECKSUM de ${symbol} ${year}-${month}:`, error);
    }

    if (expectedHash) {
      checksumVerified = await verifyChecksum(zipBuffer, expectedHash);
      if (!checksumVerified) {
        throw new Error(
          `CHECKSUM no coincide para ${symbol} ${year}-${month}: descarga corrupta, se rechaza.`,
        );
      }
    }
  }

  // Extraer y descomprimir.
  const csvBuffer = await extractFirstFile(zipBuffer);
  const csvText = new TextDecoder().decode(csvBuffer);

  // Parsear CSV.
  const bars = parseBinanceCsv(csvText);

  return {
    symbol: symbol.toUpperCase(),
    year,
    month,
    bars,
    checksumVerified,
  };
}

/**
 * Descarga múltiples meses consecutivos y los fusiona.
 *
 * @param symbol - Símbolo Binance
 * @param fromYear - Año inicial
 * @param fromMonth - Mes inicial (1-12)
 * @param toYear - Año final
 * @param toMonth - Mes final (1-12)
 * @returns Todas las barras fusionadas, ordenadas de antigua a nueva, sin duplicados
 */
export async function downloadRange(
  symbol: string,
  fromYear: number,
  fromMonth: number,
  toYear: number,
  toMonth: number,
  onProgress?: (current: number, total: number, month: string) => void,
): Promise<Bar[]> {
  const months: { year: number; month: number }[] = [];
  let y = fromYear;
  let m = fromMonth;
  while (y < toYear || (y === toYear && m <= toMonth)) {
    months.push({ year: y, month: m });
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }

  const total = months.length;
  const allBars: Bar[] = [];
  const seen = new Set<number>();

  for (let i = 0; i < months.length; i++) {
    const { year, month } = months[i];
    const mm = String(month).padStart(2, '0');
    onProgress?.(i + 1, total, `${year}-${mm}`);

    try {
      const result = await downloadMonthlyZip(symbol, year, month);
      for (const bar of result.bars) {
        if (seen.has(bar.time)) continue;
        seen.add(bar.time);
        allBars.push(bar);
      }
    } catch (error) {
      console.warn(`Error descargando ${symbol} ${year}-${mm}:`, error);
    }

    // Pequeña pausa entre descargas para no saturar.
    if (i < months.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  allBars.sort((a, b) => a.time - b.time);
  return allBars;
}
export type Bar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

/** Columnas compactas: 1 millón de velas en IndexedDB sin inflar el almacenamiento. */
export type Columns = {
  time: Float64Array;
  open: Float64Array;
  high: Float64Array;
  low: Float64Array;
  close: Float64Array;
  volume: Float64Array;
};

export type Quality = {
  /** Saltos mayores que la temporalidad típica (solo series intradía). */
  gaps: number;
  /** Velas repetidas con la misma marca de tiempo. */
  duplicates: number;
  /** Velas con OHLC imposible (máximo menor que mínimo, etc.). */
  invalid: number;
  /** El archivo no venía ordenado por fecha. */
  outOfOrder: boolean;
  /** Líneas descartadas por no poder leer fecha o precios. */
  skipped: number;
};

export type CsvMeta = {
  delimiter: string;
  hasHeader: boolean;
  /** MT5, TradingView, Binance o CSV genérico. */
  source: string;
  /** Qué zona declara el archivo; sin zona se interpreta como UTC. */
  timezone: string;
};

export type Parsed = {
  symbol: string;
  timeframe: string;
  count: number;
  from: number;
  to: number;
  columns: Columns;
  quality: Quality;
  meta: CsvMeta;
};

const TF_SUFFIX = /_(M1|M2|M3|M4|M5|M6|M10|M12|M15|M20|M30|H1|H2|H3|H4|H6|H8|H12|D1|W1)$/i;

/** Quita extensiones: `.csv`, `.txt`, `.gz` (los históricos suelen venir comprimidos). */
function stripExtension(name: string): string {
  return name
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop()!
    .replace(/\.gz$/i, '')
    .replace(/\.(csv|txt|tsv)$/i, '');
}

export function symbolFromName(name: string): string {
  const base = stripExtension(name);
  return base
    .replace(TF_SUFFIX, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Sufijo del nombre de archivo → temporalidad de la app.
 * MT5 nombra `EURUSD_H1` y `EURUSD_M15`; la app usa `1h` y `15m`. Sin esta
 * traducción, `h1` no existe en la tabla de temporalidades y el archivo se
 * trataba como M1, ofreciendo escalas que el propio archivo no tiene.
 */
function sufijoATemporalidad(sufijo: string): string {
  const m = /^([MHDW])(\d+)$/i.exec(sufijo);
  if (!m) return '';
  const n = Number(m[2]);
  const unidad = m[1].toUpperCase();
  if (unidad === 'W') return '1w';
  if (unidad === 'D') return '1d';
  const letra = unidad === 'M' ? 'm' : 'h';
  return `${n}${letra}`;
}

export function timeframeFromName(name: string): string {
  const m = stripExtension(name).match(TF_SUFFIX);
  return m ? sufijoATemporalidad(m[1]) : '';
}

const TF_SECONDS: Array<[string, number]> = [
  ['1m', 60],
  ['3m', 180],
  ['5m', 300],
  ['10m', 600],
  ['15m', 900],
  ['30m', 1800],
  ['45m', 2700],
  ['1h', 3600],
  ['2h', 7200],
  ['3h', 10800],
  ['4h', 14400],
  ['6h', 21600],
  ['8h', 28800],
  ['12h', 43200],
  ['1d', 86400],
  ['1w', 604800],
  ['1M', 2629746],
];

/** Temporalidad deducida de la separación típica entre velas (mediana, robusta a huecos). */
export function inferTimeframe(columns: Columns): string {
  const n = columns.time.length;
  if (n < 3) return '1m';
  const step = Math.max(1, Math.floor((n - 1) / 4000));
  const deltas: number[] = [];
  for (let i = step; i < n; i += step) {
    const d = (columns.time[i] - columns.time[i - step]) / 1000 / step;
    if (d > 0) deltas.push(d);
  }
  if (deltas.length === 0) return '1m';
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  let best = TF_SECONDS[0];
  let bestGap = Infinity;
  for (const entry of TF_SECONDS) {
    const gap = Math.abs(Math.log(entry[1] / median));
    if (gap < bestGap) {
      bestGap = gap;
      best = entry;
    }
  }
  return best[0];
}

export function detectSeparator(header: string): string {
  const candidates = [';', ',', '\t', '|'];
  let best = ';';
  let bestCount = 0;
  for (const sep of candidates) {
    const n = header.split(sep).length - 1;
    if (n > bestCount) {
      best = sep;
      bestCount = n;
    }
  }
  return best;
}

function normalise(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Números con coma decimal, espacios finos y separador de miles. */
export function parseNumber(raw: string): number {
  const text = raw.trim().replace(/[\s\u00a0']/g, '');
  if (!text) return NaN;
  let value = text;
  const hasComma = value.includes(',');
  const hasDot = value.includes('.');
  if (hasComma && hasDot) {
    value = value.lastIndexOf(',') > value.lastIndexOf('.')
      ? value.replace(/\./g, '').replace(',', '.')
      : value.replace(/,/g, '');
  } else if (hasComma) {
    value = value.replace(/,/g, '.');
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Fechas de MT5 (`2024.11.24 10:00`), ISO, `24.11.2024`, epoch en s o ms.
 * Si la fecha trae zona (`Z` o `+02:00`), se respeta; si no, se interpreta como UTC.
 */
export function parseTime(raw: string): number {
  const text = raw.trim().replace(/\u00a0/g, ' ');
  if (!text) return NaN;
  if (/^\d{10}$/.test(text)) return Number(text) * 1000;
  if (/^\d{13}$/.test(text)) return Number(text);

  let body = text;
  let offsetMinutes = 0;
  const zone = text.match(/(Z|[+-]\d{2}:?\d{2})$/i);
  if (zone?.index !== undefined) {
    body = text.slice(0, zone.index).trim();
    const value = zone[1];
    if (value.toUpperCase() !== 'Z') {
      const sign = value.startsWith('-') ? -1 : 1;
      const digits = value.replace(':', '');
      offsetMinutes = sign * (Number(digits.slice(1, 3)) * 60 + Number(digits.slice(3, 5)));
    }
  }

  let m = body.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) - offsetMinutes * 60_000;
  }
  m = body.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    return Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) - offsetMinutes * 60_000;
  }
  const parsed = Date.parse(body);
  return Number.isFinite(parsed) ? parsed - offsetMinutes * 60_000 : NaN;
}

/** Qué zona declara el archivo, sin adivinarla: si no hay, se asume UTC. */
function describeZone(sample: string): string {
  const text = sample.trim();
  if (/^\d{10}(\d{3})?$/.test(text)) return 'epoch (UTC)';
  if (/z$/i.test(text)) return 'UTC';
  const offset = text.match(/([+-]\d{2}:?\d{2})$/);
  if (offset) return `UTC${offset[1]}`;
  return 'sin zona (UTC asumido)';
}

/** Proveedor probable, deducido de la cabecera. */
function detectSource(cells: string[]): string {
  const names = cells.map(normalise);
  if (names.some((name) => name.startsWith('date')) && names.includes('time')) return 'MT5';
  if (names.includes('opentime')) return 'Binance';
  if (names[0] === 'time' && names.includes('volume')) return 'TradingView';
  return 'CSV';
}

/** Saltos en la serie. En diario o superior no cuentan los fines de semana. */
function countGaps(columns: Columns): number {
  const n = columns.time.length;
  if (n < 10) return 0;
  const deltas: number[] = [];
  for (let i = 1; i < n; i++) {
    const d = columns.time[i] - columns.time[i - 1];
    if (d > 0) deltas.push(d);
  }
  if (deltas.length === 0) return 0;
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  if (median >= 86_400_000) return 0;
  let gaps = 0;
  for (let i = 1; i < n; i++) {
    if (columns.time[i] - columns.time[i - 1] > median * 1.5) gaps++;
  }
  return gaps;
}

type Layout = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  dateColumn?: number;
  timeColumn?: number;
};

function mapHeader(cells: string[]): Layout | null {
  const names = cells.map(normalise);
  const find = (...keys: string[]): number =>
    names.findIndex((name) => keys.some((key) => name === key || name.startsWith(key)));

  let date = find('date', 'fecha', 'datetime', 'fechahora', 'timestamp', 'epoch', 'ts');
  const clockColumn = find('time', 'hora');
  // Formatos tipo `time,open,high,low,close` (epoch completo): `time` es la fecha, no la hora.
  if (date < 0 && clockColumn >= 0) date = clockColumn;
  const open = find('open', 'apertura');
  const high = find('high', 'maximo', 'max');
  const low = find('low', 'minimo', 'min');
  const close = find('close', 'cierre', 'last');
  if (open < 0 || high < 0 || low < 0 || close < 0 || date < 0) return null;

  return {
    time: -1,
    open,
    high,
    low,
    close,
    volume: find('volume', 'volumen', 'tickvol', 'vol', 'realvolume'),
    dateColumn: date,
    timeColumn: clockColumn >= 0 && clockColumn !== date ? clockColumn : undefined,
  };
}

/** Carga un CSV de velas y devuelve columnas tipadas ordenadas por tiempo. */
export function parseCsv(text: string, filename: string): Parsed {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/);
  let first = 0;
  while (first < lines.length && !lines[first].trim()) first++;
  if (first >= lines.length) throw new Error('El archivo está vacío.');
  const header = lines[first];
  const sep = detectSeparator(header);
  const headerCells = header.split(sep);

  const headerLayout = mapHeader(headerCells);
  let layout = headerLayout;
  const hasHeader = headerLayout !== null;
  let startLine = first + 1;
  if (!layout) {
    // Sin cabecera: se asume Date;Open;High;Low;Close;Volume
    if (!Number.isNaN(parseTime(headerCells[0] ?? ''))) {
      layout = { time: -1, open: 1, high: 2, low: 3, close: 4, volume: 5 };
      startLine = first;
    } else {
      throw new Error('No encuentro las columnas Open/High/Low/Close ni una fecha válida.');
    }
  }

  let skipped = 0;
  let invalid = 0;
  let zoneSample = '';
  const times: number[] = [];
  const opens: number[] = [];
  const highs: number[] = [];
  const lows: number[] = [];
  const closes: number[] = [];
  const volumes: number[] = [];

  for (let i = startLine; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.trim().length === 0) continue;
    const cells = line.split(sep);
    if (cells.length < 5) {
      skipped++;
      continue;
    }

    let stamp: number;
    if (layout.dateColumn !== undefined) {
      const dateText = cells[layout.dateColumn] ?? '';
      stamp = parseTime(dateText);
      if (layout.timeColumn !== undefined && !/\d{1,2}:\d{2}/.test(dateText)) {
        stamp = parseTime(`${dateText.split(' ')[0]} ${cells[layout.timeColumn] ?? '00:00'}`);
      }
    } else {
      stamp = parseTime(cells[0] ?? '');
    }

    const o = parseNumber(cells[layout.open] ?? '');
    const h = parseNumber(cells[layout.high] ?? '');
    const l = parseNumber(cells[layout.low] ?? '');
    const c = parseNumber(cells[layout.close] ?? '');
    if (!Number.isFinite(stamp) || !Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(c)) {
      skipped++;
      continue;
    }
    if (!zoneSample) {
      zoneSample = (layout.dateColumn !== undefined ? cells[layout.dateColumn] : cells[0]) ?? '';
    }
    // Vela imposible: el máximo no puede ser menor que el mínimo ni quedar por dentro.
    if (h < l || h < Math.max(o, c) || l > Math.min(o, c)) invalid++;

    times.push(stamp);
    opens.push(o);
    highs.push(h);
    lows.push(l);
    closes.push(c);
    volumes.push(layout.volume >= 0 ? parseNumber(cells[layout.volume] ?? '') || 0 : 0);

    if (times.length > 20_000_000) throw new Error('El archivo es demasiado grande.');
  }

  if (times.length === 0) throw new Error('No hay velas válidas en el archivo.');

  // Orden ascendente por tiempo y sin duplicados.
  const order = new Array<number>(times.length);
  for (let i = 0; i < order.length; i++) order[i] = i;
  let sorted = true;
  for (let i = 1; i < times.length; i++) {
    if (times[i] < times[i - 1]) {
      sorted = false;
      break;
    }
  }
  if (!sorted) order.sort((a, b) => times[a] - times[b]);

  const n = times.length;
  const columns: Columns = {
    time: new Float64Array(n),
    open: new Float64Array(n),
    high: new Float64Array(n),
    low: new Float64Array(n),
    close: new Float64Array(n),
    volume: new Float64Array(n),
  };

  let kept = 0;
  let last = -Infinity;
  for (let k = 0; k < n; k++) {
    const i = order[k];
    const t = times[i];
    if (t === last) continue;
    last = t;
    columns.time[kept] = t;
    columns.open[kept] = opens[i];
    columns.high[kept] = highs[i];
    columns.low[kept] = lows[i];
    columns.close[kept] = closes[i];
    columns.volume[kept] = volumes[i];
    kept++;
  }

  const trimmed: Columns = {
    time: columns.time.subarray(0, kept),
    open: columns.open.subarray(0, kept),
    high: columns.high.subarray(0, kept),
    low: columns.low.subarray(0, kept),
    close: columns.close.subarray(0, kept),
    volume: columns.volume.subarray(0, kept),
  };

  return {
    symbol: symbolFromName(filename),
    timeframe: timeframeFromName(filename) || inferTimeframe(trimmed),
    count: kept,
    from: trimmed.time[0],
    to: trimmed.time[kept - 1],
    columns: trimmed,
    quality: {
      gaps: countGaps(trimmed),
      duplicates: times.length - kept,
      invalid,
      outOfOrder: !sorted,
      skipped,
    },
    meta: {
      delimiter: sep === '\t' ? 'tabulador' : sep,
      hasHeader,
      source: hasHeader ? detectSource(headerCells) : 'CSV',
      timezone: describeZone(zoneSample),
    },
  };
}

export function toBars(columns: Columns): Bar[] {
  const n = columns.time.length;
  const bars: Bar[] = new Array(n);
  for (let i = 0; i < n; i++) {
    bars[i] = {
      time: columns.time[i],
      open: columns.open[i],
      high: columns.high[i],
      low: columns.low[i],
      close: columns.close[i],
      volume: columns.volume[i],
    };
  }
  return bars;
}

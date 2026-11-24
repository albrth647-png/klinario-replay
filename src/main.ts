import { ChartWidget } from '@tradecanvas/chart/widget';
import { es } from '@tradecanvas/chart/widget/locales';
import { PaperExecutionAdapter } from '@tradecanvas/chart';
import type { FillEvent, OHLCBar, SymbolInfo, TimeFrame, TradingPosition } from '@tradecanvas/chart';
import { toBars, type Parsed, type Quality } from './data/csv';
import * as store from './data/db';
import type { CorporateAction, TradeRecord } from './data/db';
import { applyCorporateActions } from './data/corporate';
import { computeStats, formatDate, formatMoney, formatPrice, formatSigned } from './app/journal';
import {
  applyCosts,
  assetClassLabel,
  hasCosts,
  inferInstrument,
  normalizeSpec,
  sessionLabel,
  type InstrumentSession,
  type InstrumentSpec,
} from './data/instruments';
import './styles.css';

const el = {
  chart: document.getElementById('chart') as HTMLElement,
  empty: document.getElementById('empty') as HTMLElement,
  sym: document.getElementById('sym') as HTMLElement,
  sub: document.getElementById('sub') as HTMLElement,
  file: document.getElementById('file') as HTMLInputElement,
  pick: document.getElementById('btnPick') as HTMLButtonElement,
  importBtn: document.getElementById('btnImport') as HTMLButtonElement,
  replay: document.getElementById('btnReplay') as HTMLButtonElement,
  ops: document.getElementById('btnOps') as HTMLButtonElement,
  opsBadge: document.getElementById('opsBadge') as HTMLElement,
  sheet: document.getElementById('ops') as HTMLDialogElement,
  sheetClose: document.getElementById('opsClose') as HTMLButtonElement,
  stats: document.getElementById('stats') as HTMLElement,
  capitalChips: document.getElementById('capitalChips') as HTMLElement,
  instrument: document.getElementById('instrument') as HTMLElement,
  tradeList: document.getElementById('tradeList') as HTMLElement,
  exportBtn: document.getElementById('btnExport') as HTMLButtonElement,
  wipe: document.getElementById('btnWipe') as HTMLButtonElement,
  libBtn: document.getElementById('btnLib') as HTMLButtonElement,
  lib: document.getElementById('lib') as HTMLDialogElement,
  libClose: document.getElementById('libClose') as HTMLButtonElement,
  libList: document.getElementById('libList') as HTMLElement,
  corporate: document.getElementById('corporate') as HTMLElement,
  libNote: document.getElementById('libNote') as HTMLElement,
  libImport: document.getElementById('libImport') as HTMLButtonElement,
  libWipe: document.getElementById('libWipe') as HTMLButtonElement,
  progress: document.getElementById('progress') as HTMLElement,
  progressText: document.getElementById('progressText') as HTMLElement,
  toast: document.getElementById('toast') as HTMLElement,
};

let widget: ChartWidget | null = null;
let paper: PaperExecutionAdapter | null = null;
let dataset: store.DatasetRecord | null = null;
let bars: OHLCBar[] = [];
let visibleFrom = 0;
let markPrice = 0;
let lastJournalPaint = 0;
/** Ficha del activo abierto. Neutra hasta que se edite (fase 2 en adelante). */
let instrument: InstrumentSpec | null = null;
/** Moneda de la cuenta (cartera). Por defecto USD. */
let accountCurrency = 'USD';
/** Tipos de cambio a la moneda de la cuenta. */
const fxRates: Record<string, number> = {};
/** Ajustes corporativos que se aplicarán al próximo archivo importado. */
let pendingCorporate: CorporateAction[] = [];

/** Capitales iniciales que ofrece el diario. */
const CAPITALS = [50, 100, 200, 500, 1_000, 5_000, 10_000] as const;
let capital = 1_000;

type OpenPosition = { id: string; entry: number; sl?: number; tp?: number; quantity: number; side: 'buy' | 'sell'; openedAt: number; mfe: number; mae: number };

/** Posiciones vivas por id: el gráfico puede tener más de una abierta a la vez. */
const openPositions = new Map<string, OpenPosition>();
/** Ids ya anotados, para no duplicar si llega un segundo fill del mismo cierre. */
const loggedPositions = new Set<string>();

function fxRateToAccount(currency?: string): number {
  if (!currency || currency === accountCurrency) return 1;
  const rate = fxRates[currency];
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : 1;
}

function toast(message: string): void {
  el.toast.textContent = message;
  el.toast.classList.add('on');
  window.clearTimeout((toast as unknown as { t?: number }).t);
  (toast as unknown as { t?: number }).t = window.setTimeout(() => el.toast.classList.remove('on'), 2600);
}

function showProgress(text: string): void {
  el.progressText.textContent = text;
  el.progress.hidden = false;
}

function hideProgress(): void {
  el.progress.hidden = true;
}

/* ---------------------------------- datos --------------------------------- */

const worker = new Worker(new URL('./data/parse.worker.ts', import.meta.url), { type: 'module' });
let jobId = 0;
const jobs = new Map<number, { resolve: (v: Parsed) => void; reject: (e: Error) => void }>();

worker.onmessage = (event: MessageEvent<{ id: number; ok: boolean; parsed?: Parsed; error?: string }>) => {
  const job = jobs.get(event.data.id);
  if (!job) return;
  jobs.delete(event.data.id);
  if (event.data.ok && event.data.parsed) job.resolve(event.data.parsed);
  else job.reject(new Error(event.data.error ?? 'No se pudo leer el CSV'));
};

function qualityNote(quality: Quality): string {
  const parts: string[] = [];
  if (quality.gaps > 0) parts.push(`${quality.gaps} hueco${quality.gaps === 1 ? '' : 's'}`);
  if (quality.duplicates > 0) parts.push(`${quality.duplicates} duplicado${quality.duplicates === 1 ? '' : 's'}`);
  if (quality.invalid > 0) parts.push(`${quality.invalid} vela${quality.invalid === 1 ? '' : 's'} inválida${quality.invalid === 1 ? '' : 's'}`);
  if (quality.outOfOrder) parts.push('fechas desordenadas');
  return parts.length ? ` · ${parts.join(', ')}` : ' · sin incidencias';
}

function parseFile(file: File): Promise<Parsed> {
  return file.arrayBuffer().then(
    (buffer) =>
      new Promise<Parsed>((resolve, reject) => {
        const id = ++jobId;
        jobs.set(id, { resolve, reject });
        worker.postMessage({ id, buffer, name: file.name }, [buffer]);
      }),
  );
}

async function importFiles(files: FileList): Promise<void> {
  const list = Array.from(files);
  if (list.length === 0) return;
  const total = list.length;
  let saved = 0;
  let largest: string | null = null;
  let largestCount = 0;
  let importedSource = '';
  const importedQuality: Parsed['quality'][] = [];
  const failures: string[] = [];
  try {
    for (let i = 0; i < total; i++) {
      const file = list[i];
      const label = total > 1 ? ` (${i + 1}/${total})` : '';
      showProgress(`Leyendo ${file.name}${label}…`);
      let parsed: Parsed;
      const actions = saved === 0 && pendingCorporate.length > 0 ? pendingCorporate : [];
      try {
        parsed = await parseFile(file);
        if (actions.length > 0) parsed = applyCorporateActions(parsed, actions);
      } catch (error) {
        failures.push(`${file.name}: ${error instanceof Error ? error.message : 'error'}`);
        continue;
      }
      showProgress(`Guardando ${parsed.symbol} · ${parsed.count.toLocaleString('es-ES')} velas${label}…`);
      const record: store.DatasetRecord = {
        symbol: parsed.symbol,
        timeframe: parsed.timeframe,
        count: parsed.count,
        from: parsed.from,
        to: parsed.to,
        savedAt: Date.now(),
        columns: parsed.columns,
        quality: parsed.quality,
        source: parsed.meta.source,
        timezone: parsed.meta.timezone,
        assetClass: inferInstrument(parsed.symbol).assetClass,
        adjustments: actions.length > 0 ? actions : undefined,
      };
      await store.saveDataset(record);
      saved++;
      if (actions.length > 0) {
        pendingCorporate = [];
        await store.setMeta('pendingCorporate', []);
      }
      importedQuality.push(parsed.quality);
      importedSource = importedSource ? importedSource : parsed.meta.source;
      if (record.count > largestCount) {
        largestCount = record.count;
        largest = record.symbol;
      }
      // Deja respirar a la interfaz entre archivos grandes.
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }

    if (saved === 0) {
      throw new Error(failures[0] ?? 'No hay datos que guardar.');
    }
    const current = await store.getMeta<string>('active');
    if (!current && largest) await store.setMeta('active', largest);
    hideProgress();
    const issues = importedQuality.reduce(
      (sum, q) => sum + (q.gaps > 0 ? 1 : 0) + (q.duplicates > 0 ? 1 : 0) + (q.invalid > 0 ? 1 : 0),
      0,
    );
    if (failures.length > 0) {
      toast(`${saved} de ${total} archivos importados. Falló: ${failures[0]}`);
    } else if (total === 1) {
      const q = importedQuality[0];
      toast(`${largestCount.toLocaleString('es-ES')} velas · ${importedSource}${q ? qualityNote(q) : ''}`);
    } else {
      toast(`${saved} activos guardados${issues > 0 ? ` · ${issues} avisos de calidad` : ''}`);
    }
    window.setTimeout(() => window.location.reload(), failures.length > 0 ? 2500 : 600);
  } catch (error) {
    hideProgress();
    toast(error instanceof Error ? error.message : 'Error al importar');
  }
}

/* --------------------------------- gráfico -------------------------------- */

const TF_MINUTES: Record<string, number> = {
  '1m': 1,
  '3m': 3,
  '5m': 5,
  '10m': 10,
  '15m': 15,
  '30m': 30,
  '45m': 45,
  '1h': 60,
  '2h': 120,
  '3h': 180,
  '4h': 240,
  '6h': 360,
  '8h': 480,
  '12h': 720,
  '1d': 1440,
  '1w': 10_080,
  '1M': 43_200,
};

/** De la más fina a la más gruesa; se recortan las que quedan por debajo de la base. */
const ALL_TIMEFRAMES = [
  '1m',
  '3m',
  '5m',
  '10m',
  '15m',
  '30m',
  '45m',
  '1h',
  '2h',
  '3h',
  '4h',
  '6h',
  '8h',
  '12h',
  '1d',
  '1w',
  '1M',
] as const;

const TF_UNITS: Record<string, string> = { m: 'M', h: 'H', d: 'D', w: 'W', M: 'MO' };

/** `1m` → `M1`, `1h` → `H1`, `1M` → `MO1` (para que no se confunda con «1 millón»). */
function tfLabel(tf: string): string {
  const match = tf.match(/^(\d+)([mhdwM])$/);
  if (!match) return tf.toUpperCase();
  return `${TF_UNITS[match[2]] ?? match[2].toUpperCase()}${match[1]}`;
}

async function createChart(record: store.DatasetRecord): Promise<void> {
  dataset = record;
  bars = toBars(record.columns);

  // Ficha del activo: primero la guardada; si no hay, se infiere y se persiste.
  const inferred = inferInstrument(record.symbol);
  const saved = await store.loadInstrument(record.symbol);
  if (saved) {
    instrument = saved;
  } else {
    instrument = inferred;
    await store.saveInstrument(inferred);
  }
  const spec = instrument!;
  const info: SymbolInfo = {
    symbol: record.symbol,
    description: record.symbol,
    type: 'forex',
    pricePrecision: 2,
    currency: spec.currency || 'USD',
    timeZone: spec.timezone,
    sessions: spec.sessions as SymbolInfo['sessions'],
  };

  el.sym.textContent = record.symbol;
  el.sub.textContent = `${record.count.toLocaleString('es-ES')} velas ${tfLabel(record.timeframe)} · ${new Date(record.from).toLocaleDateString('es-ES')} → ${new Date(record.to).toLocaleDateString('es-ES')}`;
  el.empty.hidden = true;

  // La base es la temporalidad real del archivo; arriba de ella se remuestrea.
  const baseTf = (TF_MINUTES[record.timeframe] ? record.timeframe : '1m') as TimeFrame;
  const baseMinutes = TF_MINUTES[baseTf];
  const timeframes = ALL_TIMEFRAMES.filter((tf) => TF_MINUTES[tf] >= baseMinutes);

  widget = new ChartWidget(el.chart, {
    symbol: record.symbol,
    timeframe: baseTf,
    theme: 'dark',
    locale: 'es',
    messages: es,
    trading: true,
    resampleTimeframes: true,
    customTimeframes: false,
    timeframes: [...timeframes],
    symbols: [info],
    features: {
      // Nada automático: sin fibs automáticos, sin niveles, sin indicadores añadidos solos.
      autoFib: false,
      symbolSearch: false,
      'toolbar.symbol': false,
    },
  });

  widget.setData(bars);
  widget.getChart().setSymbolInfo(info);

  const last = bars[bars.length - 1];
  const from = bars[Math.max(0, bars.length - 460)].time;
  const stepMs = baseMinutes * 60_000;
  requestAnimationFrame(() => {
    const chart = widget?.getChart();
    if (!chart) return;
    chart.setVisibleRange(from, last.time + stepMs);
  });

  markPrice = last.close;
  paper = new PaperExecutionAdapter({ markPrice: last.close });
  widget.getChart().connectExecution(paper, { brackets: 'place' });
  paper.setMarkPrice(last.close, last.time);

  paper.on<FillEvent>('fill', (event) => {
    void onFill(event.data);
  });
  paper.on<TradingPosition[]>('positions', (event) => {
    for (const live of event.data) {
      const tracked = openPositions.get(live.id);
      if (!tracked) continue;
      tracked.sl = live.stopLoss;
      tracked.tp = live.takeProfit;
    }
    if (el.sheet.open) void renderJournal();
  });

  const chart = widget.getChart();
  (window as unknown as Record<string, unknown>).__fxr = { widget, chart, paper, bars, store };
  chart.on('visibleRangeChange', (payload: unknown) => {
    const p = payload as { from?: number; to?: number; fromTime?: number };
    const value = p?.from ?? p?.fromTime;
    if (typeof value === 'number' && Number.isFinite(value)) visibleFrom = value;
  });

  // El precio que marca el replay: lo usan la P&L de las abiertas y el equity del diario.
  chart.on('replayStep', (payload: unknown) => {
    const p = payload as { barIndex?: number };
    const data = chart.getData();
    const bar = typeof p?.barIndex === 'number' ? data[p.barIndex] : data[data.length - 1];
    if (bar) markPrice = bar.close;
    // Excursiones máximas (MFE/MAE) por posición abierta.
    if (markPrice && openPositions.size > 0) {
      const multiplier = instrument?.multiplier ?? 1;
      for (const pos of openPositions.values()) {
        const qty = pos.quantity || 1;
        const pnl = (markPrice - pos.entry) * qty * (pos.side === 'buy' ? 1 : -1) * multiplier;
        if (pnl > pos.mfe) pos.mfe = pnl;
        const adverse = -pnl;
        if (adverse > pos.mae) pos.mae = adverse;
      }
    }
    if (!el.sheet.open) return;
    const now = performance.now();
    if (now - lastJournalPaint < 400) return;
    lastJournalPaint = now;
    void renderJournal();
  });
}

function indexAtOrAfter(time: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  let found = bars.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time >= time) {
      found = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return found;
}

/* -------------------------------- ejecución ------------------------------- */

async function onFill(event: FillEvent): Promise<void> {
  const key = event.positionId ?? event.orderId;
  const known = openPositions.get(key);

  // Se abre cuando no hay posición previa con ese id; se cierra cuando la hay y el
  // fill va al lado contrario (o el motivo lo dice). Así no dependemos de que el
  // adaptador rellene `pnl`, que es lo que dejaba cierres sin anotar.
  const closing = known
    ? known.side !== event.side
    : event.reason === 'close' || event.reason === 'stopLoss' || event.reason === 'takeProfit' || event.reason === 'reverse';

  if (!closing) {
    openPositions.set(key, {
      id: key,
      entry: event.price,
      quantity: event.quantity,
      side: event.side === 'sell' ? 'sell' : 'buy',
      openedAt: event.time,
      mfe: 0,
      mae: 0,
    });
    if (el.sheet.open) await renderJournal();
    return;
  }

  if (loggedPositions.has(key)) return;
  loggedPositions.add(key);

  const position: OpenPosition =
    known ?? {
      id: key,
      entry: event.price,
      quantity: event.quantity,
      side: event.side === 'sell' ? 'buy' : 'sell',
      openedAt: event.time,
      mfe: 0,
      mae: 0,
    };
  const quantity = position.quantity || event.quantity || 1;
  const spec = instrument;
  const multiplier = spec?.multiplier ?? 1;
  const fallback = (event.price - position.entry) * quantity * (position.side === 'buy' ? 1 : -1);
  const enginePnl = typeof event.pnl === 'number' && Number.isFinite(event.pnl) ? event.pnl : fallback;

  // A coste cero se conserva la fórmula de siempre: el resultado solo cambia cuando
  // la ficha tiene spread, deslizamiento o comisiones configurados.
  const costs = spec && hasCosts(spec)
    ? applyCosts({ side: position.side, entry: position.entry, exit: event.price, quantity, spec })
    : null;
  const entryNet = costs?.entry ?? position.entry;
  const exitNet = costs?.exit ?? event.price;
  const pnl = costs?.pnl ?? enginePnl * multiplier;
  const risk = position.sl !== undefined ? Math.abs(entryNet - position.sl) * quantity * multiplier : 0;
  const trade: TradeRecord = {
    symbol: dataset?.symbol ?? '',
    side: position.side,
    entry: entryNet,
    exit: exitNet,
    stopLoss: position.sl,
    takeProfit: position.tp,
    quantity,
    pnl,
    grossPnl: costs?.gross,
    fees: costs?.fees,
    risk,
    r: risk > 0 ? pnl / risk : null,
    mfe: position.mfe,
    mae: position.mae,
    currency: spec?.currency,
    fxRate: fxRateToAccount(spec?.currency),
    openedAt: position.openedAt,
    closedAt: event.time,
    reason: event.reason ?? 'close',
  };
  openPositions.delete(key);
  await store.addTrade(trade);
  await refreshBadge();
  if (el.sheet.open) await renderJournal();
}

async function refreshBadge(): Promise<void> {
  const trades = await store.listTrades();
  el.opsBadge.textContent = String(trades.length);
  el.opsBadge.hidden = trades.length === 0;
}

/* ---------------------------------- diario -------------------------------- */

function statCard(label: string, value: string, tone?: 'pos' | 'neg'): string {
  return `<div><span>${label}</span><strong class="${tone ?? ''}">${value}</strong></div>`;
}

type SpecField = 'tickSize' | 'multiplier' | 'minQuantity' | 'spread' | 'commission' | 'slippageTicks';

const SPEC_FIELDS: Array<[string, SpecField]> = [
  ['Tick', 'tickSize'],
  ['Multiplicador', 'multiplier'],
  ['Lote mín.', 'minQuantity'],
  ['Spread', 'spread'],
  ['Comisión', 'commission'],
  ['Desliz. (ticks)', 'slippageTicks'],
];

const SESSION_PRESETS: Record<string, { session: InstrumentSpec['session']; timezone: string; sessions?: InstrumentSession[] }> = {
  '24x7': { session: '24x7', timezone: 'UTC', sessions: undefined },
  'forex': { session: 'forex', timezone: 'UTC', sessions: [{ start: '00:00', end: '23:59', days: [1, 2, 3, 4, 5] }] },
  'equity-us': { session: 'equity', timezone: 'America/New_York', sessions: [{ start: '09:30', end: '16:00', days: [1, 2, 3, 4, 5] }] },
  'equity-eu': { session: 'custom', timezone: 'Europe/Berlin', sessions: [{ start: '09:00', end: '17:30', days: [1, 2, 3, 4, 5] }] },
};

function sessionKeyOf(spec: InstrumentSpec): string {
  if (!spec.sessions || spec.sessions.length === 0) return '24x7';
  const s = spec.sessions[0];
  const key = Object.keys(SESSION_PRESETS).find((k) => {
    const p = SESSION_PRESETS[k];
    if (!p.sessions || p.sessions.length === 0) return false;
    const ps = p.sessions[0];
    return (
      p.timezone === spec.timezone &&
      ps.start === s.start &&
      ps.end === s.end &&
      JSON.stringify(ps.days) === JSON.stringify(s.days)
    );
  });
  return key ?? '24x7';
}

function renderInstrument(): void {
  const spec = instrument;
  if (!spec) {
    el.instrument.innerHTML = '';
    return;
  }
  const sessionKey = sessionKeyOf(spec);
  const sessionOptions = [
    ['24x7', '24/7'],
    ['forex', '24/5 (forex)'],
    ['equity-us', 'RTH EE. UU.'],
    ['equity-eu', 'RTH Europa'],
  ]
    .map(([key, label]) => `<option value="${key}"${key === sessionKey ? ' selected' : ''}>${label}</option>`)
    .join('');
  el.instrument.innerHTML = `<p class="open-note">Instrumento · ${spec.symbol}</p>
    <p class="spec-meta">${assetClassLabel(spec.assetClass)} · ${sessionLabel(spec)} · ${spec.currency}</p>
    <label class="spec-session"><span>Sesión</span><select data-spec="session">${sessionOptions}</select></label>
    <div class="spec-grid">${SPEC_FIELDS.map(
      ([label, key]) =>
        `<label><span>${label}</span><input data-spec="${key}" inputmode="decimal" value="${spec[key]}" aria-label="${label}"></label>`,
    ).join('')}</div>
    <p class="spec-hint">Ajusta los valores a tu bróker. Spread, deslizamiento y comisión se descuentan al cerrar. Cambiar la sesión recarga el gráfico.</p>`;
}

function onSpecChange(event: Event): void {
  const target = event.target as HTMLElement | null;
  const key = target?.dataset.spec;
  if (!key || !instrument) return;
  if (key === 'session') {
    const select = target as HTMLSelectElement;
    const preset = SESSION_PRESETS[select.value];
    if (!preset) return;
    instrument = normalizeSpec({ ...instrument, session: preset.session, timezone: preset.timezone, sessions: preset.sessions });
    void store.saveInstrument(instrument).then(() => window.location.reload());
    return;
  }
  const input = target as HTMLInputElement;
  const value = Number.parseFloat((input?.value ?? '').replace(',', '.'));
  const required = key === 'tickSize' || key === 'multiplier';
  if (!Number.isFinite(value) || value < 0 || (required && value === 0)) {
    void renderJournal();
    return;
  }
  instrument = normalizeSpec({ ...instrument, [key]: value });
  void store.saveInstrument(instrument).then(() => renderJournal());
}

function renderCapital(): void {
  el.capitalChips.innerHTML = CAPITALS.map(
    (value) => `<button type="button" data-capital="${value}" class="${value === capital ? 'on' : ''}">$${value.toLocaleString('es-ES')}</button>`,
  ).join('');
}

async function renderJournal(): Promise<void> {
  renderInstrument();
  renderCapital();
  const trades = await store.listTrades();
  const s = computeStats(trades, capital);
  const pf = s.profitFactor === null ? '—' : s.profitFactor.toFixed(2);
  el.stats.innerHTML = [
    statCard('Capital', formatMoney(s.capital)),
    statCard('Equity', formatMoney(s.equity), s.equity >= s.capital ? 'pos' : 'neg'),
    statCard('Neto', formatSigned(s.net), s.net >= 0 ? 'pos' : 'neg'),
    statCard('Costes', s.fees > 0 ? formatMoney(-s.fees) : '—', s.fees > 0 ? 'neg' : undefined),
    statCard('Rentab.', `${formatSigned(s.returnPct, 1)}%`, s.returnPct >= 0 ? 'pos' : 'neg'),
    statCard('Ops', String(s.trades)),
    statCard('Aciertos', `${s.winRate.toFixed(0)}%`),
    statCard('Profit factor', pf),
    statCard('R medio', s.rAverage === null ? '—' : formatSigned(s.rAverage, 2), (s.rAverage ?? 0) >= 0 ? 'pos' : 'neg'),
    statCard('Mejor racha', String(s.maxStreak)),
  ].join('');

  // Cartera multi-mercado: moneda de la cuenta y tipos de cambio.
  const currencies = new Set<string>();
  for (const t of trades) if (t.currency) currencies.add(t.currency);
  if (instrument?.currency) currencies.add(instrument.currency);
  if (!currencies.has(accountCurrency)) currencies.add(accountCurrency);
  const accountOptions = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD']
    .map((c) => `<option value="${c}"${c === accountCurrency ? ' selected' : ''}>${c}</option>`)
    .join('');
  const portfolioHtml = `<div class="portfolio">
    <label><span>Cuenta</span><select data-portfolio="account">${accountOptions}</select></label>
    ${[...currencies]
      .filter((c) => c !== accountCurrency)
      .map(
        (c) =>
          `<label><span>${c}→${accountCurrency}</span><input data-fx="${c}" inputmode="decimal" value="${fxRates[c] ?? 1}"></label>`,
      )
      .join('')}
  </div>`;

  // Lo que el gráfico tiene abierto ahora mismo: así no parece que «no se anotó».
  const live = widget?.getChart()?.getPositions() ?? [];
  const openHtml = live.length
    ? `<p class="open-note">Abiertas · ${live.length}</p>${live
        .map((p) => {
          const qty = p.quantity || 1;
          const pnl = markPrice ? (markPrice - p.entryPrice) * qty * (p.side === 'buy' ? 1 : -1) : 0;
          return `<article class="trade open">
            <div><b>${p.side === 'buy' ? 'Compra' : 'Venta'}</b> <span class="meta">${formatPrice(p.entryPrice)} → ${formatPrice(markPrice || p.entryPrice)}</span></div>
            <div class="pnl ${pnl >= 0 ? 'pos' : 'neg'}">${formatSigned(pnl)}</div>
            <span class="tag">abierta</span>
            <span class="meta" style="text-align:right">${formatMoney(capital + s.net + pnl)}</span>
          </article>`;
        })
        .join('')}`
    : '';

  if (trades.length === 0) {
    el.tradeList.innerHTML = `${portfolioHtml}${openHtml}<p class="empty-note">${
      live.length ? 'Cierra la operación para que quede en el diario.' : 'Todavía no hay operaciones cerradas.'
    }</p>`;
    return;
  }

  el.tradeList.innerHTML =
    portfolioHtml +
    openHtml +
    trades
      .slice()
      .reverse()
      .map((t) => {
        const tone = t.pnl >= 0 ? 'pos' : 'neg';
        const r = t.r === null ? '' : ` · ${formatSigned(t.r, 2)}R`;
        const fees = (t.fees ?? 0) > 0 ? ` · costes ${formatMoney(-(t.fees ?? 0))}` : '';
        const mfe = t.mfe !== undefined ? ` · MFE ${formatSigned(t.mfe)}` : '';
        const mae = t.mae !== undefined ? ` · MAE ${formatSigned(-(t.mae))}` : '';
        return `<article class="trade">
        <div><b>${t.side === 'buy' ? 'Compra' : 'Venta'}</b> <span class="meta">${formatPrice(t.entry)} → ${formatPrice(t.exit)}${r}${fees}${mfe}${mae}</span></div>
        <div class="pnl ${tone}">${formatSigned(t.pnl)}</div>
        <span class="tag">${t.reason}</span>
        <span class="meta" style="text-align:right">${formatDate(t.closedAt)}</span>
      </article>`;
      })
      .join('');
}

/* -------------------------------- biblioteca ------------------------------ */

function mb(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function corporateLabel(action: CorporateAction): string {
  const date = new Date(action.date).toISOString().slice(0, 10);
  if (action.type === 'split') return `Split ${action.ratio}:1 · ${date}`;
  if (action.type === 'dividend') return `Dividendo ${action.amount} · ${date}`;
  return `Rollover ${action.adjustment > 0 ? '+' : ''}${action.adjustment} · ${date}`;
}

function renderCorporate(): void {
  el.corporate.innerHTML = `<p class="open-note">Ajustes corporativos · opcional</p>
    <div class="corp-form">
      <select id="corpType" aria-label="Tipo de ajuste">
        <option value="split">Split</option>
        <option value="dividend">Dividendo</option>
        <option value="rollover">Rollover</option>
      </select>
      <input id="corpDate" type="date" aria-label="Fecha del ajuste">
      <input id="corpValue" inputmode="decimal" placeholder="ratio / importe / salto" aria-label="Valor del ajuste">
      <button id="corpAdd" type="button" class="ghost">Añadir</button>
    </div>
    <p class="spec-hint">Se aplican al próximo archivo que importes. Split: ratio (2 = 2:1). Dividendo: importe por acción. Rollover: salto de precio entre contratos.</p>
    ${pendingCorporate.length > 0 ? `<ul class="corp-list">${pendingCorporate.map((a) => `<li><span>${corporateLabel(a)}</span><button type="button" data-corp-del="${a.id}" aria-label="Quitar ${corporateLabel(a)}">×</button></li>`).join('')}</ul>` : ''}`;
}

function onCorporateClick(event: Event): void {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  const removeId = target.dataset.corpDel;
  if (removeId) {
    pendingCorporate = pendingCorporate.filter((a) => a.id !== removeId);
    void store.setMeta('pendingCorporate', pendingCorporate).then(() => renderCorporate());
    return;
  }
  if (target.id !== 'corpAdd') return;

  const type = (document.getElementById('corpType') as HTMLSelectElement | null)?.value;
  const dateText = (document.getElementById('corpDate') as HTMLInputElement | null)?.value ?? '';
  const rawValue = (document.getElementById('corpValue') as HTMLInputElement | null)?.value ?? '';
  const value = Number.parseFloat(rawValue.replace(',', '.'));
  const date = Date.parse(`${dateText}T00:00:00Z`);
  if (!type || !Number.isFinite(date)) {
    toast('Indica una fecha válida para el ajuste.');
    return;
  }
  if (!Number.isFinite(value)) {
    toast('Indica un valor numérico para el ajuste.');
    return;
  }
  if (type === 'split' && value <= 0) {
    toast('El ratio del split debe ser mayor que 0.');
    return;
  }
  if (type === 'dividend' && value < 0) {
    toast('El dividendo no puede ser negativo.');
    return;
  }
  if (type === 'rollover' && value === 0) {
    toast('El salto del rollover no puede ser 0.');
    return;
  }

  const id = `crp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const action: CorporateAction =
    type === 'split'
      ? { id, type: 'split', date, ratio: value }
      : type === 'dividend'
        ? { id, type: 'dividend', date, amount: value }
        : { id, type: 'rollover', date, adjustment: value };
  pendingCorporate = [...pendingCorporate, action];
  void store.setMeta('pendingCorporate', pendingCorporate).then(() => renderCorporate());
}

async function renderLibrary(): Promise<void> {
  renderCorporate();
  const list = await store.listDatasets();
  if (list.length === 0) {
    el.libList.innerHTML = '<p class="empty-note">Todavía no has importado ningún activo.</p>';
  } else {
    el.libList.innerHTML = list
      .map((d) => {
        const active = d.symbol === dataset?.symbol ? ' active' : '';
        const cls = assetClassLabel(inferInstrument(d.symbol).assetClass);
        const issues = d.quality ? qualityNote(d.quality).replace(/^ · /, '') : '';
        const adj = d.adjustments?.length
          ? ` · ${d.adjustments.length} ajuste${d.adjustments.length === 1 ? '' : 's'}`
          : '';
        return `<div class="lib-item${active}">
          <button class="lib-main" data-sym="${d.symbol}">
            <b>${d.symbol}</b>
            <span>${d.count.toLocaleString('es-ES')} velas ${tfLabel(d.timeframe)} · ${cls} · ${formatDate(d.from)} → ${formatDate(d.to)}</span>
            <span>${d.source ?? 'CSV'} · ${d.timezone ?? 'UTC'}${adj}${issues ? ` · <em class="lib-warn">${issues}</em>` : ''}</span>
          </button>
          <button class="lib-del" data-del="${d.symbol}" aria-label="Borrar ${d.symbol}">
            <svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
          </button>
        </div>`;
      })
      .join('');
  }

  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  const used = estimate?.usage ? `${mb(estimate.usage)} usados` : '';
  el.libNote.textContent = list.length === 0 ? '' : `${list.length} ${list.length === 1 ? 'activo' : 'activos'}${used ? ` · ${used}` : ''}`;

  el.libList.querySelectorAll<HTMLButtonElement>('[data-sym]').forEach((button) => {
    button.addEventListener('click', () => void switchTo(button.dataset.sym ?? ''));
  });
  el.libList.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((button) => {
    button.addEventListener('click', () => void removeDataset(button.dataset.del ?? ''));
  });
}

async function switchTo(symbol: string): Promise<void> {
  if (!symbol || symbol === dataset?.symbol) {
    el.lib.close();
    return;
  }
  await store.setMeta('active', symbol);
  window.location.reload();
}

async function removeDataset(symbol: string): Promise<void> {
  if (!window.confirm(`¿Borrar ${symbol} del móvil? Se pueden volver a importar los archivos.`)) return;
  const wasActive = symbol === dataset?.symbol;
  await store.deleteDataset(symbol);
  const rest = await store.listDatasets();
  if (wasActive) {
    const next = rest[0];
    if (next) await store.setMeta('active', next.symbol);
    else await store.setMeta('active', '');
    window.location.reload();
    return;
  }
  await renderLibrary();
}

/* --------------------------------- arranque ------------------------------- */

function onPortfolioEvent(event: Event): void {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  if ((target as HTMLElement).dataset.portfolio === 'account') {
    accountCurrency = (target as HTMLSelectElement).value || accountCurrency;
    void store.setMeta('accountCurrency', accountCurrency).then(() => void renderJournal());
    return;
  }
  const currency = (target as HTMLElement).dataset.fx;
  if (currency) {
    const value = Number.parseFloat(((target as HTMLInputElement).value ?? '').replace(',', '.'));
    if (Number.isFinite(value) && value > 0) {
      fxRates[currency] = value;
      void store.setMeta('fxRates', fxRates).then(() => void renderJournal());
    }
  }
}

async function setupNativeShell(): Promise<void> {
  const capacitor = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (!capacitor?.isNativePlatform?.()) return;
  document.body.classList.add('native');
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: '#0b0e13' });
    await StatusBar.setStyle({ style: Style.Dark });
  } catch {
    // Sin plugin: el CSS ya reserva el hueco de la barra de estado.
  }
}

async function boot(): Promise<void> {
  void setupNativeShell();
  el.pick.addEventListener('click', () => el.file.click());
  el.importBtn.addEventListener('click', () => el.file.click());
  el.file.addEventListener('change', () => {
    if (el.file.files) void importFiles(el.file.files);
    el.file.value = '';
  });

  el.libBtn.addEventListener('click', () => {
    el.lib.showModal();
    void renderLibrary();
  });
  el.libClose.addEventListener('click', () => el.lib.close());
  el.corporate.addEventListener('click', onCorporateClick);
  el.libImport.addEventListener('click', () => {
    el.lib.close();
    el.file.click();
  });
  el.libWipe.addEventListener('click', async () => {
    if (!window.confirm('¿Borrar todos los activos y el diario de este móvil?')) return;
    for (const item of await store.listDatasets()) await store.deleteDataset(item.symbol);
    await store.clearTrades();
    await store.setMeta('active', '');
    window.location.reload();
  });

  el.ops.addEventListener('click', () => {
    el.sheet.showModal();
    void renderJournal();
  });
  el.instrument.addEventListener('change', onSpecChange);
  el.capitalChips.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-capital]');
    if (!btn) return;
    capital = Number(btn.dataset.capital) || capital;
    void store.setMeta('capital', capital).then(() => renderJournal());
  });
  el.sheetClose.addEventListener('click', () => el.sheet.close());
  el.tradeList.addEventListener('change', onPortfolioEvent);
  el.tradeList.addEventListener('input', onPortfolioEvent);

  el.wipe.addEventListener('click', async () => {
    if (!window.confirm('¿Borrar todo el diario de operaciones?')) return;
    await store.clearTrades();
    await refreshBadge();
    await renderJournal();
  });

  el.exportBtn.addEventListener('click', async () => {
    const trades = await store.listTrades();
    const blob = new Blob([JSON.stringify(trades, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `klinario-diario-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  });

  el.replay.addEventListener('click', () => {
    if (!widget || !bars.length) return;
    const start = indexAtOrAfter(visibleFrom || bars[Math.max(0, bars.length - 460)].time);
    widget.replayFrom(start, false);
  });

  await refreshBadge();
  const storedCapital = await store.getMeta<number>('capital');
  if (typeof storedCapital === 'number' && storedCapital > 0) capital = storedCapital;
  const storedAccountCurrency = await store.getMeta<string>('accountCurrency');
  if (typeof storedAccountCurrency === 'string' && storedAccountCurrency) accountCurrency = storedAccountCurrency;
  const storedFxRates = await store.getMeta<Record<string, number>>('fxRates');
  if (storedFxRates && typeof storedFxRates === 'object') {
    for (const [k, v] of Object.entries(storedFxRates)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) fxRates[k] = v;
    }
  }
  const storedPending = await store.getMeta<CorporateAction[]>('pendingCorporate');
  if (Array.isArray(storedPending)) pendingCorporate = storedPending;

  const active = await store.getMeta<string>('active');
  const datasets = await store.listDatasets();
  const chosen = (active && datasets.find((d) => d.symbol === active)) ?? datasets[0];
  if (chosen) createChart(chosen);
  else el.empty.hidden = false;

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  }
}

void boot();

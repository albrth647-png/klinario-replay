import { ChartWidget } from '@tradecanvas/chart/widget';
import {
  de as locDe,
  en as locEn,
  es as locEs,
  fr as locFr,
  ja as locJa,
  ko as locKo,
  pt as locPt,
  zh as locZh,
} from '@tradecanvas/chart/widget/locales';
import { PaperExecutionAdapter } from '@tradecanvas/chart';
import type { FillEvent, OHLCBar, SymbolInfo, TimeFrame, TradingPosition } from '@tradecanvas/chart';
import { toBars, type Parsed, type Quality } from './data/csv';
import * as store from './data/db';
import type { CorporateAction, TradeRecord } from './data/db';
import { applyCorporateActions } from './data/corporate';
import {
  DataFeed,
  downloadDataset,
  getCatalog,
  IndexedDbM1Store,
  type MarketDataSource,
  type SourceId,
} from './data/sources';
import { Mt5DataSource, canonicalSymbol } from './data/sources/mt5';
import { permisosDe } from './license/gates';
import type { Entitlement } from './license/entitlement';
import { abrirLicencia, estadoLicencia } from './license/ui';
import { instalarTestApi } from './app/test-api';
import { analizarCoach, type OperacionCerrada } from './coach/coach';
import {
  conectarDibujos,
  type Captura,
  type ChartDibujos,
  type RegistroDibujo,
} from './coach/captura';
import { registrarRecuperacionDeChunks, registrarServiceWorker } from './pwa/actualizacion';
import { iniciarHero3D } from './brand/hero3d';
import { computeStats, formatDate, formatMoney, formatPrice, formatSigned } from './app/journal';
import { computeTradePnl } from './shared/pnl';
import { escapeAttr, escapeHtml } from './shared/html';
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
import { atribuirDesdeEnlace } from './referidos/atribucion';
import { CHART_CODIGO, IDIOMAS, NOMBRE_IDIOMA, type Idioma } from './i18n/claves.ts';
import { cambiarIdioma, fecha, fechaCorta, idioma, iniciarIdioma, num, t, tn } from './i18n/t.ts';
import './styles.css';

// Idioma primero: todo lo que se pinte después ya sale traducido. El enlace de
// referido puede traer `?lang=en` y la atribución se hace igual, son parámetros
// independientes.
iniciarIdioma(location.href);

/** Locale del gráfico: los 8 publicados, elegidos por idioma activo. */
const LOCALES_GRAFICO: Record<Idioma, typeof locEs> = {
  es: locEs,
  en: locEn,
  pt: locPt,
  zh: locZh,
  ja: locJa,
  ko: locKo,
  de: locDe,
  fr: locFr,
};

// Atribución del referido al arrancar, no al abrir la licencia: si el comprador
// llega por un enlace y no abre el modal hoy, el código no se pierde.
void atribuirDesdeEnlace(location.href, Math.floor(Date.now() / 1000)).catch(() => {
  // Sin IndexedDB no hay atribución; la app funciona igual y no se avisa.
});

const el = {
  chart: document.getElementById('chart') as HTMLElement,
  empty: document.getElementById('empty') as HTMLElement,
  sym: document.getElementById('sym') as HTMLElement,
  sub: document.getElementById('sub') as HTMLElement,
  file: document.getElementById('file') as HTMLInputElement,
  pick: document.getElementById('btnPick') as HTMLButtonElement,
  importBtn: document.getElementById('btnImport') as HTMLButtonElement,
  licenseBtn: document.getElementById('btnLicense') as HTMLButtonElement,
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
  libDownload: document.getElementById('libDownload') as HTMLButtonElement,
  dl: document.getElementById('download') as HTMLDialogElement,
  dlClose: document.getElementById('dlClose') as HTMLButtonElement,
  dlDone: document.getElementById('dlDone') as HTMLButtonElement,
  dlSources: document.getElementById('dlSources') as HTMLElement,
  dlLicense: document.getElementById('dlLicense') as HTMLElement,
  dlForm: document.getElementById('dlForm') as HTMLFormElement,
  dlQuery: document.getElementById('dlQuery') as HTMLInputElement,
  dlResults: document.getElementById('dlResults') as HTMLElement,
  dlProgress: document.getElementById('dlProgress') as HTMLElement,
  dlBar: document.getElementById('dlBar') as HTMLProgressElement,
  dlStatus: document.getElementById('dlStatus') as HTMLElement,
  progress: document.getElementById('progress') as HTMLElement,
  progressText: document.getElementById('progressText') as HTMLElement,
  toast: document.getElementById('toast') as HTMLElement,
  pwaUpdate: document.getElementById('pwaUpdate') as HTMLElement,
  pwaUpdateBtn: document.getElementById('pwaUpdateBtn') as HTMLButtonElement,
  views: document.getElementById('views') as HTMLElement,
  bottomNav: document.getElementById('bottomNav') as HTMLElement,
  masMenu: document.getElementById('masMenu') as HTMLElement,
  btnMas: document.getElementById('btnMas') as HTMLButtonElement,
  btnOpenDiario: document.getElementById('btnOpenDiario') as HTMLButtonElement,
  btnOpenBiblioteca: document.getElementById('btnOpenBiblioteca') as HTMLButtonElement,
  btnOpenLicencia: document.getElementById('btnOpenLicencia') as HTMLButtonElement,
  cmdk: document.getElementById('cmdk') as HTMLElement,
  cmdkInput: document.getElementById('cmdkInput') as HTMLInputElement,
  cmdkList: document.getElementById('cmdkList') as HTMLElement,
};

let widget: ChartWidget | null = null;
let paper: PaperExecutionAdapter | null = null;
let dataset: store.DatasetRecord | null = null;
/** Captura de dibujos del coach (C0): solo se engancha con `coachVisible`. */
let capturaDibujos: Captura | null = null;
let capturaChart: unknown = null;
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
let derecho: Awaited<ReturnType<typeof estadoLicencia>> | null = null;

type OpenPosition = { id: string; entry: number; sl?: number; tp?: number; quantity: number; side: 'buy' | 'sell'; openedAt: number; mfe: number; mae: number };

/** Posiciones vivas por id: el gráfico puede tener más de una abierta a la vez. */
const openPositions = new Map<string, OpenPosition>();
/** Ids ya anotados, para no duplicar si llega un segundo fill del mismo cierre. */
const loggedPositions = new Set<string>();

/**
 * Tipo de cambio a la moneda de la cuenta. Devuelve `undefined` cuando falta: la
 * operación se guarda sin tasa y el diario avisa, en vez de sumarla como si
 * fuera 1:1 sin decirlo.
 */
function fxRateToAccount(currency?: string): number | undefined {
  if (!currency || currency === accountCurrency) return 1;
  const rate = fxRates[currency];
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : undefined;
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
  else job.reject(new Error(event.data.error ?? t('imp.csvIlegible')));
};

function qualityNote(quality: Quality): string {
  const parts: string[] = [];
  if (quality.gaps > 0) parts.push(tn('q.huecoUno', 'q.huecos', quality.gaps));
  if (quality.duplicates > 0) parts.push(tn('q.duplicadoUno', 'q.duplicados', quality.duplicates));
  if (quality.invalid > 0) parts.push(tn('q.invalidaUna', 'q.invalidas', quality.invalid));
  if (quality.outOfOrder) parts.push(t('q.desordenadas'));
  return parts.length ? ` · ${parts.join(', ')}` : ` · ${t('q.sinIncidencias')}`;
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
      showProgress(t('imp.leyendo', { nombre: file.name, etiqueta: label }));
      let parsed: Parsed;
      const actions = saved === 0 && pendingCorporate.length > 0 ? pendingCorporate : [];
      try {
        parsed = await parseFile(file);
        if (actions.length > 0) parsed = applyCorporateActions(parsed, actions);
      } catch (error) {
        failures.push(`${file.name}: ${error instanceof Error ? error.message : 'error'}`);
        continue;
      }
      showProgress(
        t('imp.guardando', { symbol: parsed.symbol, n: num(parsed.count), etiqueta: label }),
      );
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
      throw new Error(failures[0] ?? t('imp.sinDatos'));
    }
    const current = await store.getMeta<string>('active');
    if (!current && largest) await store.setMeta('active', largest);
    hideProgress();
    const issues = importedQuality.reduce(
      (sum, q) => sum + (q.gaps > 0 ? 1 : 0) + (q.duplicates > 0 ? 1 : 0) + (q.invalid > 0 ? 1 : 0),
      0,
    );
    if (failures.length > 0) {
      toast(t('imp.falloUno', { ok: saved, total, error: failures[0] }));
    } else if (total === 1) {
      const q = importedQuality[0];
      toast(
        t('imp.unaLinea', { n: num(largestCount), fuente: importedSource }) +
          (q ? qualityNote(q) : ''),
      );
    } else {
      toast(
        t('imp.varias', { n: saved }) +
          (issues > 0 ? tn('imp.avisosUno', 'imp.avisosVarios', issues) : ''),
      );
    }
    window.setTimeout(() => window.location.reload(), failures.length > 0 ? 2500 : 600);
  } catch (error) {
    hideProgress();
    toast(error instanceof Error ? error.message : t('imp.error'));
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
  el.sub.textContent = t('sub.activo', {
    n: num(record.count),
    tf: tfLabel(record.timeframe),
    desde: fechaCorta(record.from),
    hasta: fechaCorta(record.to),
  });
  el.empty.hidden = true;

  // La base es la temporalidad real del archivo; arriba de ella se remuestrea.
  const baseTf = (TF_MINUTES[record.timeframe] ? record.timeframe : '1m') as TimeFrame;
  const baseMinutes = TF_MINUTES[baseTf];
  const timeframes = ALL_TIMEFRAMES.filter((tf) => TF_MINUTES[tf] >= baseMinutes);

  widget = new ChartWidget(el.chart, {
    symbol: record.symbol,
    timeframe: baseTf,
    theme: 'dark',
    locale: CHART_CODIGO[idioma()],
    messages: LOCALES_GRAFICO[idioma()],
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

  // F8.0: conectar el motor de auto-descarga con la fuente de datos.
  // Sin fuente para la clase de activo no se instala cargador: el gráfico se
  // queda con los datos importados. Nunca se recurre a datos sintéticos.
  const fuente = getCatalog().forAssetClass(spec.assetClass);
  if (fuente) {
    // Bloques en IndexedDB: lo descargado sobrevive a recargar la app.
    const feed = new DataFeed(fuente, new IndexedDbM1Store());
    const historyLoader = feed.createHistoryLoader(record.symbol, {
      // El gráfico espera velas en la temporalidad visible, no en M1.
      timeframe: () => widget?.getTimeframe() ?? baseTf,
      // Antes del primer dato importado no hay historia que servir.
      since: () => bars[0]?.time,
    });
    widget.getChart().setHistoryLoader(historyLoader, { pageSize: 1500 });
  }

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
    // Excursiones máximas (MFE/MAE) por posición abierta. Se miden con el máximo
    // y el mínimo de la vela, no con el cierre: una mecha que atraviesa el stop
    // cuenta, y si no contara el MAE saldría más pequeño de lo que fue.
    if (bar && openPositions.size > 0) {
      const multiplier = instrument?.multiplier ?? 1;
      for (const pos of openPositions.values()) {
        const qty = pos.quantity || 1;
        const favorable =
          (pos.side === 'buy' ? bar.high - pos.entry : pos.entry - bar.low) * qty * multiplier;
        const adverse =
          (pos.side === 'buy' ? pos.entry - bar.low : bar.high - pos.entry) * qty * multiplier;
        if (favorable > pos.mfe) pos.mfe = favorable;
        if (adverse > pos.mae) pos.mae = adverse;
      }
    }
    if (!el.sheet.open) return;
    const now = performance.now();
    if (now - lastJournalPaint < 400) return;
    lastJournalPaint = now;
    void renderJournal();
  });

  // C0: los dibujos del chart se guardan y se restauran por símbolo.
  void conectarCapturaDibujos();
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
    ? applyCosts({
        side: position.side,
        entry: position.entry,
        exit: event.price,
        quantity,
        spec,
        fxRate: fxRateToAccount(spec.currency),
      })
    : null;
  const entryNet = costs?.entry ?? position.entry;
  const exitNet = costs?.exit ?? event.price;
  const pnl = costs?.pnl ?? enginePnl * multiplier;
  const risk = position.sl !== undefined ? Math.abs(entryNet - position.sl) * quantity * multiplier : 0;
  // El diario guarda en divisa del instrumento; el R y lo que se pinta se
  // calculan en divisa de cuenta con un único conversor.
  const cuenta = computeTradePnl({
    pnl,
    fees: costs?.fees,
    risk,
    fxRate: fxRateToAccount(spec?.currency),
  });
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
    r: cuenta.r,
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
  [t('spec.tick'), 'tickSize'],
  [t('spec.multiplicador'), 'multiplier'],
  [t('spec.loteMin'), 'minQuantity'],
  [t('spec.spread'), 'spread'],
  [t('spec.comision'), 'commission'],
  [t('spec.desliz'), 'slippageTicks'],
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
    ['forex', t('ses.forex')],
    ['equity-us', t('ses.equityUs')],
    ['equity-eu', t('ses.equityEu')],
  ]
    .map(([key, label]) => `<option value="${key}"${key === sessionKey ? ' selected' : ''}>${label}</option>`)
    .join('');
  el.instrument.innerHTML = `<p class="open-note">${t('ops.instrumento')} · ${escapeHtml(spec.symbol)}</p>
    <p class="spec-meta">${assetClassLabel(spec.assetClass)} · ${sessionLabel(spec)} · ${escapeHtml(spec.currency)}</p>
    <label class="spec-session"><span>Sesión</span><select data-spec="session">${sessionOptions}</select></label>
    <div class="spec-grid">${SPEC_FIELDS.map(
      ([label, key]) =>
        `<label><span>${escapeHtml(label)}</span><input data-spec="${key}" inputmode="decimal" value="${escapeAttr(spec[key])}" aria-label="${escapeAttr(label)}"></label>`,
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
    (value) =>
      `<button type="button" data-capital="${value}" class="${value === capital ? 'on' : ''}">$${num(value)}</button>`,
  ).join('');
}

async function renderJournal(): Promise<void> {
  renderInstrument();
  renderCapital();
  const trades = await store.listTrades();
  const s = computeStats(trades, capital);
  const pf = s.profitFactor === null ? '—' : s.profitFactor.toFixed(2);
  el.stats.innerHTML = [
    statCard(t('ops.capitalStat'), formatMoney(s.capital)),
    statCard('Equity', formatMoney(s.equity), s.equity >= s.capital ? 'pos' : 'neg'),
    statCard('Neto', formatSigned(s.net), s.net >= 0 ? 'pos' : 'neg'),
    statCard('Costes', s.fees > 0 ? formatMoney(-s.fees) : '—', s.fees > 0 ? 'neg' : undefined),
    statCard(t('stat.rentab'), `${formatSigned(s.returnPct, 1)}%`, s.returnPct >= 0 ? 'pos' : 'neg'),
    statCard('Ops', String(s.trades)),
    statCard(t('stat.aciertos'), `${s.winRate.toFixed(0)}%`),
    statCard(t('stat.pf'), pf),
    statCard(t('stat.rMedio'), s.rAverage === null ? '—' : formatSigned(s.rAverage, 2), (s.rAverage ?? 0) >= 0 ? 'pos' : 'neg'),
    statCard(t('stat.racha'), String(s.maxStreak)),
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
          `<label><span>${escapeHtml(c)}→${escapeHtml(accountCurrency)}</span><input data-fx="${escapeAttr(c)}" inputmode="decimal" placeholder="1" value="${escapeAttr(fxRates[c] ?? '')}"></label>`,
      )
      .join('')}
  </div>${s.sinCambio > 0 ? `<p class="open-note">${s.sinCambio} operación(es) sin tipo de cambio: se suman 1:1. Escribe el cambio arriba para que el neto y el drawdown sean reales.</p>` : ''}`;

  // Lo que el gráfico tiene abierto ahora mismo: así no parece que «no se anotó».
  const live = widget?.getChart()?.getPositions() ?? [];
  const openHtml = live.length
    ? `<p class="open-note">Abiertas · ${live.length}</p>${live
        .map((p) => {
          const qty = p.quantity || 1;
          const multiplicador = instrument?.multiplier ?? 1;
          const abierta = markPrice
            ? computeTradePnl({
                pnl: (markPrice - p.entryPrice) * qty * (p.side === 'buy' ? 1 : -1) * multiplicador,
                fxRate: fxRateToAccount(instrument?.currency),
              })
            : null;
          const pnl = abierta?.net ?? 0;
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
      live.length ? t('ops.cierra') : t('ops.vacio')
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
        const cuenta = computeTradePnl(t);
        const tone = cuenta.net >= 0 ? 'pos' : 'neg';
        const r = cuenta.r === null ? '' : ` · ${formatSigned(cuenta.r, 2)}R`;
        const fees = cuenta.fees > 0 ? ` · costes ${formatMoney(-cuenta.fees)}` : '';
        const mfe = t.mfe !== undefined ? ` · MFE ${formatSigned(t.mfe * cuenta.rate)}` : '';
        const mae = t.mae !== undefined ? ` · MAE ${formatSigned(-(t.mae * cuenta.rate))}` : '';
        return `<article class="trade">
        <div><b>${t.side === 'buy' ? 'Compra' : 'Venta'}</b> <span class="meta">${formatPrice(t.entry)} → ${formatPrice(t.exit)}${r}${fees}${mfe}${mae}</span></div>
        <div class="pnl ${tone}">${formatSigned(cuenta.net)}</div>
        <span class="tag">${escapeHtml(t.reason)}</span>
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
  if (action.type === 'split') return `${t('corp.split')} ${action.ratio}:1 · ${date}`;
  if (action.type === 'dividend') return `${t('corp.dividendo')} ${action.amount} · ${date}`;
  return `${t('corp.rollover')} ${action.adjustment > 0 ? '+' : ''}${action.adjustment} · ${date}`;
}

function renderCorporate(): void {
  el.corporate.innerHTML = `<p class="open-note">${t('corp.titulo')}</p>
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
    toast(t('corp.errFecha'));
    return;
  }
  if (!Number.isFinite(value)) {
    toast(t('corp.errValor'));
    return;
  }
  if (type === 'split' && value <= 0) {
    toast(t('corp.errRatio'));
    return;
  }
  if (type === 'dividend' && value < 0) {
    toast(t('corp.errDividendo'));
    return;
  }
  if (type === 'rollover' && value === 0) {
    toast(t('corp.errRollover'));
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
        const atribucion = d.license?.attribution ? ` · ${escapeAttr(d.license.attribution)}` : '';
        const lic = d.license
          ? ` · <span class="lib-license" title="${escapeAttr(d.license.name)}${atribucion}">${d.license.commercialUse ? '© comercial OK' : '© no comercial'}${d.sourceId ? ' · ' + escapeHtml(d.sourceId) : ''}</span>`
          : '';
        return `<div class="lib-item${active}">
          <button class="lib-main" data-sym="${escapeAttr(d.symbol)}">
            <b>${escapeHtml(d.symbol)}</b>
            <span>${t('sub.activo', {
              n: num(d.count),
              tf: tfLabel(d.timeframe),
              desde: formatDate(d.from),
              hasta: formatDate(d.to),
            })} · ${cls}</span>
            <span>${escapeHtml(d.source ?? 'CSV')} · ${escapeHtml(d.timezone ?? 'UTC')}${adj}${issues ? ` · <em class="lib-warn">${issues}</em>` : ''}${lic}</span>
          </button>
          <button class="lib-del" data-del="${escapeAttr(d.symbol)}" aria-label="Borrar ${escapeAttr(d.symbol)}">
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

/* ---------------------------- descarga de datos --------------------------- */

/** Fuentes con descarga directa; MT5 tiene su propio asistente. */
const DL_SOURCES: SourceId[] = ['binance', 'fxabsolute'];
/** Días de M1 por descarga: ~43.200 velas, unos 14 MB. */
const DL_DAYS = 30;

let dlSourceId: SourceId = 'binance';
let dlBusy = false;

function fuenteDescarga(): MarketDataSource | null {
  return getCatalog().get(dlSourceId) ?? null;
}

/** Pinta los botones de fuente y el aviso de licencia de la elegida. */
function renderDownloadSources(): void {
  el.dlSources.innerHTML = DL_SOURCES.map((id) => {
    const source = getCatalog().get(id);
    if (!source) return '';
    const activo = id === dlSourceId ? ' active' : '';
    return `<button class="dl-source${activo}" data-source="${id}">${source.label}</button>`;
  }).join('');

  const source = fuenteDescarga();
  if (!source) {
    el.dlLicense.textContent = t('dl.sinFuente');
    return;
  }
  const lic = source.license();
  const uso = t(lic.commercialUse ? 'dl.comercial' : 'dl.soloPersonal');
  el.dlLicense.textContent = `${t('dl.fuente', { nombre: lic.name, uso })}. ${lic.attribution ?? ''}`.trim();
}

/** Lista los activos que ofrece la fuente para la búsqueda pedida. */
async function renderDownloadResults(query: string): Promise<void> {
  const source = fuenteDescarga();
  if (!source) return;

  el.dlResults.innerHTML = `<p class="empty-note">${t('dl.buscando')}</p>`;
  try {
    const found = await source.searchInstruments(query);
    el.dlResults.innerHTML = found.length
      ? found
          .map(
            (item) =>
              `<button class="dl-item" data-symbol="${escapeAttr(item.symbol)}"><b>${escapeHtml(item.symbol)}</b><span>${escapeHtml(item.label)}</span></button>`,
          )
          .join('')
      : `<p class="empty-note">${t('dl.sinResultados')}</p>`;
  } catch {
    el.dlResults.innerHTML = `<p class="empty-note">${t('dl.errorFuente')}</p>`;
  }
}

/** Descarga 30 días de M1 y los guarda como dataset con su licencia. */
async function startDownload(symbol: string): Promise<void> {
  if (!permisosDe(derecho).descargar) {
    toast(t('dl.modoLectura'));
    return;
  }
  const source = fuenteDescarga();
  if (!source || dlBusy) return;

  dlBusy = true;
  el.dlProgress.hidden = false;
  el.dlBar.removeAttribute('value'); // indeterminada: no sabemos cuántas velas habrá
  el.dlStatus.style.color = '';
  el.dlStatus.textContent = t('dl.descargando', { symbol });

  try {
    const { record } = await downloadDataset({
      source,
      symbol,
      days: DL_DAYS,
      store: new IndexedDbM1Store(),
      onProgress: ({ bars }) => {
        el.dlStatus.textContent = t('dl.velas', { symbol, n: num(bars) });
      },
    });

    await store.saveDataset(record);
    el.dlStatus.textContent = t('dl.listo', {
      symbol,
      n: num(record.count),
      dias: DL_DAYS,
    });
    toast(t('dl.guardado', { symbol }));
    await renderLibrary();
  } catch (error) {
    el.dlStatus.style.color = 'var(--down, #f44336)';
    el.dlStatus.textContent = `❌ ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    dlBusy = false;
  }
}

function openDownload(): void {
  if (!permisosDe(derecho).descargar) {
    toast(t('dl.modoLectura'));
    return;
  }
  renderDownloadSources();
  el.dlQuery.value = '';
  el.dlProgress.hidden = true;
  el.dl.showModal();
  void renderDownloadResults('');
}

/* -------------------------------- MT5 wizard ----------------------------- */

let mt5Source: Mt5DataSource | null = null;

function getMt5Source(): Mt5DataSource {
  if (!mt5Source) {
    mt5Source = new Mt5DataSource();
  }
  return mt5Source;
}

function showMt5Wizard(): void {
  const source = getMt5Source();
  const existing = document.getElementById('mt5Wizard');
  if (existing) existing.remove();

  const dialog = document.createElement('dialog');
  dialog.id = 'mt5Wizard';
  dialog.className = 'sheet';
  dialog.innerHTML = `
    <div class="sheet">
      <header>
        <h2>Conectar MT5</h2>
        <button id="mt5Close" class="icon" aria-label="Cerrar">
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" /></svg>
        </button>
      </header>
      <div id="mt5Content"></div>
    </div>
  `;
  document.body.appendChild(dialog);

  const content = dialog.querySelector('#mt5Content') as HTMLElement;
  const closeBtn = dialog.querySelector('#mt5Close') as HTMLButtonElement;
  closeBtn.addEventListener('click', () => dialog.close());

  // Renderizar paso 1: configuración
  renderMt5Step1(content, source, dialog);
  dialog.showModal();
}

function renderMt5Step1(content: HTMLElement, source: Mt5DataSource, dialog: HTMLDialogElement): void {
  const cfg = source.getConfig();
  content.innerHTML = `
    <div class="mt5-step">
      <h3>Paso 1: Configurar puente MT5</h3>
      <p class="empty-note">El puente MT5 corre en tu PC. Arráncalo con: <code>cd mt5-bridge && npm start</code></p>
      <label>URL del puente
        <input id="mt5BridgeUrl" type="text" value="${escapeAttr(cfg?.bridgeUrl ?? 'http://localhost:8080')}" placeholder="http://localhost:8080" />
      </label>
      <label>Servidor MT5
        <input id="mt5Server" type="text" value="${escapeAttr(cfg?.server ?? '')}" placeholder="Weltrade-Real" />
      </label>
      <label>Login
        <input id="mt5Login" type="text" value="${escapeAttr(cfg?.login ?? '')}" placeholder="12345678" />
      </label>
      <label>Contraseña
        <input id="mt5Password" type="password" value="${escapeAttr(cfg?.password ?? '')}" placeholder="••••••••" />
      </label>
      <p class="empty-note">💡 Usa la contraseña de inversor (solo lectura) por seguridad.</p>
      <div class="mt5-actions">
        <button id="mt5Test" class="ghost">Probar conexión</button>
        <button id="mt5Save" class="primary">Guardar y conectar</button>
      </div>
      <div id="mt5Status" class="mt5-status"></div>
    </div>
  `;

  const statusEl = content.querySelector('#mt5Status') as HTMLElement;

  // Probar conexión (solo puente)
  content.querySelector('#mt5Test')?.addEventListener('click', async () => {
    const url = (content.querySelector('#mt5BridgeUrl') as HTMLInputElement).value;
    statusEl.textContent = t('mt5.probando');
    try {
      const res = await fetch(`${url}/api/mt5/status`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const data = await res.json();
        statusEl.textContent = data.connected
          ? `✅ Puente disponible. Conectado a ${data.server} (login ${data.login})`
          : `✅ Puente disponible. No conectado al broker.`;
        statusEl.style.color = 'var(--up, #4caf50)';
      } else {
        statusEl.textContent = '❌ Puente respondió con error.';
        statusEl.style.color = 'var(--down, #f44336)';
      }
    } catch {
      statusEl.textContent = '❌ No se pudo conectar al puente. ¿Está corriendo?';
      statusEl.style.color = 'var(--down, #f44336)';
    }
  });

  // Guardar y conectar
  content.querySelector('#mt5Save')?.addEventListener('click', async () => {
    const bridgeUrl = (content.querySelector('#mt5BridgeUrl') as HTMLInputElement).value;
    const server = (content.querySelector('#mt5Server') as HTMLInputElement).value;
    const login = (content.querySelector('#mt5Login') as HTMLInputElement).value;
    const password = (content.querySelector('#mt5Password') as HTMLInputElement).value;

    if (!server || !login || !password) {
      statusEl.textContent = t('mt5.faltanCampos');
      statusEl.style.color = 'var(--down, #f44336)';
      return;
    }

    source.setConfig({ bridgeUrl, server, login, password });
    statusEl.textContent = t('mt5.conectando');
    statusEl.style.color = '';

    const result = await source.connect();
    if (result.ok) {
      statusEl.textContent = `✅ Conectado a ${result.account?.name || server}. Moneda: ${result.account?.currency || 'N/A'}`;
      statusEl.style.color = 'var(--up, #4caf50)';
      // Paso 2: seleccionar símbolos
      setTimeout(() => renderMt5Step2(content, source, dialog), 1500);
    } else {
      statusEl.textContent = `❌ ${result.error}`;
      statusEl.style.color = 'var(--down, #f44336)';
    }
  });
}

function renderMt5Step2(content: HTMLElement, source: Mt5DataSource, dialog: HTMLDialogElement): void {
  content.innerHTML = `
    <div class="mt5-step">
      <h3>Paso 2: Seleccionar símbolos</h3>
      <p class="empty-note">Busca y selecciona los símbolos que quieres descargar.</p>
      <div class="mt5-search">
        <input id="mt5SymbolSearch" type="text" placeholder="Buscar símbolo (ej. EUR, XAU, US30)" />
        <button id="mt5SearchBtn" class="ghost">Buscar</button>
      </div>
      <div id="mt5SymbolList" class="mt5-symbols"></div>
      <div class="mt5-actions">
        <button id="mt5Back" class="ghost">Volver</button>
        <button id="mt5Download" class="primary">Descargar seleccionados</button>
      </div>
      <div id="mt5Status" class="mt5-status"></div>
    </div>
  `;

  const selected = new Set<string>();
  const symbolList = content.querySelector('#mt5SymbolList') as HTMLElement;
  const statusEl = content.querySelector('#mt5Status') as HTMLElement;

  async function doSearch(query: string) {
    statusEl.textContent = t('mt5.buscando');
    const symbols = await source.searchSymbols(query || 'EUR');
    if (symbols.length === 0) {
      symbolList.innerHTML = '<p class="empty-note">No se encontraron símbolos.</p>';
      statusEl.textContent = '';
      return;
    }
    symbolList.innerHTML = symbols.map((s) => `
      <label class="mt5-sym-item">
        <input type="checkbox" data-sym="${escapeAttr(s)}" ${selected.has(s) ? 'checked' : ''} />
        <span>${escapeHtml(s)}</span>
      </label>
    `).join('');

    symbolList.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        const sym = (e.target as HTMLInputElement).dataset.sym!;
        if ((e.target as HTMLInputElement).checked) selected.add(sym);
        else selected.delete(sym);
      });
    });
    statusEl.textContent = `${symbols.length} símbolos encontrados.`;
  }

  // Búsqueda inicial
  void doSearch('EUR');

  content.querySelector('#mt5SearchBtn')?.addEventListener('click', () => {
    const q = (content.querySelector('#mt5SymbolSearch') as HTMLInputElement).value;
    void doSearch(q);
  });

  content.querySelector('#mt5SymbolSearch')?.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') {
      const q = (e.target as HTMLInputElement).value;
      void doSearch(q);
    }
  });

  content.querySelector('#mt5Back')?.addEventListener('click', () => {
    renderMt5Step1(content, source, dialog);
  });

  content.querySelector('#mt5Download')?.addEventListener('click', async () => {
    if (selected.size === 0) {
      statusEl.textContent = t('mt5.eligeUno');
      statusEl.style.color = 'var(--down, #f44336)';
      return;
    }
    renderMt5Step3(content, source, dialog, [...selected]);
  });
}

function renderMt5Step3(content: HTMLElement, source: Mt5DataSource, dialog: HTMLDialogElement, symbols: string[]): void {
  content.innerHTML = `
    <div class="mt5-step">
      <h3>Paso 3: Descargando datos</h3>
      <p class="empty-note">Descargando M1 de ${symbols.length} símbolo(s)...</p>
      <div id="mt5DownloadList" class="mt5-download-list"></div>
      <div class="mt5-actions">
        <button id="mt5Done" class="primary" disabled>Finalizar</button>
      </div>
    </div>
  `;

  const downloadList = content.querySelector('#mt5DownloadList') as HTMLElement;
  const doneBtn = content.querySelector('#mt5Done') as HTMLButtonElement;

  // Descargar cada símbolo
  (async () => {
    let completed = 0;
    for (const sym of symbols) {
      const item = document.createElement('div');
      item.className = 'mt5-dl-item';
      item.innerHTML = `<span>${escapeHtml(sym)}</span> <span class="mt5-dl-status">Descargando...</span>`;
      downloadList.appendChild(item);
      const statusSpan = item.querySelector('.mt5-dl-status') as HTMLElement;

      try {
        // 30 días de M1, guardados en la biblioteca con su ficha y su licencia.
        // El símbolo del bróker se canoniza (EURUSD.a → EURUSD) para que la
        // caché, la ficha y el gráfico usen un nombre estable.
        const canonical = canonicalSymbol(sym);
        const { record } = await downloadDataset({
          source,
          symbol: canonical,
          fetchSymbol: sym,
          days: 30,
          store: new IndexedDbM1Store(),
          onProgress: ({ bars }) => {
            statusSpan.textContent = t('mt5.velas', { n: num(bars) });
          },
        });
        await store.saveDataset(record);
        // Ficha del activo según el bróker: tick, clase, moneda...
        try {
          const spec = await source.spec(sym);
          await store.saveInstrument(spec);
        } catch {
          // La ficha se infiere después si falla; no bloquea la descarga.
        }
        statusSpan.textContent = t('mt5.listo', { n: num(record.count) });
        statusSpan.style.color = 'var(--up, #4caf50)';
      } catch (e) {
        statusSpan.textContent = `❌ ${e instanceof Error ? e.message : String(e)}`;
        statusSpan.style.color = 'var(--down, #f44336)';
      }
      completed++;
      if (completed === symbols.length) {
        doneBtn.disabled = false;
      }
    }
  })();

  doneBtn.addEventListener('click', () => {
    dialog.close();
    void renderLibrary();
    toast(t('mt5.guardado'));
  });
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
    } else if (fxRates[currency] !== undefined) {
      // Campo vacío o no válido: se olvida el cambio, para no seguir usando uno viejo.
      delete fxRates[currency];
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

const VALID_VIEWS = new Set(['inicio', 'grafico', 'diario', 'biblioteca', 'licencia', 'ajustes']);

function setViewActive(name: string): void {
  if (!VALID_VIEWS.has(name)) name = 'inicio';
  document.querySelectorAll<HTMLElement>('.view').forEach((v) => {
    v.classList.toggle('active', v.id === `view-${name}`);
    v.hidden = v.id !== `view-${name}`;
  });
  document.querySelectorAll<HTMLButtonElement>('.bn-item[data-view]').forEach((b) => {
    b.setAttribute('aria-current', b.dataset.view === name ? 'page' : 'false');
  });
  if (el.masMenu) el.masMenu.hidden = true;
  void store.setMeta('lastView', name).catch(() => undefined);
  if (window.location.hash !== `#${name}`) {
    window.location.hash = `#${name}`;
  }
  if (name === 'grafico') {
    // El gráfico se inicializó oculto; forzamos recálculo de tamaño.
    window.setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
  }
  if (name === 'inicio') {
    void renderHome();
  }
  if (name === 'licencia') {
    void renderLicenseView();
  }
  if (name === 'diario') {
    void renderCoach();
  }
}

/**
 * Conecta el chart con el store `drawings` (C0): restaura los dibujos del
 * símbolo y guarda cada creación, movimiento o borrado con su firma. Sin
 * `coachVisible` no se engancha nada: esos usuarios no tienen coach (§14.1).
 */
async function conectarCapturaDibujos(): Promise<void> {
  const chart = widget?.getChart();
  const actual = dataset;
  if (!chart || !actual || !permisosDe(derecho).coachVisible) return;
  if (capturaChart === chart && capturaDibujos) return;

  capturaDibujos?.desconectar();
  const captura = await conectarDibujos({
    chart: chart as unknown as ChartDibujos,
    symbol: actual.symbol,
    timeframe: String(widget?.getTimeframe() ?? actual.timeframe),
    bars,
    almacen: {
      guardar: (registro) => store.saveDrawing(registro as unknown as store.DrawingRecord),
      listar: (symbol) => store.listDrawings(symbol) as Promise<RegistroDibujo[]>,
      borrar: (id) => store.deleteDrawing(id),
    },
    coachVisible: true,
  });

  // Si mientras cargaba cambió el chart o el derecho, no dejamos oyentes viejos.
  if (widget?.getChart() !== chart || !permisosDe(derecho).coachVisible) {
    captura.desconectar();
    return;
  }
  capturaChart = chart;
  capturaDibujos = captura;
}

async function renderCoach(): Promise<void> {
  const panel = document.getElementById('coachPanel');
  const estadoEl = document.getElementById('coachEstado');
  const insightEl = document.getElementById('coachInsight');
  const accionEl = document.getElementById('coachAccion');
  if (!panel || !estadoEl || !insightEl || !accionEl) return;

  if (!permisosDe(derecho).coachVisible) {
    panel.hidden = true;
    return;
  }

  const trades = await store.listTrades();
  const operaciones: OperacionCerrada[] = trades.map((t) => ({
    resultado: t.pnl > 0 ? 'ganada' : t.pnl < 0 ? 'perdida' : 'breakeven',
    pnl: t.pnl,
  }));
  const analisis = analizarCoach(operaciones);

  panel.hidden = false;
  estadoEl.textContent =
    analisis.confianza === null
      ? t('coach.muestraCorta', { n: analisis.operaciones })
      : t('coach.resumen', {
          n: analisis.operaciones,
          confianza: analisis.confianza,
        });
  insightEl.textContent = analisis.insight ?? t('coach.sinVeredicto');
  accionEl.textContent = analisis.accion ?? '';
}

/**
 * Relee el derecho y repinta todo lo que depende de él.
 *
 * Fail-closed: un fallo de lectura equivale a modo lectura, nunca a acceso
 * total. Se usa al arrancar y cada vez que el diálogo de licencia avisa de un
 * pago o una importación.
 */
async function refrescarDerecho(): Promise<void> {
  let ent: Entitlement | null = null;
  try {
    ent = await estadoLicencia();
  } catch {
    ent = null;
  }
  derecho = ent;

  const permisos = permisosDe(ent);
  el.replay.disabled = !permisos.replay;
  el.libDownload.disabled = !permisos.descargar;
  el.exportBtn.disabled = !permisos.exportar;

  if (!permisos.coachVisible) {
    capturaDibujos?.desconectar();
    capturaDibujos = null;
    capturaChart = null;
  }
  await renderCoach();
  if (permisos.coachVisible) await conectarCapturaDibujos();
}

function viewFromHash(): string {
  const raw = window.location.hash.replace(/^#/, '').trim();
  return VALID_VIEWS.has(raw) ? raw : '';
}

async function renderLicenseView(): Promise<void> {
  const estadoEl = document.getElementById('licViewEstado');
  const detalleEl = document.getElementById('licViewDetalle');
  if (!estadoEl || !detalleEl) return;
  try {
    const e = await estadoLicencia();
    if (e.estado === 'prueba') {
      estadoEl.textContent = t('coach.pruebaActiva');
      detalleEl.textContent = t('coach.detallePruebaDias', { n: e.diasRestantes });
    } else if (e.estado === 'licencia') {
      estadoEl.textContent = t('coach.activa');
      detalleEl.textContent = t('coach.detalleLicencia', { fecha: fecha(e.expiresAt) });
    } else {
      estadoEl.textContent = t('coach.modoLecturaCorto');
      detalleEl.textContent = t('coach.detalleLectura');
    }
  } catch {
    estadoEl.textContent = t('coach.sinDatos');
    detalleEl.textContent = t('coach.todoLocal');
  }
}

async function renderHome(): Promise<void> {
  const container = document.getElementById('homeCards');

  const datasets = await store.listDatasets();
  const activeMeta = await store.getMeta<string>('active');
  const chosen = (activeMeta && datasets.find((d) => d.symbol === activeMeta)) ?? datasets[0];
  const trades = await store.listTrades();
  const s = computeStats(trades, capital);

  let licText = t('coach.sinDatos');
  try {
    const e = await estadoLicencia();
    if (e.estado === 'prueba') licText = t('coach.prueba', { n: e.diasRestantes });
    else if (e.estado === 'licencia')
      licText = t('coach.licenciaHasta', { fecha: fecha(e.expiresAt) });
    else licText = t('coach.modoLectura');
  } catch {
    licText = t('coach.sinDatos');
  }

  const storedAccount = await store.getMeta<string>('accountCurrency');
  const account = storedAccount || 'USD';

  const cards = [
    {
      title: t('card.grafico'),
      state: chosen
        ? t('sub.activo', {
            n: num(chosen.count),
            tf: tfLabel(chosen.timeframe),
            desde: fechaCorta(chosen.from),
            hasta: fechaCorta(chosen.to),
          })
        : t('card.sinActivo'),
      action: t('card.verGrafico'),
      view: 'grafico',
    },
    {
      title: t('card.diario'),
      state: trades.length
        ? t('card.operaciones', { n: trades.length, neto: formatSigned(s.net) })
        : t('card.sinOperaciones'),
      action: t('card.verDiario'),
      view: 'diario',
    },
    {
      title: t('card.biblioteca'),
      state: tn('lib.uno', 'lib.varios', datasets.length),
      action: t('biblio.abrir'),
      view: 'biblioteca',
    },
    {
      title: t('card.descargar'),
      state: t('card.fuentes', { n: 2 }),
      action: t('card.descargarBoton'),
      actionType: 'download',
    },
    {
      title: t('card.licencia'),
      state: licText,
      action: t('card.verLicencia'),
      actionType: 'license',
    },
    {
      title: t('card.ajustes'),
      state: t('card.moneda', { moneda: account }),
      action: t('card.abrirAjustes'),
      view: 'ajustes',
    },
  ];

  const heroStatus = document.getElementById('heroStatus');
  if (heroStatus) {
    heroStatus.textContent = chosen
      ? t('card.velasListas', { symbol: chosen.symbol, n: num(chosen.count) })
      : t('hero.sinActivo');
  }
  const heroCta = document.getElementById('heroCta');
  if (heroCta) {
    if (chosen) {
      heroCta.textContent = t('hero.abrir');
      heroCta.dataset.view = 'grafico';
      delete heroCta.dataset.action;
    } else {
      heroCta.textContent = t('hero.cargar');
      heroCta.dataset.action = 'pick';
      delete heroCta.dataset.view;
    }
  }
  if (container) {
    container.innerHTML = cards
      .map(
        (c, i) => `
      <article class="home-card">
        <span class="k">${String(i + 1).padStart(2, '0')}</span>
        <h2>${escapeHtml(c.title)}</h2>
        <div class="state">${escapeHtml(c.state)}</div>
        <div class="actions">
          <button type="button" ${c.view ? `data-view="${escapeAttr(c.view)}"` : ''} ${c.actionType ? `data-action="${escapeAttr(c.actionType)}"` : ''}>${escapeHtml(c.action)}</button>
        </div>
      </article>`,
      )
      .join('');
  }
}

let cmdkItems: { label: string; hint: string; run: () => void }[] = [];
let cmdkFiltered: { label: string; hint: string; run: () => void }[] = [];
let cmdkActive = 0;

async function populateCmdk(): Promise<void> {
  const datasets = await store.listDatasets();
  const sections = [
    { label: t('nav.inicio'), hint: t('cmdk.inicioHint'), run: () => setViewActive('inicio') },
    { label: t('nav.grafico'), hint: t('cmdk.graficoHint'), run: () => setViewActive('grafico') },
    { label: t('nav.diario'), hint: t('cmdk.diarioHint'), run: () => setViewActive('diario') },
    {
      label: t('nav.biblioteca'),
      hint: t('cmdk.bibliotecaHint'),
      run: () => setViewActive('biblioteca'),
    },
    {
      label: t('card.licencia'),
      hint: t('cmdk.licenciaHint'),
      run: () => void abrirLicencia(),
    },
    { label: t('nav.mas'), hint: t('cmdk.ajustesHint'), run: () => setViewActive('ajustes') },
  ];
  const assets = datasets.map((d) => ({
    label: d.symbol,
    hint: t('cmdk.activo'),
    run: () => {
      void store.setMeta('active', d.symbol).then(() => window.location.reload());
    },
  }));
  cmdkItems = [...sections, ...assets];
}

function renderCmdkList(filter: string): void {
  const q = filter.trim().toLowerCase();
  cmdkFiltered = cmdkItems.filter(
    (i) => !q || i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q),
  );
  if (cmdkActive >= cmdkFiltered.length) cmdkActive = Math.max(0, cmdkFiltered.length - 1);
  if (el.cmdkList) {
    el.cmdkList.innerHTML = cmdkFiltered
      .map(
        (it, idx) =>
          `<button class="cmdk-item ${idx === cmdkActive ? 'active' : ''}" data-idx="${idx}">${escapeHtml(it.label)}<small>${escapeHtml(it.hint)}</small></button>`,
      )
      .join('');
  }
}

function closeCmdk(): void {
  if (el.cmdk) el.cmdk.hidden = true;
}

async function openCmdk(): Promise<void> {
  if (el.cmdk) el.cmdk.hidden = false;
  if (el.cmdkInput) {
    el.cmdkInput.value = '';
    el.cmdkInput.focus();
  }
  cmdkActive = 0;
  await populateCmdk();
  renderCmdkList('');
}

function selectCmdkItem(idx: number): void {
  const item = cmdkFiltered[idx];
  if (!item) return;
  closeCmdk();
  item.run();
}

/** Rellena el selector de Ajustes. Los nombres van en su propio idioma. */
function montarSelectorIdioma(): void {
  const select = document.getElementById('selectorIdioma') as HTMLSelectElement | null;
  if (!select) return;
  const pintar = () => {
    select.innerHTML = IDIOMAS.map(
      (codigo) => `<option value="${codigo}">${NOMBRE_IDIOMA[codigo]}</option>`,
    ).join('');
    select.value = idioma();
  };
  pintar();
  select.addEventListener('change', () => {
    cambiarIdioma(select.value as Idioma);
  });
  // Cambiar de idioma repinta el HTML estático y, aquí, lo que se genera por
  // código: tarjetas de inicio, buscador rápido, diario, licencia y gráfico.
  document.addEventListener('idioma', () => {
    pintar();
    void renderHome();
    void populateCmdk();
    void renderJournal();
    void renderLicenseView();
    const subtitulo = dataset;
    if (subtitulo) {
      el.sub.textContent = t('sub.activo', {
        n: num(subtitulo.count),
        tf: tfLabel(subtitulo.timeframe),
        desde: fechaCorta(subtitulo.from),
        hasta: fechaCorta(subtitulo.to),
      });
    }
  });
}

async function boot(): Promise<void> {
  registrarRecuperacionDeChunks();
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
  el.licenseBtn.addEventListener('click', () => void abrirLicencia());
  el.libClose.addEventListener('click', () => el.lib.close());
  el.corporate.addEventListener('click', onCorporateClick);
  el.libImport.addEventListener('click', () => {
    el.lib.close();
    el.file.click();
  });
  el.libDownload.addEventListener('click', () => {
    el.lib.close();
    openDownload();
  });
  el.dlClose.addEventListener('click', () => el.dl.close());
  el.dlDone.addEventListener('click', () => el.dl.close());
  el.dlSources.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-source]');
    const id = btn?.dataset.source;
    if (id !== 'binance' && id !== 'fxabsolute') return;
    dlSourceId = id;
    renderDownloadSources();
    void renderDownloadResults(el.dlQuery.value);
  });
  el.dlResults.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-symbol]');
    const symbol = btn?.dataset.symbol;
    if (symbol) void startDownload(symbol);
  });
  el.dlForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void renderDownloadResults(el.dlQuery.value);
  });
  const libMt5 = document.getElementById('libMt5');
  if (libMt5) {
    libMt5.addEventListener('click', () => {
      el.lib.close();
      showMt5Wizard();
    });
  }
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
    if (!permisosDe(derecho).exportar) {
      toast(t('lectura.exportar'));
      return;
    }
    const trades = await store.listTrades();
    const blob = new Blob([JSON.stringify(trades, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `klinario-diario-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  });

  el.replay.addEventListener('click', () => {
    if (!permisosDe(derecho).replay) {
      toast(t('lectura.replay'));
      return;
    }
    if (!widget || !bars.length) {
      toast(t('lectura.cargaActivo'));
      return;
    }
    const start = indexAtOrAfter(visibleFrom || bars[Math.max(0, bars.length - 460)].time);
    widget.replayFrom(start, false);
  });

  // Navegación de la página central (hash router + vistas).
  document.querySelectorAll<HTMLButtonElement>('.bn-item[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.view;
      if (view) setViewActive(view);
    });
  });
  if (el.btnMas) {
    el.btnMas.addEventListener('click', () => {
      if (el.masMenu) el.masMenu.hidden = !el.masMenu.hidden;
    });
  }
  el.masMenu?.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      if (action === 'license') {
        if (el.masMenu) el.masMenu.hidden = true;
        void abrirLicencia();
        return;
      }
      const view = btn.dataset.view;
      if (view) setViewActive(view);
    });
  });
  if (el.btnOpenDiario) {
    el.btnOpenDiario.addEventListener('click', () => {
      el.sheet.showModal();
      void renderJournal();
    });
  }
  if (el.btnOpenBiblioteca) {
    el.btnOpenBiblioteca.addEventListener('click', () => {
      el.lib.showModal();
      void renderLibrary();
    });
  }
  if (el.btnOpenLicencia) {
    el.btnOpenLicencia.addEventListener('click', () => void abrirLicencia());
  }
  window.addEventListener('hashchange', () => {
    const fromHash = viewFromHash();
    if (fromHash) setViewActive(fromHash);
  });

  document.getElementById('homeHero')?.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLButtonElement>(
      'button[data-view], button[data-action]',
    );
    if (!btn) return;
    const view = btn.dataset.view;
    if (view) {
      setViewActive(view);
      return;
    }
    if (btn.dataset.action === 'pick') el.file.click();
  });

  const homeCards = document.getElementById('homeCards');
  homeCards?.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-view], button[data-action]');
    if (!btn) return;
    const view = btn.dataset.view;
    if (view) {
      setViewActive(view);
      return;
    }
    const action = btn.dataset.action;
    if (action === 'download') {
      el.lib.close();
      openDownload();
    } else if (action === 'license') {
      void abrirLicencia();
    }
  });

  // Búsqueda rápida ⌘K / Ctrl+K.
  window.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (el.cmdk && el.cmdk.hidden) void openCmdk();
      else closeCmdk();
      return;
    }
    if (!el.cmdk || el.cmdk.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeCmdk();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      cmdkActive = Math.min(cmdkActive + 1, cmdkFiltered.length - 1);
      renderCmdkList(el.cmdkInput.value);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      cmdkActive = Math.max(cmdkActive - 1, 0);
      renderCmdkList(el.cmdkInput.value);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      selectCmdkItem(cmdkActive);
      return;
    }
  });
  el.cmdkInput?.addEventListener('input', () => renderCmdkList(el.cmdkInput.value));
  el.cmdkList?.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('.cmdk-item');
    if (!btn) return;
    selectCmdkItem(Number(btn.dataset.idx));
  });
  el.cmdk?.addEventListener('click', (event) => {
    if (event.target === el.cmdk) closeCmdk();
  });

  // Tras pagar o importar un .lic, el diálogo avisa y se repinta el derecho
  // sin recargar. La API de test solo se publica con ?e2e=1 o en desarrollo.
  window.addEventListener('klinario:licencia', () => void refrescarDerecho());
  instalarTestApi(() => ({ widget, chart: widget?.getChart() ?? null, paper, bars, store }));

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

  // Gating por derecho de uso: fail-closed. Si el registro no se puede leer,
  // la app sigue abierta pero sin replay, descarga, exportación ni coach.
  await refrescarDerecho();

  // Vista inicial: hash > última vista guardada > inicio.
  const initialFromHash = viewFromHash();
  const storedLastView = await store.getMeta<string>('lastView');
  const initialView =
    initialFromHash ||
    (typeof storedLastView === 'string' && storedLastView ? storedLastView : 'inicio');
  setViewActive(initialView);
  montarSelectorIdioma();
  iniciarHero3D();

  if (import.meta.env.PROD) {
    const solicitarActualizacion = registrarServiceWorker({
      mostrar: () => {
        el.pwaUpdate.hidden = false;
      },
      ocupado: () => {
        el.pwaUpdateBtn.disabled = true;
        el.pwaUpdateBtn.textContent = t('pwa.actualizando');
      },
    });
    el.pwaUpdateBtn.addEventListener('click', () => solicitarActualizacion?.());
  }
}

void boot();

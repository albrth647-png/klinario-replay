/**
 * Orquestador del diario.
 *
 * Dueño de la ficha del instrumento, del capital, de la divisa de la cuenta y
 * de los tipos de cambio; y del alta de operaciones cerradas. El gráfico le
 * avisa de cada fill; el resto de departamentos solo lee su API.
 */

import type { FillEvent, TradingPosition } from '@tradecanvas/chart';

import { porId } from '../../app/dom';
import type { Dep, JournalApi } from '../../app/ports';
import type { TradeRecord } from '../../data/db';
import {
  applyCosts,
  hasCosts,
  normalizeSpec,
  type InstrumentSpec,
} from '../../data/instruments';
import { analizarCoach, type OperacionCerrada } from '../../coach/coach';
import { t } from '../../i18n/t.ts';
import { computeTradePnl } from '../../shared/pnl';
import { renderDiario, SESSION_PRESETS } from './view';

type OpenPosition = {
  id: string;
  entry: number;
  sl?: number;
  tp?: number;
  quantity: number;
  side: 'buy' | 'sell';
  openedAt: number;
  mfe: number;
  mae: number;
};

export function crearDiario(ctx: Dep): JournalApi {
  let ficha: InstrumentSpec | null = null;
  let capital = 1_000;
  let accountCurrency = 'USD';
  const fxRates: Record<string, number> = {};
  /** Posiciones vivas por id: el gráfico puede tener más de una abierta a la vez. */
  const openPositions = new Map<string, OpenPosition>();
  /** Ids ya anotados, para no duplicar si llega un segundo fill del mismo cierre. */
  const loggedPositions = new Set<string>();
  let lastJournalPaint = 0;

  /**
   * Tipo de cambio a la moneda de la cuenta. Devuelve `undefined` cuando falta: la
   * operación se guarda sin tasa y el diario avisa, en vez de sumarla como si
   * fuera 1:1 sin decirlo.
   */
  function tipoCambio(moneda?: string): number | undefined {
    if (!moneda || moneda === accountCurrency) return 1;
    const rate = fxRates[moneda];
    return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : undefined;
  }

  async function render(): Promise<void> {
    const { dom, chart, store } = ctx();
    const trades = await store.listTrades();
    renderDiario(dom, {
      trades,
      capital,
      ficha,
      accountCurrency,
      fxRates,
      posiciones: chart.chart()?.getPositions() ?? [],
      markPrice: chart.precioMarca(),
      tipoCambio,
    });
    // El panel del coach se repinta con el mismo lote de operaciones: sin otra
    // lectura de IndexedDB y sin quedarse oculto al abrir el diario.
    await renderCoach(trades);
  }

  function renderLimitado(): void {
    const { dom } = ctx();
    if (!dom.sheet.open) return;
    const now = performance.now();
    if (now - lastJournalPaint < 400) return;
    lastJournalPaint = now;
    void render();
  }

  async function refreshBadge(): Promise<void> {
    const { dom, store } = ctx();
    const trades = await store.listTrades();
    dom.opsBadge.textContent = String(trades.length);
    dom.opsBadge.hidden = trades.length === 0;
  }

  async function registrarFill(event: FillEvent): Promise<void> {
    const { dom, estado, store, bus } = ctx();
    const key = event.positionId ?? event.orderId;
    const known = openPositions.get(key);

    // Se abre cuando no hay posición previa con ese id; se cierra cuando la hay y el
    // fill va al lado contrario (o el motivo lo dice). Así no dependemos de que el
    // adaptador rellene `pnl`, que es lo que dejaba cierres sin anotar.
    const closing = known
      ? known.side !== event.side
      : event.reason === 'close' ||
        event.reason === 'stopLoss' ||
        event.reason === 'takeProfit' ||
        event.reason === 'reverse';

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
      if (dom.sheet.open) await render();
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
    const spec = ficha;
    const multiplier = spec?.multiplier ?? 1;
    const fallback =
      (event.price - position.entry) * quantity * (position.side === 'buy' ? 1 : -1);
    const enginePnl =
      typeof event.pnl === 'number' && Number.isFinite(event.pnl) ? event.pnl : fallback;

    // A coste cero se conserva la fórmula de siempre: el resultado solo cambia cuando
    // la ficha tiene spread, deslizamiento o comisiones configurados.
    const costs =
      spec && hasCosts(spec)
        ? applyCosts({
            side: position.side,
            entry: position.entry,
            exit: event.price,
            quantity,
            spec,
            fxRate: tipoCambio(spec.currency),
          })
        : null;
    const entryNet = costs?.entry ?? position.entry;
    const exitNet = costs?.exit ?? event.price;
    const pnl = costs?.pnl ?? enginePnl * multiplier;
    const risk =
      position.sl !== undefined ? Math.abs(entryNet - position.sl) * quantity * multiplier : 0;
    // El diario guarda en divisa del instrumento; el R y lo que se pinta se
    // calculan en divisa de cuenta con un único conversor.
    const cuenta = computeTradePnl({
      pnl,
      fees: costs?.fees,
      risk,
      fxRate: tipoCambio(spec?.currency),
    });
    const trade: TradeRecord = {
      symbol: estado.get().dataset?.symbol ?? '',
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
      fxRate: tipoCambio(spec?.currency),
      openedAt: position.openedAt,
      closedAt: event.time,
      reason: event.reason ?? 'close',
    };
    openPositions.delete(key);
    await store.addTrade(trade);
    await refreshBadge();
    if (dom.sheet.open) await render();
    bus.emit('journal:changed', { total: (await store.listTrades()).length });
  }

  async function renderCoach(lote?: readonly TradeRecord[]): Promise<void> {
    const { license, store } = ctx();
    const panel = porId('coachPanel');
    const estadoEl = porId('coachEstado');
    const insightEl = porId('coachInsight');
    const accionEl = porId('coachAccion');
    if (!panel || !estadoEl || !insightEl || !accionEl) return;

    if (!license.permisos().coachVisible) {
      panel.hidden = true;
      return;
    }

    const trades = lote ?? (await store.listTrades());
    const operaciones: OperacionCerrada[] = trades.map((trade) => ({
      resultado:
        trade.pnl > 0 ? 'ganada' : trade.pnl < 0 ? 'perdida' : 'breakeven',
      pnl: trade.pnl,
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

  function cambiarFicha(spec: InstrumentSpec | null): void {
    ficha = spec;
  }

  /** Excursiones máximas (MFE/MAE): se miden con el máximo y el mínimo de la vela. */
  function actualizarExcursiones(bar: { high: number; low: number }): void {
    const multiplier = ficha?.multiplier ?? 1;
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

  /** Mantiene el SL/TP anotados al día cuando el gráfico los mueve. */
  function sincronizarPosiciones(posiciones: readonly TradingPosition[]): void {
    for (const live of posiciones) {
      const tracked = openPositions.get(live.id);
      if (!tracked) continue;
      tracked.sl = live.stopLoss;
      tracked.tp = live.takeProfit;
    }
  }

  function onSpecChange(event: Event): void {
    const { store } = ctx();
    const target = event.target as HTMLElement | null;
    const key = target?.dataset.spec;
    if (!key || !ficha) return;
    if (key === 'session') {
      const select = target as HTMLSelectElement;
      const preset = SESSION_PRESETS[select.value];
      if (!preset) return;
      ficha = normalizeSpec({
        ...ficha,
        session: preset.session,
        timezone: preset.timezone,
        sessions: preset.sessions,
      });
      const siguiente = ficha;
      void store.saveInstrument(siguiente).then(() => {
        ctx().bus.emit('instrument:changed', { symbol: siguiente.symbol });
      });
      return;
    }
    const input = target as HTMLInputElement;
    const value = Number.parseFloat((input?.value ?? '').replace(',', '.'));
    const required = key === 'tickSize' || key === 'multiplier';
    if (!Number.isFinite(value) || value < 0 || (required && value === 0)) {
      void render();
      return;
    }
    ficha = normalizeSpec({ ...ficha, [key]: value });
    void store.saveInstrument(ficha).then(() => render());
  }

  function onPortfolioChange(event: Event): void {
    const { store } = ctx();
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.dataset.portfolio === 'account') {
      accountCurrency = (target as HTMLSelectElement).value || accountCurrency;
      void store.setMeta('accountCurrency', accountCurrency).then(() => void render());
      return;
    }
    const currency = target.dataset.fx;
    if (!currency) return;
    const value = Number.parseFloat(
      ((target as HTMLInputElement).value ?? '').replace(',', '.'),
    );
    if (Number.isFinite(value) && value > 0) {
      fxRates[currency] = value;
      void store.setMeta('fxRates', fxRates).then(() => void render());
    } else if (fxRates[currency] !== undefined) {
      // Campo vacío o no válido: se olvida el cambio, para no seguir usando uno viejo.
      delete fxRates[currency];
      void store.setMeta('fxRates', fxRates).then(() => void render());
    }
  }

  async function exportar(): Promise<void> {
    const { license, store } = ctx();
    if (!license.permisos().exportar) {
      ctx().shell.toast(t('lectura.exportar'));
      return;
    }
    const trades = await store.listTrades();
    const blob = new Blob([JSON.stringify(trades, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `klinario-diario-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function borrar(): Promise<void> {
    const { bus, store } = ctx();
    if (!window.confirm('¿Borrar todo el diario de operaciones?')) return;
    await store.clearTrades();
    await refreshBadge();
    await render();
    bus.emit('journal:changed', { total: 0 });
  }

  function montar(): void {
    const { dom, bus, license } = ctx();
    // El diario repinta su propia puerta cuando cambia el derecho.
    bus.on('license:changed', () => {
      dom.exportBtn.disabled = !license.permisos().exportar;
      void renderCoach();
    });
    dom.ops.addEventListener('click', () => abrir());
    dom.btnOpenDiario?.addEventListener('click', () => abrir());
    dom.instrument.addEventListener('change', onSpecChange);
    dom.capitalChips.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-capital]');
      if (!btn) return;
      capital = Number(btn.dataset.capital) || capital;
      void ctx().store.setMeta('capital', capital).then(() => render());
    });
    dom.sheetClose.addEventListener('click', () => dom.sheet.close());
    dom.tradeList.addEventListener('change', onPortfolioChange);
    dom.tradeList.addEventListener('input', onPortfolioChange);
    dom.wipe.addEventListener('click', () => void borrar());
    dom.exportBtn.addEventListener('click', () => void exportar());
  }

  function abrir(): void {
    const { dom } = ctx();
    dom.sheet.showModal();
    void render();
  }

  /** Carga el capital y los tipos de cambio persistidos. Se llama al arrancar. */
  async function hidratar(): Promise<void> {
    const { store } = ctx();
    const storedCapital = await store.getMeta<number>('capital');
    if (typeof storedCapital === 'number' && storedCapital > 0) capital = storedCapital;
    const storedAccount = await store.getMeta<string>('accountCurrency');
    if (typeof storedAccount === 'string' && storedAccount) accountCurrency = storedAccount;
    const storedFx = await store.getMeta<Record<string, number>>('fxRates');
    if (storedFx && typeof storedFx === 'object') {
      for (const [k, v] of Object.entries(storedFx)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) fxRates[k] = v;
      }
    }
  }

  return {
    montar,
    abrir,
    render,
    renderLimitado,
    refreshBadge,
    registrarFill,
    renderCoach,
    ficha: () => ficha,
    usarFicha: cambiarFicha,
    actualizarExcursiones,
    sincronizarPosiciones,
    exportar,
    borrar,
    capital: () => capital,
    hidratar,
  };
}

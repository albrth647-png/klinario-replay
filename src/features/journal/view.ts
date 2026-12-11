/**
 * Vista del diario: ficha del instrumento, capital, estadísticas y operaciones.
 *
 * Recibe datos ya calculados; no lee estado global ni toca el gráfico.
 */

import type { TradingPosition } from '@tradecanvas/chart';

import type { Nodos } from '../../app/dom';
import type { TradeRecord } from '../../data/db';
import {
  assetClassLabel,
  sessionLabel,
  type InstrumentSession,
  type InstrumentSpec,
} from '../../data/instruments';
import { num, t } from '../../i18n/t.ts';
import { escapeAttr, escapeHtml } from '../../shared/html';
import { computeTradePnl } from '../../shared/pnl';
import { computeStats, formatDate, formatMoney, formatPrice, formatSigned } from './model';

function statCard(label: string, value: string, tone?: 'pos' | 'neg'): string {
  return `<div><span>${escapeHtml(label)}</span><strong class="${tone ?? ''}">${escapeHtml(value)}</strong></div>`;
}

type SpecField =
  | 'tickSize'
  | 'multiplier'
  | 'minQuantity'
  | 'spread'
  | 'commission'
  | 'slippageTicks';

export const SPEC_FIELDS: Array<[string, SpecField]> = [
  [t('spec.tick'), 'tickSize'],
  [t('spec.multiplicador'), 'multiplier'],
  [t('spec.loteMin'), 'minQuantity'],
  [t('spec.spread'), 'spread'],
  [t('spec.comision'), 'commission'],
  [t('spec.desliz'), 'slippageTicks'],
];

export const SESSION_PRESETS: Record<
  string,
  { session: InstrumentSpec['session']; timezone: string; sessions?: InstrumentSession[] }
> = {
  '24x7': { session: '24x7', timezone: 'UTC', sessions: undefined },
  'forex': {
    session: 'forex',
    timezone: 'UTC',
    sessions: [{ start: '00:00', end: '23:59', days: [1, 2, 3, 4, 5] }],
  },
  'equity-us': {
    session: 'equity',
    timezone: 'America/New_York',
    sessions: [{ start: '09:30', end: '16:00', days: [1, 2, 3, 4, 5] }],
  },
  'equity-eu': {
    session: 'custom',
    timezone: 'Europe/Berlin',
    sessions: [{ start: '09:00', end: '17:30', days: [1, 2, 3, 4, 5] }],
  },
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

export function renderInstrument(dom: Nodos, spec: InstrumentSpec | null): void {
  if (!spec) {
    dom.instrument.innerHTML = '';
    return;
  }
  const sessionKey = sessionKeyOf(spec);
  const sessionOptions = [
    ['24x7', '24/7'],
    ['forex', t('ses.forex')],
    ['equity-us', t('ses.equityUs')],
    ['equity-eu', t('ses.equityEu')],
  ]
    .map(
      ([key, label]) =>
        `<option value="${key}"${key === sessionKey ? ' selected' : ''}>${label}</option>`,
    )
    .join('');
  dom.instrument.innerHTML = `<p class="open-note">${t('ops.instrumento')} · ${escapeHtml(spec.symbol)}</p>
    <p class="spec-meta">${assetClassLabel(spec.assetClass)} · ${sessionLabel(spec)} · ${escapeHtml(spec.currency)}</p>
    <label class="spec-session"><span>Sesión</span><select data-spec="session">${sessionOptions}</select></label>
    <div class="spec-grid">${SPEC_FIELDS.map(
      ([label, key]) =>
        `<label><span>${escapeHtml(label)}</span><input data-spec="${key}" inputmode="decimal" value="${escapeAttr(spec[key])}" aria-label="${escapeAttr(label)}"></label>`,
    ).join('')}</div>
    <p class="spec-hint">${t('ops.ajusta')}</p>`;
}

const CAPITALS = [50, 100, 200, 500, 1_000, 5_000, 10_000] as const;

export function renderCapital(dom: Nodos, capital: number): void {
  dom.capitalChips.innerHTML = CAPITALS.map(
    (value) =>
      `<button type="button" data-capital="${value}" class="${value === capital ? 'on' : ''}">$${num(value)}</button>`,
  ).join('');
}

export type DatosDiario = {
  trades: TradeRecord[];
  capital: number;
  ficha: InstrumentSpec | null;
  accountCurrency: string;
  fxRates: Record<string, number>;
  posiciones: TradingPosition[];
  markPrice: number;
  /** Tipo de cambio saneado a la divisa de la cuenta. */
  tipoCambio(moneda?: string): number | undefined;
  /** MFE/MAE solo con coach (Precisión en adelante); sin derecho se ocultan al pintar (los datos se siguen guardando). */
  mostrarExcursiones: boolean;
};

export function renderDiario(dom: Nodos, datos: DatosDiario): void {
  const { trades, capital, ficha, accountCurrency, fxRates, posiciones, markPrice } = datos;
  renderInstrument(dom, ficha);
  renderCapital(dom, capital);

  const s = computeStats(trades, capital);
  const pf = s.profitFactor === null ? '—' : s.profitFactor.toFixed(2);
  dom.stats.innerHTML = [
    statCard(t('ops.capitalStat'), formatMoney(s.capital)),
    statCard('Equity', formatMoney(s.equity), s.equity >= s.capital ? 'pos' : 'neg'),
    statCard('Neto', formatSigned(s.net), s.net >= 0 ? 'pos' : 'neg'),
    statCard('Costes', s.fees > 0 ? formatMoney(-s.fees) : '—', s.fees > 0 ? 'neg' : undefined),
    statCard(t('stat.rentab'), `${formatSigned(s.returnPct, 1)}%`, s.returnPct >= 0 ? 'pos' : 'neg'),
    // Paso 5: R total junto a R medio — el total cuenta la historia, el medio el ritmo.
    statCard(
      t('stat.rTotal'),
      s.rTotal === null ? '—' : formatSigned(s.rTotal, 2),
      (s.rTotal ?? 0) >= 0 ? 'pos' : 'neg',
    ),
    statCard('Ops', String(s.trades)),
    statCard(t('stat.aciertos'), `${s.winRate.toFixed(0)}%`),
    statCard(t('stat.pf'), pf),
    statCard(
      t('stat.rMedio'),
      s.rAverage === null ? '—' : formatSigned(s.rAverage, 2),
      (s.rAverage ?? 0) >= 0 ? 'pos' : 'neg',
    ),
    statCard(t('stat.racha'), String(s.maxStreak)),
  ].join('');

  // Cartera multi-mercado: moneda de la cuenta y tipos de cambio.
  const currencies = new Set<string>();
  for (const trade of trades) if (trade.currency) currencies.add(trade.currency);
  if (ficha?.currency) currencies.add(ficha.currency);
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
  const openHtml = posiciones.length
    ? `<p class="open-note">Abiertas · ${posiciones.length}</p>${posiciones
        .map((p) => {
          const qty = p.quantity || 1;
          const multiplicador = ficha?.multiplier ?? 1;
          const abierta = markPrice
            ? computeTradePnl({
                pnl: (markPrice - p.entryPrice) * qty * (p.side === 'buy' ? 1 : -1) * multiplicador,
                fxRate: datos.tipoCambio(ficha?.currency),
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
    dom.tradeList.innerHTML = `${portfolioHtml}${openHtml}<p class="empty-note">${
      posiciones.length ? t('ops.cierra') : t('ops.vacio')
    }</p>`;
    return;
  }

  dom.tradeList.innerHTML =
    portfolioHtml +
    openHtml +
    trades
      .slice()
      .reverse()
      .map((trade) => {
        const cuenta = computeTradePnl(trade);
        const tone = cuenta.net >= 0 ? 'pos' : 'neg';
        const r = cuenta.r === null ? '' : ` · ${formatSigned(cuenta.r, 2)}R`;
        const fees = cuenta.fees > 0 ? ` · costes ${formatMoney(-cuenta.fees)}` : '';
        const mfe =
          datos.mostrarExcursiones && trade.mfe !== undefined
            ? ` · MFE ${formatSigned(trade.mfe * cuenta.rate)}`
            : '';
        const mae =
          datos.mostrarExcursiones && trade.mae !== undefined
            ? ` · MAE ${formatSigned(-(trade.mae * cuenta.rate))}`
            : '';
        const intentParts = [
          ...(trade.setup ? [`${t('trade.setup')}: ${trade.setup}`] : []),
          ...(trade.invalidacion ? [`${t('trade.invalidacion')}: ${trade.invalidacion}`] : []),
          ...(trade.nota ? [`${t('trade.nota')}: ${trade.nota}`] : []),
        ];
        const intent = intentParts.length
          ? `<p class="intent">${intentParts.map((x) => escapeHtml(x)).join(' · ')}</p>`
          : '';
        return `<article class="trade">
        <div><b>${trade.side === 'buy' ? 'Compra' : 'Venta'}</b> <span class="meta">${formatPrice(trade.entry)} → ${formatPrice(trade.exit)}${r}${fees}${mfe}${mae}</span></div>
        <div class="pnl ${tone}">${formatSigned(cuenta.net)}</div>
        <span class="tag">${escapeHtml(trade.reason)}</span>
        <span class="meta" style="text-align:right">${formatDate(trade.closedAt)}</span>
        ${intent}
      </article>`;
      })
      .join('');
}

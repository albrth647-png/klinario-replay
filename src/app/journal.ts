import type { TradeRecord } from '../data/db';
import { locale } from '../i18n/t.ts';

export type Stats = {
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  capital: number;
  equity: number;
  returnPct: number;
  net: number;
  fees: number;
  grossWin: number;
  grossLoss: number;
  profitFactor: number | null;
  rTotal: number;
  rAverage: number | null;
  best: number | null;
  worst: number | null;
  maxStreak: number;
  maxDrawdown: number;
  byReason: Record<string, number>;
  /** Operaciones de otra divisa sin tipo de cambio: sus cifras van a 1:1. */
  sinCambio: number;
};

export function computeStats(trades: TradeRecord[], capital = 0): Stats {
  const rateOf = (t: TradeRecord) => (typeof t.fxRate === 'number' && Number.isFinite(t.fxRate) && t.fxRate > 0 ? t.fxRate : 1);
  const pnlOf = (t: TradeRecord) => t.pnl * rateOf(t);
  const wins = trades.filter((t) => pnlOf(t) > 0);
  const losses = trades.filter((t) => pnlOf(t) < 0);
  const grossWin = wins.reduce((sum, t) => sum + pnlOf(t), 0);
  const grossLoss = Math.abs(losses.reduce((sum, t) => sum + pnlOf(t), 0));
  const net = trades.reduce((sum, t) => sum + pnlOf(t), 0);
  const fees = trades.reduce((sum, t) => sum + (t.fees ?? 0) * rateOf(t), 0);
  const withR = trades.filter((t) => t.r !== null && Number.isFinite(t.r));
  const rTotal = withR.reduce((sum, t) => sum + (t.r as number), 0);

  // Racha, curva y extremos van en la misma unidad que `net` (divisa de la
  // cuenta). Si una operación está en otra divisa y no se convierte, el
  // drawdown y el neto no cuadrarían entre sí.
  let streak = 0;
  let maxStreak = 0;
  for (const trade of trades) {
    if (pnlOf(trade) > 0) {
      streak = Math.max(1, streak + 1);
      maxStreak = Math.max(maxStreak, streak);
    } else {
      streak = 0;
    }
  }

  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  for (const trade of trades) {
    equity += pnlOf(trade);
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
  }

  // reduce en vez de Math.max(...array): con muchas operaciones el spread
  // desborda la pila de llamadas.
  let best: number | null = null;
  let worst: number | null = null;
  for (const trade of trades) {
    const valor = pnlOf(trade);
    if (best === null || valor > best) best = valor;
    if (worst === null || valor < worst) worst = valor;
  }

  const sinCambio = trades.filter(
    (t) => !(typeof t.fxRate === 'number' && Number.isFinite(t.fxRate) && t.fxRate > 0),
  ).length;

  const byReason: Record<string, number> = {};
  for (const trade of trades) byReason[trade.reason] = (byReason[trade.reason] ?? 0) + 1;

  const finalEquity = capital + net;

  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
    capital,
    equity: finalEquity,
    returnPct: capital > 0 ? (net / capital) * 100 : 0,
    net,
    fees,
    grossWin,
    grossLoss,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    rTotal,
    rAverage: withR.length ? rTotal / withR.length : null,
    best,
    worst,
    maxStreak,
    maxDrawdown,
    byReason,
    sinCambio,
  };
}

export function formatPrice(value: number, digits = 2): string {
  return new Intl.NumberFormat(locale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatSigned(value: number, digits = 2): string {
  const sign = value > 0 ? '+' : '';
  return sign + formatPrice(value, digits);
}

export function formatMoney(value: number): string {
  const sign = value < 0 ? '-' : '';
  const cifra = new Intl.NumberFormat(locale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(value));
  return `${sign}$${cifra}`;
}

export function formatDate(ms: number): string {
  // `Intl` lanza `RangeError` con una marca inválida; antes devolvía «Invalid Date».
  if (!Number.isFinite(ms)) return '—';
  return new Intl.DateTimeFormat(locale(), {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

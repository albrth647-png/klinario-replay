/**
 * P&L en divisa de cuenta.
 *
 * Las operaciones se guardan con neto, costes y riesgo en la **divisa del
 * instrumento**; el diario y las estadísticas se muestran en la **divisa de la
 * cuenta**. Esta función es el único punto de conversión: evita que una fila
 * muestre dólares y el equity euros, o que el R se calcule con dos unidades
 * distintas.
 *
 * Es puro y no redondea: el formateo es responsabilidad de la vista.
 */

export type PnlCuenta = {
  /** Resultado neto en divisa de cuenta. */
  net: number;
  /** Costes (spread, deslizamiento y comisión) en divisa de cuenta. */
  fees: number;
  /** Riesgo asumido en divisa de cuenta. */
  risk: number;
  /** R = neto / riesgo, o `null` si no hay riesgo. */
  r: number | null;
  /** Tipo de cambio aplicado (1 si no había uno válido). */
  rate: number;
};

export type ResultadoPnl = {
  pnl: number;
  fees?: number;
  risk?: number;
  fxRate?: number;
};

function finito(valor: number | undefined): number {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : 0;
}

/** Un tipo de cambio ausente, cero, negativo o no finito vale 1. */
export function tipoCambio(fxRate?: number): number {
  return typeof fxRate === 'number' && Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 1;
}

export function computeTradePnl(resultado: ResultadoPnl): PnlCuenta {
  const rate = tipoCambio(resultado.fxRate);
  const net = finito(resultado.pnl) * rate;
  const fees = finito(resultado.fees) * rate;
  const risk = Math.max(0, finito(resultado.risk)) * rate;
  return {
    net,
    fees,
    risk,
    r: risk > 0 ? net / risk : null,
    rate,
  };
}

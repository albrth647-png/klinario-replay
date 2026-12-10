/**
 * Cálculo puro de lotaje y riesgo para el panel de operaciones.
 *
 * La cuenta simulada trabaja en unidades del activo. En forex un lote
 * estándar son 100.000 unidades; en el resto, una unidad es una unidad.
 * `conversion` lleva el dinero de la divisa cotizada a la divisa de la
 * cuenta (1 cuando ya coinciden).
 */

export type DatosRiesgo = {
  entry: number;
  stop: number;
  contractSize: number;
  conversion: number;
};

import { applyCosts, hasCosts, type InstrumentSpec } from '../../data/instruments';

export function contratoPorLote(assetClass: string | undefined): number {
  return assetClass === 'forex' ? 100_000 : 1;
}

/** Dinero que se pierde por lote si el precio recorre `entry → stop`. */
export function riesgoPorLote(datos: DatosRiesgo): number {
  const distancia = Math.abs(datos.entry - datos.stop);
  if (!Number.isFinite(distancia) || distancia <= 0) return 0;
  return distancia * datos.contractSize * datos.conversion;
}

/** Lotaje que arriesga exactamente `riesgo` en dinero de la cuenta. */
export function lotesDesdeRiesgo(riesgo: number, datos: DatosRiesgo): number {
  const porLote = riesgoPorLote(datos);
  if (!(porLote > 0) || !(riesgo > 0)) return 0;
  return riesgo / porLote;
}

/** Dinero arriesgado por un lotaje concreto. */
export function riesgoDesdeLotes(lotes: number, datos: DatosRiesgo): number {
  if (!(lotes > 0)) return 0;
  return lotes * riesgoPorLote(datos);
}

/**
 * Redondeo del lotaje a 2 decimales HACIA ABAJO (regla estándar de sizing:
 * redondear nunca hacia arriba, para que el riesgo real jamás supere el
 * objetivo elegido). Por debajo del mínimo operable se sube al mínimo —
 * ese sobre-riesgo lo cuantifica `excesoPorMinimo` (política B6-A) — pero
 * entre el mínimo y el ideal siempre se corta hacia abajo. La épsilon
 * absorbe el ruido binario (0.29×100 = 28.999…) sin redondear de más.
 */
export function redondearLotes(lotes: number, minimo = 0.01): number {
  if (!Number.isFinite(lotes) || lotes <= 0) return 0;
  const redondeado = Math.floor(lotes * 100 + 1e-9) / 100;
  return Math.max(minimo, redondeado);
}

/**
 * Dinero extra que el lote mínimo fuerza sobre el objetivo (B6/T4-2/D6-2).
 * Si el lote ideal ya alcanza el mínimo, no hay exceso. Política B6-A:
 * avisar sin bloquear — el exceso se muestra y la operación puede seguir.
 */
export function excesoPorMinimo(objetivo: number, datos: DatosRiesgo, minimo = 0.01): number {
  if (!(objetivo > 0)) return 0;
  const ideal = lotesDesdeRiesgo(objetivo, datos);
  if (!(ideal > 0) || ideal >= minimo) return 0;
  return riesgoDesdeLotes(minimo, datos) - objetivo;
}

/**
 * Trailing pedido en ticks de la ficha → distancia en precio para el papel.
 * Sin ticks válidos o sin tickSize no hay trailing (0 = desactivado).
 */
export function trailingDesdeTicks(ticks: number, tickSize: number): number {
  if (!Number.isFinite(ticks) || !Number.isFinite(tickSize) || ticks <= 0 || tickSize <= 0) return 0;
  return ticks * tickSize;
}

export type ResumenCuenta = {
  saldo: number;
  equity: number;
  pnlAbierto: number;
  margenUsado: number;
  margenLibre: number;
  nivelMargen: number | null;
};

/**
 * Paso 3: lectura de la cuenta simulada para el panel del dock.
 *
 * Proyecto el resumen nativo del papel (`balance/equity/unrealisedPnl/
 * marginUsed/freeMargin/marginLevel`) a los nombres de la casa. Sin cuenta
 * (papel sin saldo) refleja el capital del diario como saldo en reposo: la
 * sección Cuenta nunca miente — si el papel no lleva cuenta, se ve el capital
 * que se fijaría al cargar. `nivelMargen` solo existe con margen usado.
 */
export function resumenCuenta(
  cuenta: {
    balance: number;
    equity: number;
    unrealisedPnl: number;
    marginUsed: number;
    freeMargin: number;
    marginLevel?: number;
  } | null,
  capital: number,
): ResumenCuenta {
  const reposo = Number.isFinite(capital) && capital > 0 ? capital : 0;
  if (!cuenta) {
    return {
      saldo: reposo,
      equity: reposo,
      pnlAbierto: 0,
      margenUsado: 0,
      margenLibre: reposo,
      nivelMargen: null,
    };
  }
  const limpio = (v: number): number => (Number.isFinite(v) ? v : 0);
  return {
    saldo: limpio(cuenta.balance),
    equity: limpio(cuenta.equity),
    pnlAbierto: limpio(cuenta.unrealisedPnl),
    margenUsado: limpio(cuenta.marginUsed),
    margenLibre: limpio(cuenta.freeMargin),
    nivelMargen:
      typeof cuenta.marginLevel === 'number' && Number.isFinite(cuenta.marginLevel)
        ? cuenta.marginLevel
        : null,
  };
}

/** Margen que exige una cantidad a un precio: qty × price × multiplier ÷ leverage. */
export function margenNecesario(
  cantidad: number,
  datos: { price: number; multiplier: number; leverage: number },
): number {
  if (!Number.isFinite(cantidad) || !(cantidad > 0)) return 0;
  if (!Number.isFinite(datos.price) || !(datos.price > 0)) return 0;
  if (!Number.isFinite(datos.multiplier) || !(datos.multiplier > 0)) return 0;
  if (!Number.isFinite(datos.leverage) || !(datos.leverage > 0)) return 0;
  return (cantidad * datos.price * datos.multiplier) / datos.leverage;
}

/** Cantidad máxima que deja el margen libre indicado (0 si no cabe ni lo mínimo). */
export function lotesDesdeMargen(datos: {
  price: number;
  multiplier: number;
  leverage: number;
  freeMargin: number;
  contractSize?: number;
  minimo?: number;
}): number {
  const minimo = datos.minimo ?? 0.01;
  if (!Number.isFinite(datos.freeMargin) || !(datos.freeMargin > 0)) return 0;
  if (!Number.isFinite(datos.price) || !(datos.price > 0)) return 0;
  if (!Number.isFinite(datos.multiplier) || !(datos.multiplier > 0)) return 0;
  if (!Number.isFinite(datos.leverage) || !(datos.leverage > 0)) return 0;
  const maxCantidad = (datos.freeMargin * datos.leverage) / (datos.price * datos.multiplier);
  const maxLotes = maxCantidad / (datos.contractSize ?? 1);
  const redondeado = Math.floor(maxLotes * 100) / 100;
  return redondeado >= minimo ? redondeado : 0;
}

/** Hay margen libre para el lotaje pedido, o el aviso que el ticket muestra SIN recortar ni bloquear. */
export type AvisoMargen = {
  /** `true` cuando el lotaje pedido cabe en el margen libre. */
  cabe: boolean;
  /** Margen que exige el lotaje pedido (0 si no hay lotaje válido). */
  necesario: number;
  /** Lote máximo que cabe en el margen libre (0 si ni el mínimo cabe). */
  maximo: number;
};

/**
 * El lotaje del usuario MANDA: el ticket nunca lo recorta ni bloquea el
 * envío por margen (decisión del usuario, 2026-12-10). Solo calcula el
 * aviso: cuánto margen necesita el lotaje pedido frente al libre y lo
 * máximo que cabría. Si no cabe, el papel rechaza al enviar y su mensaje
 * se muestra tal cual — como en un bróker real.
 */
export function avisoMargen(
  lotes: number,
  datos: { price: number; multiplier: number; leverage: number; freeMargin: number; contractSize?: number; minimo?: number },
): AvisoMargen {
  if (!Number.isFinite(lotes) || !(lotes > 0)) return { cabe: true, necesario: 0, maximo: 0 };
  const necesario = margenNecesario(lotes * (datos.contractSize ?? 1), datos);
  const libre = Number.isFinite(datos.freeMargin) && datos.freeMargin > 0 ? datos.freeMargin : 0;
  const maximo = lotesDesdeMargen(datos);
  return { cabe: maximo > 0 && necesario <= libre + 1e-9, necesario, maximo };
}

export type PreviewNiveles = {
  riesgoNeto: number;
  beneficioNeto: number;
  /** Beneficio neto / riesgo neto. `0` cuando el riesgo neto no es positivo. */
  rrNeto: number;
};

/**
 * P&L por nivel ANTES de enviar, con la convención del diario (`applyCosts`).
 *
 * Una sola fuente de costes: el papel no cobra comisión de cuenta y el diario
 * aplica spread/slippage/comisión al cerrar; el preview usa la misma fórmula,
 * así que lo que se ve antes coincide con lo que se registra después. A coste
 * cero de la ficha el neto es el bruto de siempre. La divisa de salida es la
 * del activo (como en `applyCosts` sin `fxRate`): la vista convierte a cuenta
 * con su `conversion()` habitual, igual que ya hacía riesgo/beneficio.
 */
export function previewPorNiveles(entrada: {
  side: 'buy' | 'sell';
  entry: number;
  stopLoss: number;
  takeProfit: number;
  quantity: number;
  spec: InstrumentSpec;
}): PreviewNiveles {
  const { side, entry, stopLoss, takeProfit, quantity, spec } = entrada;
  const valido =
    Number.isFinite(entry) && entry > 0 &&
    Number.isFinite(stopLoss) && stopLoss > 0 &&
    Number.isFinite(takeProfit) && takeProfit > 0 &&
    Number.isFinite(quantity) && quantity > 0;
  if (!valido) return { riesgoNeto: 0, beneficioNeto: 0, rrNeto: 0 };

  if (!hasCosts(spec)) {
    const riesgoNeto = Math.abs(entry - stopLoss) * quantity * spec.multiplier;
    const beneficioNeto = Math.abs(takeProfit - entry) * quantity * spec.multiplier;
    return { riesgoNeto, beneficioNeto, rrNeto: riesgoNeto > 0 ? beneficioNeto / riesgoNeto : 0 };
  }
  const enStop = applyCosts({ side, entry, exit: stopLoss, quantity, spec });
  const enTarget = applyCosts({ side, entry, exit: takeProfit, quantity, spec });
  const riesgoNeto = Math.abs(enStop.pnl);
  const beneficioNeto = Math.max(0, enTarget.pnl);
  return { riesgoNeto, beneficioNeto, rrNeto: riesgoNeto > 0 ? beneficioNeto / riesgoNeto : 0 };
}

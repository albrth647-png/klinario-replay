/**
 * Dinero del programa de referidos, en **USDT enteros**.
 *
 * Los precios del plan de pagos siguen en centavos (`PLANES.centavos`), porque
 * el monto cobrado tiene que coincidir exacto con la tabla o el modo A rechaza
 * el pago. Los centavos se quedan en la capa de cobro: aquí no entran nunca.
 *
 * Regla de cálculo: `ceil(centavos × 20 / 10000)` con aritmética de enteros. El
 * redondeo es al alza, así que el referidor nunca recibe menos del 20 %.
 */

import { PLANES } from '../shared/pago/plans.ts';
import type { PlanId } from '../shared/pago/types.ts';

export const PORCENTAJE_COMISION = 20;

/** Mínimo para ordenar un pago: 10 USDT. */
export const UMBRAL_USDT = 10;

/** USDT en BNB Smart Chain usa 18 decimales, no 6. */
export const DECIMALES_BEP20 = 18;

export const UNIDAD_BEP20 = 10n ** 18n;

/** Comisión del 20 % del primer pago, en USDT enteros y redondeada al alza. */
export function comisionUsdt(plan: PlanId): number {
  const centavos = PLANES[plan].centavos;
  // ceil(a × 20 / 10000) sin coma flotante: (a × 20 + 9999) / 10000.
  return Math.floor((centavos * PORCENTAJE_COMISION + 9999) / 10000);
}

/** Convierte USDT enteros a unidades mínimas de 18 decimales. */
export function aUnidadesMinimas(usdt: number): bigint {
  if (!Number.isInteger(usdt) || usdt < 0) {
    throw new RangeError(`USDT inválido: debe ser un entero no negativo (${usdt})`);
  }
  return BigInt(usdt) * UNIDAD_BEP20;
}

/** Si el saldo ya permite ordenar un pago. */
export function alcanzaUmbral(usdt: number): boolean {
  return usdt >= UMBRAL_USDT;
}

/** Texto para la consola y la app. */
export function formatearUsdt(usdt: number): string {
  return `${usdt} USDT`;
}

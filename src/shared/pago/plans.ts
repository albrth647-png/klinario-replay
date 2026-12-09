/**
 * Planes y precios aprobados (§8 del plan de pagos).
 *
 * Los montos se hardcodean en centavos y se convierten a unidades mínimas con
 * `BigInt`; nunca con coma flotante. `1e18` no cabe en un `Number` exacto y un
 * error de 10¹² en el monto sería un cobro gratis.
 *
 * Solo se mantiene `montoEsperado` porque lo usa `referidos/auditoria.ts`.
 * Los demás helpers del legacy (diasExtraReferido, precioUsdt) se eliminaron
 * junto con el sistema de licencias `.lic`.
 */

import type { Net, PlanId } from './types';

export type Plan = {
  meses: number;
  dias: number;
  /** Precio total del período, en centavos de USDT. */
  centavos: number;
};

export const PLANES: Readonly<Record<PlanId, Plan>> = {
  '1m': { meses: 1, dias: 30, centavos: 999 },
  '3m': { meses: 3, dias: 90, centavos: 2547 },
  '6m': { meses: 6, dias: 180, centavos: 4496 },
  '12m': { meses: 12, dias: 365, centavos: 7792 },
};

/** Unidades mínimas por USDT en cada red. */
export const DECIMALES: Readonly<Record<Net, number>> = { trc20: 6, bep20: 18 };

/** Monto mínimo aceptable del plan en la red, en unidades mínimas. */
export function montoEsperado(plan: PlanId, net: Net): bigint {
  return BigInt(PLANES[plan].centavos) * 10n ** BigInt(DECIMALES[net] - 2);
}



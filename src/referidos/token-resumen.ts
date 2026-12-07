/**
 * Resumen legible de un `.lic` para la UI: plan, ventana de vigencia, equipo
 * y pagos que lo respaldan. No verifica nada; el payload ya viene firmado y
 * comprobado por `verifyToken`.
 */

import type { Net, PlanId, TokenPayload } from '../pago/types';

export type ResumenToken = {
  plan: PlanId;
  issuedAt: number;
  notBefore: number;
  expiresAt: number;
  hwid: string;
  /** `true` si el token no está atado a un equipo. */
  portatil: boolean;
  /** Número de pagos incluidos en el token. */
  pagos: number;
  /** Redes distintas usadas por esos pagos. */
  redes: Net[];
  /** Días del plan, sin extra. */
  dias: number;
  /** Días regalados por referido (0 en los `.lic` viejos). */
  diasExtra: number;
  /** Días que realmente compró el token. */
  diasTotales: number;
  /** Código de quien trajo la venta, si lo hubo. */
  ref?: string;
  /** Código propio del comprador, si el emisor se lo asignó. */
  codigoPropio?: string;
};

export function resumenToken(payload: TokenPayload): ResumenToken {
  const redes = [...new Set(payload.pays.map((p) => p.net))];
  return {
    plan: payload.plan,
    issuedAt: payload.issuedAt,
    notBefore: payload.notBefore,
    expiresAt: payload.expiresAt,
    hwid: payload.hwid,
    portatil: payload.hwid === '',
    pagos: payload.pays.length,
    redes,
    dias: payload.days,
    diasExtra: payload.dias_extra ?? 0,
    diasTotales: payload.days + (payload.dias_extra ?? 0),
    ...(payload.ref !== undefined ? { ref: payload.ref } : {}),
    ...(payload.codigo_propio !== undefined ? { codigoPropio: payload.codigo_propio } : {}),
  };
}

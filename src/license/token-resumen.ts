/**
 * Resumen legible de un `.lic` para la UI: plan, ventana de vigencia, equipo
 * y pagos que lo respaldan. No verifica nada; el payload ya viene firmado y
 * comprobado por `verifyToken`.
 */

import type { Net, PlanId, TokenPayload } from './types';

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
  };
}

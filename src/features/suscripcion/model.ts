/**
 * Modelo del derecho de uso SaaS: una sola fuente de permisos para la app.
 *
 * La vista no decide: pide `permisos()` y pinta. El fail-closed vive en
 * `permisosDe` (sin derecho legible o en lectura, todo lo premium cerrado).
 */

import type { Dep } from '../../app/ports';
import type { Entitlement, Permisos } from '../../shared/entitlement';
import { permisosDe } from '../../shared/entitlement';
import type { PlanId } from '../../shared/pago/types';
import { tieneCuenta } from '../../auth/servidor';
import { servidorConfigurado } from '../../auth/servidor';
import { leerRefPendiente } from '../referidos';
import {
  crearCheckout as crearCheckoutApi,
  leerEntitlement,
  leerPlanes,
  type CheckoutResultado,
  type PlanCompra,
} from './api';

export function permisosVigentes(ctx: Dep): Permisos {
  return permisosDe(ctx().estado.get().derecho);
}

export function derechoVigente(ctx: Dep): Entitlement | null {
  return ctx().estado.get().derecho;
}

export async function leerEstado(): Promise<Entitlement> {
  return leerEntitlement();
}

/**
 * Relee el derecho y emite el hecho.
 *
 * Un fallo de lectura equivale a `null`: modo lectura, nunca acceso total.
 * Los departamentos que pintan gates escuchan el hecho y se repintan.
 */
export async function refrescarDerecho(ctx: Dep): Promise<void> {
  let ent: Entitlement | null = null;
  try {
    ent = await leerEntitlement();
  } catch {
    ent = null;
  }
  const { estado, bus } = ctx();
  estado.set({ derecho: ent });
  bus.emit('entitlement:changed', { derecho: ent });
}

/** Planes de compra vigentes según el servidor; `[]` si no se pueden leer. */
export async function leerPlanesCompra(): Promise<PlanCompra[]> {
  try {
    return await leerPlanes();
  } catch {
    return [];
  }
}

/** Hay servidor configurado en este build (sin el, no hay planes que leer). */
export function hayServidor(): boolean {
  return servidorConfigurado();
}

/** Hay cuenta real (correo, passkey o handoff), no solo sesion de dispositivo. */
export async function hayCuentaReal(): Promise<boolean> {
  try {
    return await tieneCuenta();
  } catch {
    return false;
  }
}

/**
 * Crea la orden de pago de un plan. Solo con cuenta real, nunca con la sesión
 * provisional del dispositivo: el pago queda atado a la cuenta del usuario.
 *
 * Adjunta el código de referido guardado, si lo hay y sigue vigente, tal como
 * promete `capturarRefDesdeUrl`. El servidor decide si ese referido devenga.
 */
export async function crearOrdenPago(planId: PlanId): Promise<CheckoutResultado> {
  let cuentaReal = false;
  try {
    cuentaReal = await tieneCuenta();
  } catch {
    cuentaReal = false;
  }
  if (!cuentaReal) return { ok: false, code: 'sin_cuenta' };

  let ref: string | null = null;
  try {
    const pendiente = await leerRefPendiente(Math.floor(Date.now() / 1000));
    ref = pendiente?.codigo ?? null;
  } catch {
    ref = null;
  }
  return crearCheckoutApi(planId, ref);
}

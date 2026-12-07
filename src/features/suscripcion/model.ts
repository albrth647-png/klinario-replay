/**
 * Modelo del derecho de uso SaaS: una sola fuente de permisos para la app.
 *
 * La vista no decide: pide `permisos()` y pinta. El fail-closed vive en
 * `permisosDe` (sin derecho legible o en lectura, todo lo premium cerrado).
 */

import type { Dep } from '../../app/ports';
import type { Entitlement, Permisos } from '../../shared/entitlement';
import { permisosDe } from '../../shared/entitlement';
import { leerEntitlement } from './api';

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

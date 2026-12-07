/**
 * Orquestador de suscripción: mantiene el derecho de uso al día y lo expone a
 * la app. No pinta ningún modal: el cobro ocurre en el checkout web de ATLOS.
 */

import type { Dep, EntitlementApi } from '../../app/ports';
import type { Entitlement } from '../../shared/entitlement';
import { derechoVigente, leerEstado, permisosVigentes, refrescarDerecho } from './model';

export function crearSuscripcion(ctx: Dep): EntitlementApi {
  return {
    montar(): void {
      // Sin listeners globales: el arranque llama a `refrescar`.
    },
    permisos: () => permisosVigentes(ctx),
    derecho: () => derechoVigente(ctx),
    estado: (): Promise<Entitlement> => leerEstado(),
    refrescar: () => refrescarDerecho(ctx),
  };
}

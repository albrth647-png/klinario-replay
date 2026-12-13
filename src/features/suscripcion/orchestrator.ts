/**
 * Orquestador de suscripción: mantiene el derecho de uso al día y lo expone a
 * la app. No pinta ningún modal: el cobro ocurre en el checkout web de ATLOS.
 *
 * Además del refresco al arrancar (shell) y tras el login (auth), `montar`
 * instala el refresco periódico mientras la app está abierta: cada 6 horas,
 * al volver a primer plano y al recuperar la conexión. Así un vencimiento o
 * revocación en el servidor (o un pago hecho en otra ventana) llega a la app
 * sin tener que cerrarla. Sin red, `refrescarDerecho` cae a la caché firmada
 * o a lectura (fail-closed), nunca a acceso total.
 */

import type { Dep, EntitlementApi } from '../../app/ports';
import type { Entitlement } from '../../shared/entitlement';
import { derechoVigente, leerEstado, permisosVigentes, refrescarDerecho } from './model';
import { abrirPago } from './view';

/** Intervalo del refresco periódico del derecho (6 horas). */
export const INTERVALO_REFRESCO_MS = 6 * 60 * 60 * 1000;

export function crearSuscripcion(ctx: Dep): EntitlementApi {
  let montado = false;

  const refrescarSeguro = (): void => {
    void refrescarDerecho(ctx).catch(() => undefined);
  };

  const alCambiarVisibilidad = (): void => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'visible') refrescarSeguro();
  };

  return {
    montar(): void {
      if (montado) return; // idempotente: un solo temporizador y un juego de listeners
      montado = true;
      setInterval(refrescarSeguro, INTERVALO_REFRESCO_MS);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', alCambiarVisibilidad);
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('online', refrescarSeguro);
      }
    },
    permisos: () => permisosVigentes(ctx),
    derecho: () => derechoVigente(ctx),
    estado: (): Promise<Entitlement> => leerEstado(),
    refrescar: () => refrescarDerecho(ctx),
    abrirPago: () => void abrirPago(),
  };
}

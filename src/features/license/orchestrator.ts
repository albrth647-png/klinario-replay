/**
 * Orquestador de licencia: abre el panel, relee el derecho y pinta la vista de
 * licencia dentro de la app.
 */

import { porId } from '../../app/dom';
import type { Dep, LicenseApi } from '../../app/ports';
import type { Entitlement } from '../../license/entitlement';
import { abrirLicencia, estadoLicencia } from './view';
import { fecha, t } from '../../i18n/t.ts';
import { derechoVigente, leerEstado, permisosVigentes, refrescarDerecho } from './model';

export function crearLicencia(ctx: Dep): LicenseApi {
  async function renderVista(): Promise<void> {
    const estadoEl = porId('licViewEstado');
    const detalleEl = porId('licViewDetalle');
    if (!estadoEl || !detalleEl) return;
    try {
      const e = await estadoLicencia();
      if (e.estado === 'prueba') {
        estadoEl.textContent = t('coach.pruebaActiva');
        detalleEl.textContent = t('coach.detallePruebaDias', { n: e.diasRestantes });
      } else if (e.estado === 'licencia') {
        estadoEl.textContent = t('coach.activa');
        detalleEl.textContent = t('coach.detalleLicencia', { fecha: fecha(e.expiresAt) });
      } else {
        estadoEl.textContent = t('coach.modoLecturaCorto');
        detalleEl.textContent = t('coach.detalleLectura');
      }
    } catch {
      estadoEl.textContent = t('coach.sinDatos');
      detalleEl.textContent = t('coach.todoLocal');
    }
  }

  function montar(): void {
    // Sin listener global: el diálogo recibe `refrescarDerecho` como callback
    // al abrirse (ver `abrir`). Un solo canal, tipado y sin `window`.
  }

  return {
    montar,
    permisos: () => permisosVigentes(ctx),
    derecho: () => derechoVigente(ctx),
    estado: (): Promise<Entitlement> => leerEstado(),
    refrescar: () => refrescarDerecho(ctx),
    abrir: () => abrirLicencia(() => void refrescarDerecho(ctx)),
    renderVista,
  };
}

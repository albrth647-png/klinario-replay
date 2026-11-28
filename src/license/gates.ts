import type { Entitlement } from './entitlement';

/**
 * Permisos efectivos de la app.
 *
 * Fail-closed: sin derecho legible (`null`) todo lo premium queda cerrado. Un
 * objeto incompleto tampoco abre nada por accidente (`=== true`).
 */
export type Permisos = {
  replay: boolean;
  descargar: boolean;
  exportar: boolean;
  coachVisible: boolean;
  /** Sin prueba ni licencia: la app sigue abierta, pero en modo lectura. */
  lectura: boolean;
};

export function permisosDe(derecho: Entitlement | null): Permisos {
  const vigente = derecho?.estado === 'prueba' || derecho?.estado === 'licencia';
  return {
    replay: derecho?.puedeReplay === true,
    descargar: derecho?.puedeDescargar === true,
    exportar: derecho?.puedeExportar === true,
    coachVisible: derecho?.coachVisible === true,
    lectura: !vigente,
  };
}

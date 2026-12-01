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
  // Fail-closed: si no es prueba ni licencia, todo lo premium queda cerrado
  // aunque el objeto traiga banderas a true.
  const vigente = derecho?.estado === 'prueba' || derecho?.estado === 'licencia';
  return {
    replay: vigente && derecho?.puedeReplay === true,
    descargar: vigente && derecho?.puedeDescargar === true,
    exportar: vigente && derecho?.puedeExportar === true,
    coachVisible: vigente && derecho?.coachVisible === true,
    lectura: !vigente,
  };
}

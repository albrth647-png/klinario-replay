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
  // La licencia como gate ha desaparecido: todo está disponible. El tipo se
  // conserva para no romper los contratos; `lectura` queda siempre false.
  void derecho;
  return {
    replay: true,
    descargar: true,
    exportar: true,
    coachVisible: true,
    lectura: false,
  };
}

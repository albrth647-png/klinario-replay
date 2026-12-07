/**
 * Derecho de uso en el modelo SaaS.
 *
 * Este módulo sustituye al antiguo `src/pago/entitlement.ts`: ya no hay prueba
 * local ni `.lic`; el estado llega de `/api/entitlement` (o del modo local
 * mientras no haya servidor configurado). La forma se conserva para que los
 * consumidores (shell, diario, gráfico, coach) no cambien de contrato.
 */

export type EstadoDerecho = 'prueba' | 'licencia' | 'lectura';

export type Entitlement = {
  estado: EstadoDerecho;
  /** Vencimiento del derecho actual, en segundos Unix. */
  expiresAt: number;
  diasRestantes: number;
  puedeReplay: boolean;
  puedeDescargar: boolean;
  puedeExportar: boolean;
  puedeImportar: boolean;
  coachVisible: boolean;
  /** Versión del motor, si el servidor la informa. */
  motor?: number;
  /** Código propio del usuario, para el pie del informe y referidos. */
  codigoPropio?: string;
};

/**
 * Permisos efectivos. Fail-closed: sin derecho legible o en modo lectura,
 * todo lo premium queda cerrado.
 */
export type Permisos = {
  replay: boolean;
  descargar: boolean;
  exportar: boolean;
  coachVisible: boolean;
  lectura: boolean;
};

/** Año 2100: el modo local (sin servidor) mantiene la app desbloqueada. */
export const SIN_VENCIMIENTO = 4_102_444_800;

/** Derecho activo por defecto mientras no hay backend configurado. */
export function entitlementActivo(codigoPropio?: string): Entitlement {
  return {
    estado: 'licencia',
    expiresAt: SIN_VENCIMIENTO,
    diasRestantes: 9999,
    puedeReplay: true,
    puedeDescargar: true,
    puedeExportar: true,
    puedeImportar: true,
    coachVisible: true,
    ...(codigoPropio !== undefined ? { codigoPropio } : {}),
  };
}

export function permisosDe(derecho: Entitlement | null): Permisos {
  if (derecho === null || derecho.estado === 'lectura') {
    return { replay: false, descargar: false, exportar: false, coachVisible: false, lectura: true };
  }
  return { replay: true, descargar: true, exportar: true, coachVisible: true, lectura: false };
}

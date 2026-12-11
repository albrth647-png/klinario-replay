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
  /** Replay completo: cuenta papel con brackets/trailing (Pulso en adelante). */
  puedePapel: boolean;
  /** Script/backtesting semiautomático (Arsenal). */
  puedeScript: boolean;
  /** Puente MT5 (Arsenal). */
  puedeMt5: boolean;
  /** Cupo Esencial: descargar como máximo 1 activo de Binance (símbolo fijo). */
  puedeDescargarUno: boolean;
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
  /** Cupo Esencial de descarga acotada (1 activo Binance) sin descarga plena. */
  descargarUno: boolean;
  exportar: boolean;
  importar: boolean;
  /** Cuenta papel completa (Pulso en adelante); Esencial conserva el replay básico. */
  papel: boolean;
  script: boolean;
  mt5: boolean;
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
    puedePapel: true,
    puedeScript: true,
    puedeMt5: true,
    puedeDescargarUno: false,
    ...(codigoPropio !== undefined ? { codigoPropio } : {}),
  };
}

export function permisosDe(derecho: Entitlement | null): Permisos {
  const cerrado: Permisos = {
    replay: false,
    descargar: false,
    descargarUno: false,
    exportar: false,
    importar: false,
    papel: false,
    script: false,
    mt5: false,
    coachVisible: false,
    lectura: true,
  };
  if (derecho === null || derecho.estado === 'lectura') return cerrado;
  // Caducidad con la misma gracia de 24 h que aplica desdeToken al construir
  // el derecho (api.ts): más allá de la gracia, todo cerrado aunque el objeto
  // todavía diga 'licencia' (S5-5: se reevalúa en cada llamada a permisos()).
  if (derecho.expiresAt <= Date.now() / 1000 - 86_400) return cerrado;
  return {
    replay: derecho.puedeReplay,
    descargar: derecho.puedeDescargar,
    descargarUno: derecho.puedeDescargarUno,
    exportar: derecho.puedeExportar,
    importar: derecho.puedeImportar,
    papel: derecho.puedePapel,
    script: derecho.puedeScript,
    mt5: derecho.puedeMt5,
    coachVisible: derecho.coachVisible,
    lectura: false,
  };
}

/**
 * Resumen de panel del coach.
 *
 * Convierte el análisis agregado en los datos que pinta el diario. No traduce
 * ni toca el DOM: eso queda en el orquestador, que ya tiene el idioma activo.
 *
 * Módulo puro: sin DOM, sin red, sin reloj y sin `Math.random`.
 */

import type { AnalisisDibujos } from './agregador';
import type { ConfianzaCoach } from './coach';
import type { Hallazgo } from './hallazgos';
import type { ParametrosEstrategia } from './tipos';
import type { EstadoVeredicto, Veredicto } from './validar';

export type ClasePanel = 'sin_dibujos' | 'sin_regla' | 'sin_parametros' | 'analizada';

export type ResumenPanel = {
  clase: ClasePanel;
  operaciones: number;
  confianza: ConfianzaCoach | null;
  estado: EstadoVeredicto | null;
  /** Datos para componer la frase en el idioma activo; null si no hay regla. */
  fraseDatos: {
    explicadas: number;
    total: number;
    dibujoId: string;
    firma: string;
    resto: number;
  } | null;
  parametros: ParametrosEstrategia | null;
  hallazgos: Hallazgo[];
  otros: Hallazgo[];
  veredicto: Veredicto | null;
};

export function resumirPanel(analisis: AnalisisDibujos): ResumenPanel {
  const clase: ClasePanel =
    analisis.motivo === 'sin_dibujos'
      ? 'sin_dibujos'
      : analisis.motivo === 'sin_regla'
        ? 'sin_regla'
        : analisis.motivo === 'sin_parametros'
          ? 'sin_parametros'
          : 'analizada';

  return {
    clase,
    operaciones: analisis.inferencia.operaciones,
    confianza: analisis.inferencia.confianza,
    estado: analisis.veredicto?.estado ?? null,
    fraseDatos: analisis.inferencia.regla?.fraseDatos ?? null,
    parametros: analisis.seleccion?.parametros ?? null,
    hallazgos: analisis.hallazgos,
    otros: analisis.otros,
    veredicto: analisis.veredicto,
  };
}

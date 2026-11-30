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
import type { MotivoIntencion, ResultadoIntencion } from './intencion';
import type { ParametrosEstrategia, TipoFirma } from './tipos';
import type { EstadoVeredicto, Veredicto } from './validar';

export type ClasePanel = 'sin_dibujos' | 'sin_regla' | 'sin_parametros' | 'analizada';

/** Plan declarado (`riskReward`/`arrow`) listo para pintar sin jerga. */
export type ResumenIntencion = {
  clase: 'riesgoBeneficio' | 'flecha';
  estado: ResultadoIntencion['estado'];
  operaciones: number;
  coincidentes: number;
  objetivoAlcanzado: number;
  stopAntes: number;
  stopRealMasEstrecho: number;
  motivos: MotivoIntencion[];
  ratio: number | null;
};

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
    tipo: TipoFirma;
    firma: string;
    resto: number;
  } | null;
  parametros: ParametrosEstrategia | null;
  hallazgos: Hallazgo[];
  otros: Hallazgo[];
  veredicto: Veredicto | null;
  intencion: ResumenIntencion | null;
};

export function resumirPanel(analisis: AnalisisDibujos): ResumenPanel {
  const declarada = analisis.intencion;
  const intencion: ResumenIntencion | null =
    declarada && declarada.resultado.clase !== 'ninguna'
      ? {
          clase: declarada.resultado.clase,
          estado: declarada.resultado.estado,
          operaciones: declarada.resultado.operaciones,
          coincidentes: declarada.resultado.coincidentes,
          objetivoAlcanzado: declarada.resultado.objetivoAlcanzado,
          stopAntes: declarada.resultado.stopAntes,
          stopRealMasEstrecho: declarada.resultado.stopRealMasEstrecho,
          motivos: declarada.resultado.motivos,
          ratio: declarada.ratio,
        }
      : null;

  const clase: ClasePanel =
    analisis.motivo === 'sin_dibujos'
      ? 'sin_dibujos'
      : analisis.motivo === 'sin_regla' && intencion
        ? 'analizada'
        : analisis.motivo === 'sin_regla'
          ? 'sin_regla'
          : analisis.motivo === 'sin_parametros'
            ? 'sin_parametros'
            : 'analizada';

  return {
    clase,
    operaciones: analisis.inferencia.operaciones,
    confianza: analisis.inferencia.confianza,
    estado: analisis.veredicto?.estado ?? intencion?.estado ?? null,
    fraseDatos: analisis.inferencia.regla?.fraseDatos ?? null,
    parametros: analisis.seleccion?.parametros ?? null,
    hallazgos: analisis.hallazgos,
    otros: analisis.otros,
    veredicto: analisis.veredicto,
    intencion,
  };
}

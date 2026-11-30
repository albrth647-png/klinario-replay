/**
 * C5 · Informe reproducible del coach.
 *
 * Construye el JSON canónico del §13.2 y su hash. No incluye la hora de
 * creación dentro del hash: el mismo dibujo, los mismos datos y el mismo motor
 * deben dar el mismo hash aunque el informe se genere otro día.
 *
 * Módulo puro: sin DOM, sin red, sin reloj y sin `Math.random`.
 */

import type { Bar } from '../data/csv';
import type { AnalisisDibujos } from './agregador';
import { hashCanonico } from './azar';
import { mapearBarra } from './geometria';
import type { EstadoVeredicto, Veredicto } from './validar';

export type HallazgoInforme = {
  id: string;
  impacto: number;
};

export type DatosInforme = {
  simbolo: string;
  tf: string;
  desde: number;
  hasta: number;
  barras: number;
  hash: string;
};

export type DibujoInforme = {
  tipo: string;
  anclas: Array<{ bar: number; precio: number }>;
  hash: string;
};

export type InferenciaInforme = {
  cobertura: number;
  explicadas: number;
  operaciones: number;
  regla: string;
};

export type InformeCoach = {
  motor: number;
  creado: number;
  datos: DatosInforme;
  dibujo: DibujoInforme;
  firma: string;
  inferencia: InferenciaInforme;
  puertas: Veredicto['puertas'];
  estado: EstadoVeredicto;
  metricas: Veredicto['metricas'];
  hallazgos: HallazgoInforme[];
  seed: number;
  /** Código de referido del informe; no entra en el hash. */
  referido?: string;
  /** `true` si el `.lic` se emitió con otro motor: no se recalcula a ciegas. */
  motor_distinto?: boolean;
  hash: string;
};

export type OpcionesInforme = {
  analisis: AnalisisDibujos;
  bars: Bar[];
  simbolo: string;
  temporalidad: string;
  /** Segundos Unix; no entra en el hash. */
  creado?: number;
  hallazgos?: readonly HallazgoInforme[];
  /** Código de referido; tampoco entra en el hash. */
  referido?: string;
  /** Motor firmado en el `.lic`, para compararlo con el de la app. */
  motorLicencia?: number;
};

/**
 * Devuelve `null` si el análisis no llegó a veredicto: un informe sin regla o
 * sin validación no se puede firmar sin inventar datos.
 */
export function construirInforme(opciones: OpcionesInforme): InformeCoach | null {
  const { analisis, bars } = opciones;
  if (!analisis.veredicto || !analisis.regla || !analisis.dibujo) return null;

  const desde = bars[0]?.time ?? 0;
  const hasta = bars[bars.length - 1]?.time ?? 0;
  const datosBase = {
    simbolo: opciones.simbolo,
    tf: opciones.temporalidad,
    desde,
    hasta,
    barras: bars.length,
  };
  // El hash de datos cubre la serie completa, no solo sus metadatos: dos
  // informes con el mismo símbolo y rango pero precios distintos no son el
  // mismo informe reproducible.
  const hashDatos = hashCanonico({
    ...datosBase,
    serie: bars.map((bar) => [bar.time, bar.open, bar.high, bar.low, bar.close]),
  });

  const ultima = Math.max(0, bars.length - 2);
  const anclas = analisis.dibujo.anchors.map((ancla) => ({
    bar: mapearBarra(bars, ancla.time, ultima) ?? 0,
    precio: ancla.price,
  }));
  const dibujoBase = { tipo: analisis.dibujo.type, anclas };
  const hashDibujo = hashCanonico(dibujoBase);

  const parametros = analisis.regla.parametros;
  const inferencia: InferenciaInforme = {
    cobertura: analisis.inferencia.cobertura,
    explicadas: analisis.inferencia.explicadas,
    operaciones: analisis.inferencia.operaciones,
    regla: `${parametros.familia}|${parametros.entrada}|${parametros.stop}|${parametros.salida}`,
  };
  const hallazgos = [...(opciones.hallazgos ?? analisis.hallazgos)]
    .map((hallazgo) => ({ id: hallazgo.id, impacto: hallazgo.impacto }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const base = {
    motor: analisis.veredicto.version,
    datos: { ...datosBase, hash: hashDatos },
    dibujo: { ...dibujoBase, hash: hashDibujo },
    firma: analisis.inferencia.regla?.firma.texto ?? '',
    inferencia,
    puertas: analisis.veredicto.puertas,
    estado: analisis.veredicto.estado,
    metricas: analisis.veredicto.metricas,
    hallazgos,
    seed: analisis.veredicto.semillas.bootstrap,
  };

  const referido = opciones.referido?.trim();
  const motorDistinto =
    opciones.motorLicencia !== undefined &&
    opciones.motorLicencia !== analisis.veredicto.version;
  return {
    ...base,
    creado: opciones.creado ?? 0,
    ...(referido ? { referido } : {}),
    ...(motorDistinto ? { motor_distinto: true } : {}),
    hash: hashCanonico(base),
  };
}

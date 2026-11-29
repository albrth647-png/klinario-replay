/**
 * Selección determinista de parámetros (§7, §9).
 *
 * La inferencia devuelve una familia y su rejilla corta. Este módulo elige una
 * combinación **solo con la parte de calibración (IS)**, sin mirar el tramo OOS:
 * si la elección usara el OOS, P2 dejaría de ser fuera de muestra y la puerta
 * sería decorativa (§9.1).
 *
 * Módulo puro: sin DOM, sin red, sin reloj y sin `Math.random`.
 */

import type { Bar } from '../data/csv';
import type { DibujoEntrada, Familia, ParametrosEstrategia } from './tipos';
import {
  metricas,
  simularRegla,
  type Direccion,
  type MetricasSimulacion,
} from './validar';

/** Mínimo de operaciones de calibración para preferir una combinación. */
const MIN_OPERACIONES_IS = 5;

export type OpcionesSeleccion = {
  dibujo: DibujoEntrada;
  familia: Familia;
  parametros: readonly ParametrosEstrategia[];
  direccion: Direccion;
  bars: Bar[];
  /** Coste de ida y vuelta en unidades de precio; 0 = sin costes conocidos. */
  costes: number;
  minOperacionesIS?: number;
};

export type EvaluacionParametros = {
  parametros: ParametrosEstrategia;
  is: MetricasSimulacion;
  oos: MetricasSimulacion;
  /** Posición en la rejilla original, para desempatar de forma estable. */
  indice: number;
};

export type SeleccionParametros = {
  parametros: ParametrosEstrategia;
  is: MetricasSimulacion;
  oos: MetricasSimulacion;
  /** Combinaciones evaluadas antes de elegir. */
  evaluados: number;
  /** `true` si ninguna combinación llegó al mínimo de muestra IS. */
  muestraCorta: boolean;
};

function profitFactorParaOrden(metricasIS: MetricasSimulacion): number {
  // Sin pérdidas, el profit factor es `null`; para ordenar vale más que
  // cualquier valor finito, pero se conserva `null` en el resultado.
  return metricasIS.profitFactor === null
    ? Number.POSITIVE_INFINITY
    : metricasIS.profitFactor;
}

/**
 * Orden determinista de la rejilla:
 * 1. mayor expectancy IS;
 * 2. mayor profit factor IS (sin pérdidas primero);
 * 3. más operaciones IS;
 * 4. orden de la rejilla.
 */
function comparar(a: EvaluacionParametros, b: EvaluacionParametros): number {
  if (b.is.expectancy !== a.is.expectancy) return b.is.expectancy - a.is.expectancy;
  const pfA = profitFactorParaOrden(a.is);
  const pfB = profitFactorParaOrden(b.is);
  if (pfB !== pfA) return pfB - pfA;
  if (b.is.operaciones !== a.is.operaciones) return b.is.operaciones - a.is.operaciones;
  return a.indice - b.indice;
}

/**
 * Evalúa la rejilla y devuelve la mejor combinación, o `null` si ninguna
 * produce operaciones en calibración.
 *
 * Se prefiere una combinación con al menos 5 operaciones IS; si ninguna llega,
 * se usa la que más tenga (nunca se inventa una con cero).
 */
export function seleccionarParametros(
  opciones: OpcionesSeleccion,
): SeleccionParametros | null {
  const minimo = Math.max(1, Math.trunc(opciones.minOperacionesIS ?? MIN_OPERACIONES_IS));
  const evaluaciones: EvaluacionParametros[] = [];

  opciones.parametros.forEach((parametros, indice) => {
    if (parametros.familia !== opciones.familia) return;
    const trades = simularRegla(
      opciones.bars,
      {
        dibujo: opciones.dibujo,
        familia: parametros.familia,
        parametros,
        direccion: opciones.direccion,
      },
      { costes: opciones.costes },
    );
    evaluaciones.push({
      parametros,
      is: metricas(trades.filter((trade) => !trade.oos)),
      oos: metricas(trades.filter((trade) => trade.oos)),
      indice,
    });
  });

  if (!evaluaciones.length) return null;

  const conMuestra = evaluaciones.filter((evaluacion) => evaluacion.is.operaciones >= minimo);
  const universo = conMuestra.length
    ? conMuestra
    : evaluaciones.filter((evaluacion) => evaluacion.is.operaciones > 0);
  if (!universo.length) return null;

  universo.sort(comparar);
  const mejor = universo[0]!;
  return {
    parametros: mejor.parametros,
    is: mejor.is,
    oos: mejor.oos,
    evaluados: evaluaciones.length,
    muestraCorta: conMuestra.length === 0,
  };
}

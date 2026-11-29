/**
 * Agregador del coach: dibujo → inferencia → selección → validación → hallazgos.
 *
 * Es el punto que convierte varias piezas puras en un análisis completo. No
 * toca DOM ni IndexedDB; `panel.ts` y el orquestador del diario solo consumen
 * su resultado.
 *
 * Módulo puro: sin DOM, sin red, sin reloj y sin `Math.random`.
 */

import type { Bar } from '../data/csv';
import { calcularGeometria } from './geometria';
import {
  crearHallazgosConOtros,
  type AlternativasHallazgos,
  type Hallazgo,
} from './hallazgos';
import { inferir, type Inferencia, type OperacionInferida } from './inferir';
import { seleccionarParametros, type SeleccionParametros } from './seleccion';
import type { DibujoEntrada, Geometria } from './tipos';
import type { FichaUnidad } from './unidades';
import {
  metricas,
  simularRegla,
  validarRegla,
  type MetricasSimulacion,
  type ReglaSimulada,
  type Veredicto,
} from './validar';

export type MotivoAgregado = 'sin_dibujos' | 'sin_regla' | 'sin_parametros';

export type AnalisisDibujos = {
  inferencia: Inferencia;
  /** Dibujo elegido por la inferencia, si la hubo. */
  dibujo: DibujoEntrada | null;
  geometria: Geometria | null;
  seleccion: SeleccionParametros | null;
  regla: ReglaSimulada | null;
  veredicto: Veredicto | null;
  /** Simulación de la regla sin costes, para H-05. */
  brutas: MetricasSimulacion | null;
  /** Variantes de entrada/salida, para H-07 y H-09. */
  alternativas: AlternativasHallazgos;
  /** Los que se muestran, según el máximo del veredicto. */
  hallazgos: Hallazgo[];
  /** El resto, para el desplegable «otros»; vacío si aparece H-11. */
  otros: Hallazgo[];
  /** `null` cuando el análisis se completó. */
  motivo: MotivoAgregado | null;
};

export type OpcionesAgregado = {
  operaciones: readonly OperacionInferida[];
  dibujos: readonly DibujoEntrada[];
  bars: Bar[];
  /** `null` = ficha desconocida; P3 no se puede aplicar. */
  costes: number | null;
  /** Ficha para traducir distancias a pips/puntos/dólares. */
  ficha?: FichaUnidad | null;
  motor?: number;
  simbolo?: string;
  temporalidad?: string;
  remuestreosAzar?: number;
  remuestreosBootstrap?: number;
};

function fichaDe(opciones: OpcionesAgregado): FichaUnidad {
  return (
    opciones.ficha ?? {
      assetClass: 'generic',
      tickSize: 0.01,
      symbol: opciones.simbolo ?? '',
    }
  );
}

/**
 * Encadena las piezas. Si no hay dibujo válido o la inferencia no concluye, no
 * se valida nada: devolver un veredicto sin regla sería inventarlo.
 */
export function analizarDibujos(opciones: OpcionesAgregado): AnalisisDibujos {
  const inferencia = inferir(opciones.operaciones, opciones.dibujos, opciones.bars);
  const reglaInferida = inferencia.regla;

  if (!reglaInferida) {
    return {
      inferencia,
      dibujo: null,
      geometria: null,
      seleccion: null,
      regla: null,
      veredicto: null,
      brutas: null,
      alternativas: {},
      hallazgos: [],
      otros: [],
      motivo: opciones.dibujos.length === 0 ? 'sin_dibujos' : 'sin_regla',
    };
  }

  const dibujo = opciones.dibujos.find((candidato) => candidato.id === reglaInferida.dibujoId);
  if (!dibujo) {
    return {
      inferencia,
      dibujo: null,
      geometria: null,
      seleccion: null,
      regla: null,
      veredicto: null,
      brutas: null,
      alternativas: {},
      hallazgos: [],
      otros: [],
      motivo: 'sin_regla',
    };
  }

  const geometria = calcularGeometria(dibujo, opciones.bars, {
    ultimaCerrada: Math.max(0, opciones.bars.length - 2),
  });
  const seleccion = seleccionarParametros({
    dibujo,
    familia: reglaInferida.familia,
    parametros: reglaInferida.parametros,
    direccion: reglaInferida.direccion,
    bars: opciones.bars,
    costes: opciones.costes ?? 0,
  });
  if (!seleccion) {
    return {
      inferencia,
      dibujo,
      geometria,
      seleccion: null,
      regla: null,
      veredicto: null,
      brutas: null,
      alternativas: {},
      hallazgos: [],
      otros: [],
      motivo: 'sin_parametros',
    };
  }

  const regla: ReglaSimulada = {
    dibujo,
    familia: reglaInferida.familia,
    parametros: seleccion.parametros,
    direccion: reglaInferida.direccion,
  };
  const veredicto = validarRegla({
    operaciones: opciones.operaciones.map((operacion) => ({
      pnl: operacion.pnl ?? 0,
    })),
    regla,
    bars: opciones.bars,
    costes: opciones.costes,
    motor: opciones.motor,
    simbolo: opciones.simbolo,
    temporalidad: opciones.temporalidad,
    remuestreosAzar: opciones.remuestreosAzar,
    remuestreosBootstrap: opciones.remuestreosBootstrap,
  });

  const costesSimulacion = opciones.costes ?? 0;
  const brutas = metricas(
    simularRegla(opciones.bars, regla, { costes: 0 }),
  );

  const alternativas: AlternativasHallazgos = {};
  if (regla.familia === 'F1' || regla.familia === 'F3') {
    const variante = (cambios: { entrada?: string; salida?: string }): MetricasSimulacion =>
      metricas(
        simularRegla(
          opciones.bars,
          {
            ...regla,
            parametros: { ...regla.parametros, ...cambios },
          },
          { costes: costesSimulacion },
        ),
      );
    alternativas.toque = variante({
      entrada: regla.familia === 'F1' ? 'toque' : 'rebote',
    });
    alternativas.ruptura = variante({
      entrada: regla.familia === 'F1' ? 'cierre_tras_ruptura' : 'ruptura',
    });
    alternativas.r1 = variante({ salida: 'R 1.0' });
    alternativas.r2 = variante({ salida: 'R 2.0' });
  }

  const { hallazgos, otros } = crearHallazgosConOtros({
    inferencia,
    veredicto,
    geometria,
    operaciones: opciones.operaciones,
    brutas,
    alternativas,
    ficha: fichaDe(opciones),
  });

  return {
    inferencia,
    dibujo,
    geometria,
    seleccion,
    regla,
    veredicto,
    brutas,
    alternativas,
    hallazgos,
    otros,
    motivo: null,
  };
}

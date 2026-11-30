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
import {
  validarIntencion,
  type OperacionIntencion,
  type ResultadoIntencion,
} from './intencion';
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

/** Intención declarada por el usuario (`riskReward`/`arrow`) ya comprobada. */
export type IntencionAnalizada = {
  geometria: Geometria;
  resultado: ResultadoIntencion;
  /** Ratio riesgo:beneficio declarado; `null` en una flecha. */
  ratio: number | null;
};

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
  /**
   * Plan declarado con `riskReward`/`arrow`. Se calcula aunque no haya regla
   * inferida: el usuario ya dijo qué quería hacer, no hay que adivinarlo.
   */
  intencion: IntencionAnalizada | null;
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

/**
 * Valida el plan declarado. Si hay varios dibujos de intención se elige el de
 * id menor, para que el resultado no dependa del orden en que llegan.
 */
function analizarIntencion(opciones: OpcionesAgregado): IntencionAnalizada | null {
  if (opciones.bars.length < 3) return null;
  const ultima = Math.max(0, opciones.bars.length - 2);
  const geometria = opciones.dibujos
    .filter((dibujo) => dibujo.type === 'riskReward' || dibujo.type === 'arrow')
    .map((dibujo) => calcularGeometria(dibujo, opciones.bars, { ultimaCerrada: ultima }))
    .filter((geo) => geo.valida && geo.intencion !== null)
    .sort((a, b) => (a.id === b.id ? 0 : a.id < b.id ? -1 : 1))[0];
  if (!geometria || !geometria.intencion) return null;

  const operaciones: OperacionIntencion[] = opciones.operaciones.map((operacion) => ({
    entrada: operacion.entrada,
    precioEntrada: operacion.entradaPrecio ?? Number.NaN,
    direccion: operacion.direccion,
    stop: operacion.stop,
    pnl: operacion.pnl,
  }));
  const resultado = validarIntencion(operaciones, geometria, opciones.bars);
  const ratio =
    geometria.intencion.clase === 'riesgoBeneficio' ? geometria.intencion.ratio : null;
  return { geometria, resultado, ratio };
}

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
  const intencion = analizarIntencion(opciones);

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
      intencion,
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
      intencion,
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
      intencion,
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
    intencion,
    motivo: null,
  };
}

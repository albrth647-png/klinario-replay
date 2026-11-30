/**
 * C4 · Hallazgos deterministas (§11).
 *
 * Doce reglas que miran el dibujo, la inferencia, la simulación y el diario.
 * No redactan: devuelven id, impacto, muestra y parámetros; las plantillas
 * viven en i18n para que el panel y el informe compartan el mismo texto.
 *
 * Módulo puro: sin DOM, sin red, sin reloj y sin `Math.random`.
 */

import type { OperacionInferida } from './inferir';
import type { Inferencia } from './inferir';
import type { Geometria } from './tipos';
import { formatearUnidad, type FichaUnidad } from './unidades';
import type { MetricasSimulacion, Veredicto } from './validar';

export type HallazgoId =
  | 'H-01'
  | 'H-02'
  | 'H-03'
  | 'H-04'
  | 'H-05'
  | 'H-06'
  | 'H-07'
  | 'H-08'
  | 'H-09'
  | 'H-10'
  | 'H-11'
  | 'H-12';

export type Hallazgo = {
  id: HallazgoId;
  /** Delta de expectancy × muestra; negativo = problema. */
  impacto: number;
  muestra: number;
  /** Valores ya formateados para la plantilla de i18n. */
  params: Record<string, string | number>;
};

export type AlternativasHallazgos = {
  /** Misma regla entrando en el primer toque. */
  toque?: MetricasSimulacion;
  /** Misma regla entrando tras la ruptura. */
  ruptura?: MetricasSimulacion;
  /** Misma regla con salida R 1.0. */
  r1?: MetricasSimulacion;
  /** Misma regla con salida R 2.0. */
  r2?: MetricasSimulacion;
};

export type ContextoHallazgos = {
  inferencia: Inferencia;
  veredicto: Veredicto;
  geometria: Geometria;
  operaciones: readonly OperacionInferida[];
  brutas: MetricasSimulacion;
  alternativas: AlternativasHallazgos;
  ficha: FichaUnidad;
};

function media(valores: readonly number[]): number {
  if (!valores.length) return 0;
  return valores.reduce((total, valor) => total + valor, 0) / valores.length;
}

function redondear(valor: number, decimales = 2): number {
  const factor = 10 ** decimales;
  return Math.round(valor * factor) / factor;
}

function textoUnidad(valorPrecio: number, ficha: FichaUnidad): string {
  return formatearUnidad(Math.abs(valorPrecio), ficha);
}

/**
 * Las reglas que no tienen datos suficientes **no se inventan**: se omiten.
 * El panel recibe solo lo que se puede sostener con la muestra actual.
 */
export function evaluarHallazgos(contexto: ContextoHallazgos): Hallazgo[] {
  const { inferencia, veredicto, geometria, operaciones, brutas, alternativas, ficha } = contexto;
  const total = veredicto.metricas.total;
  const muestra = inferencia.operaciones;
  const salida: Hallazgo[] = [];

  // H-01 · trazo forzado.
  if (geometria.desvio > 0.25) {
    salida.push({
      id: 'H-01',
      impacto: -muestra,
      muestra,
      params: {
        distancia: textoUnidad(geometria.desvio * geometria.atr, ficha),
        n: muestra,
      },
    });
  }

  // H-02 · stop real demasiado cerca en las ganadoras.
  const ganadoras = operaciones.filter(
    (operacion) =>
      (operacion.pnl ?? 0) > 0 &&
      typeof operacion.entradaPrecio === 'number' &&
      typeof operacion.stop === 'number',
  );
  if (ganadoras.length && geometria.atr > 0) {
    const distancias = ganadoras.map(
      (operacion) =>
        Math.abs((operacion.entradaPrecio as number) - (operacion.stop as number)) /
        geometria.atr,
    );
    const mediaATR = media(distancias);
    if (mediaATR < 0.5) {
      salida.push({
        id: 'H-02',
        impacto: -ganadoras.length,
        muestra: ganadoras.length,
        params: { distancia: textoUnidad(mediaATR * geometria.atr, ficha) },
      });
    }
  }

  // H-03 · se sale antes de que el movimiento se complete.
  const conRecorrido = operaciones.filter(
    (operacion) =>
      typeof operacion.mfe === 'number' &&
      typeof operacion.riesgo === 'number' &&
      operacion.riesgo > 0 &&
      (operacion.mfe ?? 0) > 0,
  );
  if (conRecorrido.length) {
    const recorridos = conRecorrido.map(
      (operacion) => (operacion.mfe as number) / (operacion.riesgo as number),
    );
    const capturado = conRecorrido.reduce(
      (totalCapturado, operacion) => totalCapturado + Math.max(0, operacion.pnl ?? 0),
      0,
    );
    const posible = conRecorrido.reduce(
      (totalPosible, operacion) => totalPosible + (operacion.mfe as number),
      0,
    );
    const captura = posible > 0 ? capturado / posible : 1;
    if (media(recorridos) >= 1.5 && captura < 0.5) {
      salida.push({
        id: 'H-03',
        impacto: -conRecorrido.length,
        muestra: conRecorrido.length,
        params: {
          recorrido: redondear(media(recorridos), 1).toFixed(1),
          captura: Math.round(captura * 100),
        },
      });
    }
  }

  // H-04 · gana en IS y pierde en OOS.
  const is = veredicto.metricas.is;
  const oos = veredicto.metricas.oos;
  if (is.operaciones > 0 && oos.operaciones > 0 && is.expectancy > 0 && oos.expectancy <= 0) {
    salida.push({
      id: 'H-04',
      impacto: -muestra,
      muestra,
      params: {
        is: redondear(is.expectancy).toFixed(2),
        oos: redondear(oos.expectancy).toFixed(2),
      },
    });
  }

  // H-05 · los costes se comen la ventaja.
  if (brutas.operaciones > 0 && total.operaciones > 0 && brutas.expectancy > 0 && total.expectancy <= 0) {
    salida.push({
      id: 'H-05',
      impacto: -muestra,
      muestra,
      params: {
        bruta: redondear(brutas.expectancy).toFixed(2),
        neta: redondear(total.expectancy).toFixed(2),
      },
    });
  }

  // H-06 · dos puntos no sostienen una recta.
  const firma = inferencia.regla?.firma;
  if (firma && firma.toques === 2 && inferencia.cobertura < 0.6) {
    salida.push({
      id: 'H-06',
      impacto: -muestra,
      muestra,
      params: { cobertura: Math.round(inferencia.cobertura * 100) },
    });
  }

  // H-07 · el toque supera a la ruptura por más de 0.3R.
  if (alternativas.toque && alternativas.ruptura) {
    // 0,3 R de expectancy, no 0,3 ATR: la expectancy ya está normalizada por
    // el riesgo de cada operación y es comparable entre instrumentos.
    const diferencia = alternativas.toque.expectancy - alternativas.ruptura.expectancy;
    if (
      alternativas.toque.operaciones > 0 &&
      alternativas.ruptura.operaciones > 0 &&
      diferencia > 0.3
    ) {
      salida.push({
        id: 'H-07',
        impacto: diferencia * muestra,
        muestra,
        params: { diferencia: redondear(diferencia).toFixed(2) },
      });
    }
  }

  // H-08 · operaciones sin dibujo detrás.
  const huerfanas = Math.max(0, muestra - inferencia.explicadas);
  if (muestra > 0 && huerfanas / muestra > 0.2) {
    salida.push({
      id: 'H-08',
      impacto: -huerfanas,
      muestra,
      params: { n: huerfanas, total: muestra },
    });
  }

  // H-09 · el objetivo declarado no se alcanza.
  if (
    alternativas.r1 &&
    alternativas.r2 &&
    alternativas.r1.operaciones > 0 &&
    alternativas.r2.operaciones > 0 &&
    alternativas.r1.expectancy > alternativas.r2.expectancy
  ) {
    salida.push({
      id: 'H-09',
      impacto: (alternativas.r1.expectancy - alternativas.r2.expectancy) * muestra,
      muestra,
      params: {
        r1: redondear(alternativas.r1.expectancy).toFixed(2),
        r2: redondear(alternativas.r2.expectancy).toFixed(2),
      },
    });
  }

  // H-10 · el resultado depende del instante exacto.
  if (veredicto.controles.retraso === 'falla') {
    salida.push({
      id: 'H-10',
      impacto: -muestra,
      muestra,
      params: {
        normal: redondear(total.expectancy).toFixed(2),
        retraso: redondear(veredicto.controles.expectancyRetraso ?? 0).toFixed(2),
      },
    });
  }

  // H-11 · no hay nada que arreglar. Si aparece, manda solo. Sin pérdidas no
  // existe profit factor, pero la conclusión es la misma: no toques la regla.
  const pf = total.profitFactor;
  if (muestra > 0 && total.expectancy > 0 && (pf === null || pf >= 1.3)) {
    salida.push({
      id: 'H-11',
      impacto: total.expectancy * muestra,
      muestra,
      params: {
        ...(pf === null
          ? { sinPerdidas: 1 }
          : { ganancia: Math.round(pf * 100) }),
        n: muestra,
      },
    });
  }

  // H-12 · muestra corta: se dice, no se concluye.
  if (muestra >= 5 && muestra <= 9) {
    salida.push({
      id: 'H-12',
      impacto: 0,
      muestra,
      params: { n: muestra },
    });
  }

  return salida;
}

/** Los seleccionados para el panel (máximo del veredicto; H-11 manda solo). */
export function crearHallazgos(contexto: ContextoHallazgos): Hallazgo[] {
  return seleccionarHallazgos(evaluarHallazgos(contexto), contexto.veredicto.hallazgos);
}

/** Seleccionados y el resto plegado en «otros»; H-11 no deja resto. */
export function crearHallazgosConOtros(contexto: ContextoHallazgos): {
  hallazgos: Hallazgo[];
  otros: Hallazgo[];
} {
  const todos = evaluarHallazgos(contexto);
  const hallazgos = seleccionarHallazgos(todos, contexto.veredicto.hallazgos);
  if (hallazgos.some((hallazgo) => hallazgo.id === 'H-11')) {
    return { hallazgos, otros: [] };
  }
  const mostrados = new Set(hallazgos);
  return { hallazgos, otros: todos.filter((hallazgo) => !mostrados.has(hallazgo)) };
}

/** Máximo 3, ordenados por impacto absoluto; H-11 es el único si aparece. */
export function seleccionarHallazgos(
  hallazgos: readonly Hallazgo[],
  maximo: number,
): Hallazgo[] {
  const unico = hallazgos.find((hallazgo) => hallazgo.id === 'H-11');
  if (unico) return [unico];
  const limite = Math.max(0, Math.trunc(maximo));
  if (!limite) return [];
  return [...hallazgos]
    .sort((a, b) => {
      const diferencia = Math.abs(b.impacto) - Math.abs(a.impacto);
      if (diferencia !== 0) return diferencia;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    })
    .slice(0, Math.min(3, limite));
}

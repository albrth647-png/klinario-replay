/**
 * Inferencia de la regla del usuario (§8).
 *
 * Dos fuentes de verdad: el dibujo (qué geometría tenía delante) y el diario
 * (qué hizo y cuándo). El sistema no adivina una estrategia: comprueba qué
 * dibujo explica sus entradas y cuántas deja sin explicar.
 *
 * Módulo puro: sin DOM, sin red, sin reloj y sin `Math.random`.
 */

import type { Bar } from '../data/csv';
import { confianzaPara, type ConfianzaCoach } from './coach';
import { firmaDe } from './firma';
import { familiaDe, rejilla } from './familias';
import { CONFIG, atrSerie, calcularGeometria, lineaEn, mapearBarra } from './geometria';
import type {
  DibujoEntrada,
  Familia,
  Firma,
  Geometria,
  ParametrosEstrategia,
  TipoFirma,
} from './tipos';

/** Distancia a la recta que cuenta como «cerca», en ATR (§8.3). */
const ACTIVO_ATR = 0.5;
/** Velas hacia atrás que cancelan un «primer toque». */
const VENTANA_PRIMER_TOQUE = 8;
/** Suelo de cobertura para emitir un veredicto (§8.4). */
const COBERTURA_MINIMA = 0.5;
const CASTIGO_POR_SENAL = 0.01;
const CASTIGO_MAXIMO = 0.3;
/**
 * El coach arranca con la primera operación: la muestra corta la castiga la
 * validación (`validar.ts` sigue exigiendo 5 para concluir), no la inferencia.
 */
const MINIMO_OPERACIONES = 1;

export type OperacionInferida = {
  /** Instante de entrada (el `openedAt` del diario), en ms. */
  entrada: number;
  direccion: 'larga' | 'corta';
  /** Neto de la operación, si el diario lo tiene. */
  pnl?: number;
  /** Precio de entrada y stop real, para H-02. */
  entradaPrecio?: number;
  stop?: number;
  /** MFE y riesgo en la misma unidad, para H-03. */
  mfe?: number;
  riesgo?: number;
  /** R neto, si el diario lo tiene. */
  r?: number | null;
};

export type MotivoInferencia =
  | 'pocas_operaciones'
  | 'sin_dibujos_validos'
  | 'cobertura_baja'
  | 'score_no_positivo'
  | 'operaciones_fuera_de_rango';

export type EstadoInferencia = 'sin_muestra' | 'inferida' | 'no_concluyente';

export type ReglaInferida = {
  dibujoId: string;
  firma: Firma;
  familia: Familia;
  /** Dirección mayoritaria de las operaciones explicadas; desempate: larga. */
  direccion: 'larga' | 'corta';
  /** Rejilla corta de la familia; la validación de C3 elige dentro de ella. */
  parametros: ParametrosEstrategia[];
  explicadas: number;
  /** Datos de la frase verificable del §8.5; el idioma la compone al pintar. */
  fraseDatos: {
    explicadas: number;
    total: number;
    dibujoId: string;
    /** Tipo de dibujo, para nombrarlo en el idioma activo sin enseñar la firma. */
    tipo: TipoFirma;
    firma: string;
    resto: number;
  };
};

export type Inferencia = {
  estado: EstadoInferencia;
  confianza: ConfianzaCoach | null;
  operaciones: number;
  explicadas: number;
  senales: number;
  cobertura: number;
  exceso: number;
  score: number;
  regla: ReglaInferida | null;
  motivos: MotivoInferencia[];
};

export type OpcionesInferencia = {
  ultimaCerrada?: number;
};

type Candidato = {
  geo: Geometria;
  firma: Firma;
  familia: Familia;
  direccion: 'larga' | 'corta';
  explicadas: number;
  senales: number;
  cobertura: number;
  exceso: number;
  score: number;
  parametros: number;
};

/** La recta que define el dibujo, si la tiene. */
function rectaDe(
  geo: Geometria,
  direccion: OperacionInferida['direccion'],
): ((bar: number) => number) | null {
  const [a, b] = geo.anclas;
  if (!a) return null;
  if (geo.tipo === 'horizontalLine') return () => a.precio;
  if (geo.tipo === 'rectangle') {
    if (geo.bordeAlto === null || geo.bordeBajo === null) return null;
    const precio = direccion === 'corta' ? geo.bordeAlto : geo.bordeBajo;
    return () => precio;
  }
  if ((geo.tipo === 'trendLine' || geo.tipo === 'parallelChannel') && b) {
    return (bar) => lineaEn(a.bar, a.precio, b.bar, b.precio, bar);
  }
  return null;
}

type EvaluacionRecta = {
  senales: number;
  explicadas: number;
  larga: number;
  corta: number;
};

function evaluarRecta(
  bars: Bar[],
  atr: number[],
  recta: (bar: number) => number,
  ultima: number,
  entradas: Array<{ bar: number; direccion: OperacionInferida['direccion'] }>,
  filtro?: OperacionInferida['direccion'],
): EvaluacionRecta {
  const cerca = new Array<boolean>(ultima + 1).fill(false);
  for (let i = 0; i <= ultima; i++) {
    const atrI = atr[i] ?? 0;
    cerca[i] = atrI > 0 && Math.abs(bars[i]!.close - recta(i)) / atrI <= ACTIVO_ATR;
  }

  const primerToque = new Array<boolean>(ultima + 1).fill(false);
  let senales = 0;
  for (let i = 0; i <= ultima; i++) {
    let previoCerca = false;
    for (let k = i - 1; k >= Math.max(0, i - VENTANA_PRIMER_TOQUE); k--) {
      if (cerca[k]) {
        previoCerca = true;
        break;
      }
    }
    primerToque[i] = cerca[i] && !previoCerca;
    if (primerToque[i]) senales += 1;
  }

  let explicadas = 0;
  let larga = 0;
  let corta = 0;
  for (const entrada of entradas) {
    if (filtro && entrada.direccion !== filtro) continue;
    if (!primerToque[entrada.bar]) continue;
    const atrI = atr[entrada.bar] ?? 0;
    if (!(atrI > 0)) continue;
    const diferencia = bars[entrada.bar]!.close - recta(entrada.bar);
    const delLado = entrada.direccion === 'larga' ? diferencia >= 0 : diferencia <= 0;
    if (!delLado) continue;
    explicadas += 1;
    if (entrada.direccion === 'larga') larga += 1;
    else corta += 1;
  }

  return { senales, explicadas, larga, corta };
}

function voto(estado: EstadoInferencia, total: number): Pick<Inferencia, 'estado' | 'confianza'> {
  return { estado, confianza: estado === 'inferida' ? confianzaPara(total) : null };
}

function sinRegla(motivos: MotivoInferencia[], total: number): Inferencia {
  return {
    ...voto('no_concluyente', total),
    operaciones: total,
    explicadas: 0,
    senales: 0,
    cobertura: 0,
    exceso: 0,
    score: 0,
    regla: null,
    motivos,
  };
}

function fraseDatosDe(
  geo: Geometria,
  firma: Firma,
  explicadas: number,
  total: number,
): ReglaInferida['fraseDatos'] {
  return {
    explicadas,
    total,
    dibujoId: geo.id,
    tipo: firma.tipo,
    firma: firma.texto,
    resto: total - explicadas,
  };
}

/**
 * Deduce qué dibujo explica mejor las entradas del diario.
 *
 * Reglas fijas del §8.3 y §8.4: una barra está «activa» si el cierre queda a
 * 0,50 ATR o menos de la recta, del lado de la dirección operada, y no hubo
 * otro roce en las 8 velas anteriores. Se elige el dibujo con mayor `score`
 * (cobertura menos el castigo por señales de más).
 */
export function inferir(
  operaciones: readonly OperacionInferida[],
  dibujos: readonly DibujoEntrada[],
  bars: Bar[],
  opciones: OpcionesInferencia = {},
): Inferencia {
  const total = operaciones.length;

  if (total < MINIMO_OPERACIONES) {
    return {
      ...voto('sin_muestra', total),
      operaciones: total,
      explicadas: 0,
      senales: 0,
      cobertura: 0,
      exceso: 0,
      score: 0,
      regla: null,
      motivos: ['pocas_operaciones'],
    };
  }

  if (bars.length < 2) return sinRegla(['sin_dibujos_validos'], total);

  const ultima = Math.min(
    Math.max(opciones.ultimaCerrada ?? bars.length - 2, 0),
    bars.length - 1,
  );
  const atr = atrSerie(bars, CONFIG.atrPeriod);

  let fueraDeRango = 0;
  const entradas: Array<{ bar: number; direccion: OperacionInferida['direccion'] }> = [];
  for (const operacion of operaciones) {
    const bar = mapearBarra(bars, operacion.entrada, ultima);
    if (bar === null) fueraDeRango += 1;
    else entradas.push({ bar, direccion: operacion.direccion });
  }

  const candidatos: Candidato[] = [];
  for (const dibujo of dibujos) {
    const geo = calcularGeometria(dibujo, bars, { ultimaCerrada: ultima });
    if (!geo.valida) continue;

    const firma = firmaDe(geo, bars.length);
    if (!firma) continue;

    let senales: number;
    let explicadas: number;
    let explicadasLarga = 0;
    let explicadasCorta = 0;

    if (geo.tipo === 'rectangle') {
      const rectaLarga = rectaDe(geo, 'larga');
      const rectaCorta = rectaDe(geo, 'corta');
      const larga = rectaLarga
        ? evaluarRecta(bars, atr, rectaLarga, ultima, entradas, 'larga')
        : { senales: 0, explicadas: 0, larga: 0, corta: 0 };
      const corta = rectaCorta
        ? evaluarRecta(bars, atr, rectaCorta, ultima, entradas, 'corta')
        : { senales: 0, explicadas: 0, larga: 0, corta: 0 };
      senales = larga.senales + corta.senales;
      explicadas = larga.explicadas + corta.explicadas;
      explicadasLarga = larga.larga;
      explicadasCorta = corta.corta;
    } else {
      const recta = rectaDe(geo, 'larga');
      if (!recta) continue;
      const evaluado = evaluarRecta(bars, atr, recta, ultima, entradas);
      senales = evaluado.senales;
      explicadas = evaluado.explicadas;
      explicadasLarga = evaluado.larga;
      explicadasCorta = evaluado.corta;
    }

    const cobertura = explicadas / total;
    const exceso = Math.max(0, senales - explicadas);
    const score = cobertura - Math.min(CASTIGO_MAXIMO, CASTIGO_POR_SENAL * exceso);
    const familia = familiaDe(firma);

    candidatos.push({
      geo,
      firma,
      familia,
      explicadas,
      senales,
      cobertura,
      exceso,
      score,
      parametros: rejilla(familia).length,
      direccion: explicadasLarga >= explicadasCorta ? 'larga' : 'corta',
    });
  }

  if (!candidatos.length) return sinRegla(['sin_dibujos_validos'], total);

  candidatos.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.parametros !== b.parametros) return a.parametros - b.parametros;
    if (a.geo.desvio !== b.geo.desvio) return a.geo.desvio - b.geo.desvio;
    // Comparación de cadenas por code units: `localeCompare` depende del idioma.
    if (a.geo.id === b.geo.id) return 0;
    return a.geo.id < b.geo.id ? -1 : 1;
  });

  const mejor = candidatos[0]!;
  const motivos: MotivoInferencia[] = [];
  if (fueraDeRango > 0) motivos.push('operaciones_fuera_de_rango');
  if (mejor.cobertura < COBERTURA_MINIMA) motivos.push('cobertura_baja');
  if (!(mejor.score > 0)) motivos.push('score_no_positivo');

  const metricas = {
    operaciones: total,
    explicadas: mejor.explicadas,
    senales: mejor.senales,
    cobertura: mejor.cobertura,
    exceso: mejor.exceso,
    score: mejor.score,
  };

  if (mejor.cobertura < COBERTURA_MINIMA || !(mejor.score > 0)) {
    return {
      ...voto('no_concluyente', total),
      ...metricas,
      regla: null,
      motivos: motivos.length ? motivos : ['cobertura_baja'],
    };
  }

  return {
    ...voto('inferida', total),
    ...metricas,
    regla: {
      dibujoId: mejor.geo.id,
      firma: mejor.firma,
      familia: mejor.familia,
      direccion: mejor.direccion,
      parametros: rejilla(mejor.familia),
      explicadas: mejor.explicadas,
      fraseDatos: fraseDatosDe(mejor.geo, mejor.firma, mejor.explicadas, total),
    },
    motivos,
  };
}

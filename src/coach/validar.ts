/**
 * Validación de una regla (§9).
 *
 * Simula la regla sobre la serie ya dibujada, la parte en IS/OOS fijos 70/30,
 * aplica costes y la somete a dos controles: entradas desplazadas al azar y
 * entrada una vela más tarde. El estado final es uno de los cinco del §9.3.
 *
 * Módulo puro: sin DOM, sin red, sin reloj y sin `Math.random`.
 */

import type { Bar } from '../data/csv';
import { bootstrapConfianza, hashCanonico, mulberry32, semilla } from './azar';
import { CONFIG, atrSerie, calcularGeometria, lineaEn, pivotes, type Pivote } from './geometria';
import type { DibujoEntrada, Familia, Geometria, ParametrosEstrategia } from './tipos';

export type Direccion = 'larga' | 'corta';

/** Regla que se valida: el dibujo aporta la recta; la familia, los parámetros. */
export type ReglaSimulada = {
  dibujo: DibujoEntrada;
  familia: Familia;
  parametros: ParametrosEstrategia;
  direccion: Direccion;
};

export type TradeSimulado = {
  entradaBar: number;
  salidaBar: number;
  entrada: number;
  salida: number;
  stop: number;
  riesgo: number;
  /** R neto, ya con costes. */
  r: number;
  motivo: 'objetivo' | 'stop' | 'perder_raya' | 'fin';
  /** La entrada cayó en el tramo de validación (último 30 %). */
  oos: boolean;
};

export type MetricasSimulacion = {
  operaciones: number;
  expectancy: number;
  profitFactor: number | null;
  aciertos: number;
};

export type EstadoPuerta = 'pasa' | 'falla' | 'no_aplicable';
export type EstadoControl = 'pasa' | 'falla' | 'no_aplicable';
export type EstadoVeredicto =
  | 'valida'
  | 'fragil'
  | 'orientativo'
  | 'no_concluyente'
  | 'descartada';

export type MotivoValidacion =
  | 'pocas_operaciones'
  | 'confianza_baja'
  | 'serie_corta'
  | 'sin_simulacion'
  | 'costes_desconocidos'
  | 'p2_falla'
  | 'p3_falla'
  | 'control_aleatorio_falla'
  | 'control_retraso_falla';

export type Veredicto = {
  version: number;
  estado: EstadoVeredicto;
  confianza: number;
  hallazgos: number;
  puertas: { p1: EstadoPuerta; p2: EstadoPuerta; p3: EstadoPuerta };
  controles: {
    aleatorio: EstadoControl;
    retraso: EstadoControl;
    percentil95: number | null;
    expectancyAzar: number | null;
    expectancyRetraso: number | null;
  };
  metricas: { is: MetricasSimulacion; oos: MetricasSimulacion; total: MetricasSimulacion };
  semillas: { motor: number; datos: string; dibujo: string; aleatorio: number; bootstrap: number };
  motivos: MotivoValidacion[];
};

export type OpcionesValidacion = {
  operaciones: readonly { pnl: number }[];
  regla: ReglaSimulada;
  bars: Bar[];
  /** Coste de ida y vuelta en unidades de precio; `null` = ficha desconocida. */
  costes: number | null;
  motor?: number;
  simbolo?: string;
  temporalidad?: string;
  remuestreosAzar?: number;
  remuestreosBootstrap?: number;
  maxDesplazamiento?: number;
};

const SPLIT_IS = 0.7;
const ACTIVO_ATR = 0.5;
const VENTANA_PRIMER_TOQUE = 8;
const MARGEN_RUPTURA = 0.05;
const CONFIANZA_MINIMA = 0.6;
const MUEVE_CONTROL = 0.5;

type Primitiva = 'toque' | 'ruptura' | 'retest';

const PRIMITIVA: Record<string, Primitiva> = {
  toque: 'toque',
  banda_baja: 'toque',
  rebote: 'toque',
  cierre_tras_ruptura: 'ruptura',
  ruptura_banda: 'ruptura',
  ruptura: 'ruptura',
  retest: 'retest',
  banda_baja_confirmada: 'retest',
  ruptura_con_retest: 'retest',
};

/** Recta base del dibujo, o `null` si el tipo no define una. */
export function rectaBase(
  geo: Geometria,
  direccion: Direccion = 'larga',
): ((bar: number) => number) | null {
  if (geo.tipo === 'rectangle') {
    if (geo.bordeAlto === null || geo.bordeBajo === null) return null;
    // Un rango se opera desde el borde de entrada: bajo en largos, alto en cortos.
    const precio = direccion === 'corta' ? geo.bordeAlto : geo.bordeBajo;
    return () => precio;
  }
  if (geo.tipo !== 'trendLine' && geo.tipo !== 'horizontalLine' && geo.tipo !== 'parallelChannel') {
    return null;
  }
  const a = geo.anclas[0];
  const b = geo.anclas[1];
  if (!a) return null;
  if (geo.tipo === 'horizontalLine') {
    const precio = a.precio;
    return () => precio;
  }
  if (!b) return null;
  return (bar) => lineaEn(a.bar, a.precio, b.bar, b.precio, bar);
}

/** Anchura con signo del canal, en unidades de precio. */
export function anchoCanal(geo: Geometria): number {
  if (geo.tipo === 'rectangle') {
    if (geo.bordeAlto === null || geo.bordeBajo === null) return 0;
    return Math.abs(geo.bordeAlto - geo.bordeBajo);
  }
  if (geo.tipo !== 'parallelChannel') return 0;
  const a = geo.anclas[0];
  const b = geo.anclas[1];
  const c = geo.anclas[2];
  if (!a || !b || !c) return 0;
  return c.precio - lineaEn(a.bar, a.precio, b.bar, b.precio, c.bar);
}

function rectaEntrada(geo: Geometria, direccion: Direccion): ((bar: number) => number) | null {
  if (geo.tipo === 'rectangle') return rectaBase(geo, direccion);
  const base = rectaBase(geo);
  if (!base) return null;
  if (geo.tipo !== 'parallelChannel') return base;
  const ancho = anchoCanal(geo);
  const desplazamiento = direccion === 'larga' ? Math.min(0, ancho) : Math.max(0, ancho);
  return (bar) => base(bar) + desplazamiento;
}

function rectaOpuesta(geo: Geometria, direccion: Direccion): ((bar: number) => number) | null {
  if (geo.tipo === 'rectangle') {
    return rectaBase(geo, direccion === 'larga' ? 'corta' : 'larga');
  }
  const base = rectaBase(geo);
  if (!base || geo.tipo !== 'parallelChannel') return null;
  const ancho = anchoCanal(geo);
  const desplazamiento = direccion === 'larga' ? Math.max(0, ancho) : Math.min(0, ancho);
  return (bar) => base(bar) + desplazamiento;
}

function numeroDeParametro(texto: string): number {
  const valor = Number.parseFloat(texto);
  return Number.isFinite(valor) ? valor : 0;
}

export type PreparadoValidacion = {
  geo: Geometria;
  recta: ((bar: number) => number) | null;
  opuesta: ((bar: number) => number) | null;
  atr: number[];
  pivotes: Pivote[];
  ultima: number;
  oosDesde: number;
  costes: number;
  primitiva: Primitiva;
  direccion: Direccion;
};

function preparar(bars: Bar[], regla: ReglaSimulada, costes: number): PreparadoValidacion {
  const ultima = Math.max(0, bars.length - 2);
  const geo = calcularGeometria(regla.dibujo, bars, { ultimaCerrada: ultima });
  const atr = atrSerie(bars, CONFIG.atrPeriod);
  return {
    geo,
    recta: geo.valida ? rectaEntrada(geo, regla.direccion) : null,
    opuesta: geo.valida ? rectaOpuesta(geo, regla.direccion) : null,
    atr,
    pivotes: geo.valida ? pivotes(bars, CONFIG.pivL, CONFIG.pivR, ultima) : [],
    ultima,
    oosDesde: Math.floor((ultima + 1) * SPLIT_IS),
    costes,
    primitiva: PRIMITIVA[regla.parametros.entrada] ?? 'toque',
    direccion: regla.direccion,
  };
}

/**
 * Barras de entrada según la primitiva de la familia.
 * `toque` es el primer toque del §8.3; `ruptura` es el cierre al otro lado;
 * `retest` es la primera vuelta a la recta después de una ruptura.
 */
export function disparadoresDe(
  bars: Bar[],
  preparado: PreparadoValidacion,
  primitiva: Primitiva = preparado.primitiva,
): number[] {
  const { recta, atr, ultima } = preparado;
  if (!recta) return [];
  const dir = preparado.direccion === 'larga' ? 1 : -1;
  const salida: number[] = [];
  const dist = new Array<number>(ultima + 1).fill(0);
  for (let i = 0; i <= ultima; i++) {
    dist[i] = (bars[i]!.close - recta(i)) / Math.max(atr[i] ?? 0, 1e-9);
  }
  const cerca = (i: number) => Math.abs(dist[i]!) <= ACTIVO_ATR;
  /** Toque válido: cerca y del lado en el que se opera (no se compra bajo el soporte). */
  const cercaDelLado = (i: number) => cerca(i) && dist[i]! * dir >= 0;

  if (primitiva === 'toque') {
    for (let i = 1; i <= ultima; i++) {
      if (!cercaDelLado(i)) continue;
      let previo = false;
      for (let k = Math.max(0, i - VENTANA_PRIMER_TOQUE); k < i; k++) {
        if (cerca(k)) {
          previo = true;
          break;
        }
      }
      if (!previo) salida.push(i);
    }
    return salida;
  }

  if (primitiva === 'ruptura') {
    for (let i = 1; i <= ultima; i++) {
      const actual = dist[i]! * dir;
      const anterior = dist[i - 1]! * dir;
      if (actual > MARGEN_RUPTURA && anterior <= 0) salida.push(i);
    }
    return salida;
  }

  let esperando = false;
  for (let i = 1; i <= ultima; i++) {
    const actual = dist[i]! * dir;
    if (!esperando) {
      if (actual > MARGEN_RUPTURA && dist[i - 1]! * dir <= 0) esperando = true;
    } else if (cercaDelLado(i)) {
      salida.push(i);
      esperando = false;
    }
  }
  return salida;
}

function stopDe(
  parametro: string,
  bar: number,
  entrada: number,
  dir: number,
  prep: PreparadoValidacion,
): number {
  const atr = Math.max(prep.atr[bar] ?? 0, 1e-9);
  const referencia = entrada - dir * 0.5 * atr;

  if (parametro === 'ultimo_pivote') {
    const tipo = dir > 0 ? -1 : 1;
    const previos = prep.pivotes.filter((p) => p.type === tipo && p.bar < bar);
    const ultimo = previos[previos.length - 1];
    if (ultimo && (ultimo.price - entrada) * dir < 0) return ultimo.price;
    return referencia;
  }
  if (parametro.endsWith('ATR')) return entrada - dir * numeroDeParametro(parametro) * atr;
  if (parametro.includes('anchura')) {
    const ancho = Math.abs(anchoCanal(prep.geo));
    if (ancho > 0) return entrada - dir * numeroDeParametro(parametro) * ancho;
    return referencia;
  }
  if (parametro === 'fuera_de_banda') {
    // Justo al otro lado de la banda por la que se entra, nunca la opuesta.
    if (prep.recta) return prep.recta(bar) - dir * 0.2 * atr;
    return entrada - dir * 0.8 * atr;
  }
  return referencia;
}

function objetivoDe(
  parametro: string,
  bar: number,
  entrada: number,
  riesgo: number,
  dir: number,
  prep: PreparadoValidacion,
): number | null {
  if (parametro.startsWith('R ')) {
    return entrada + dir * numeroDeParametro(parametro.slice(2)) * riesgo;
  }
  if (parametro === 'raya_opuesta' || parametro === 'banda_opuesta') {
    if (prep.opuesta) return prep.opuesta(bar);
    return entrada + dir * 2 * riesgo;
  }
  if (parametro === 'nivel_siguiente') {
    const tipo = dir > 0 ? 1 : -1;
    const siguiente = prep.pivotes.find((p) => p.bar > bar && p.type === tipo);
    if (siguiente && (siguiente.price - entrada) * dir > 0) return siguiente.price;
    return entrada + dir * 2 * riesgo;
  }
  if (parametro === 'perder_raya') return null;
  return entrada + dir * 2 * riesgo;
}

function simularConDisparadores(
  bars: Bar[],
  regla: ReglaSimulada,
  prep: PreparadoValidacion,
  disparadores: readonly number[],
): TradeSimulado[] {
  const dir = regla.direccion === 'larga' ? 1 : -1;
  const salida: TradeSimulado[] = [];
  let ultimaSalida = -1;

  for (const barra of disparadores) {
    if (barra <= ultimaSalida || barra >= prep.ultima) continue;
    const entrada = bars[barra]!.close;
    const stop = stopDe(regla.parametros.stop, barra, entrada, dir, prep);
    const riesgo = Math.abs(entrada - stop);
    if (!(riesgo > 0)) continue;
    const objetivo = objetivoDe(regla.parametros.salida, barra, entrada, riesgo, dir, prep);

    let salidaPrecio = Number.NaN;
    let salidaBar = prep.ultima;
    let motivo: TradeSimulado['motivo'] = 'fin';
    for (let j = barra + 1; j <= prep.ultima; j++) {
      const vela = bars[j]!;
      const tocaStop = dir > 0 ? vela.low <= stop : vela.high >= stop;
      const tocaObjetivo =
        objetivo !== null && (dir > 0 ? vela.high >= objetivo : vela.low <= objetivo);
      // Peor caso dentro de la vela: el stop se comprueba antes que el objetivo.
      if (tocaStop) {
        salidaPrecio = stop;
        salidaBar = j;
        motivo = 'stop';
        break;
      }
      if (tocaObjetivo) {
        salidaPrecio = objetivo as number;
        salidaBar = j;
        motivo = 'objetivo';
        break;
      }
      if (regla.parametros.salida === 'perder_raya' && prep.recta) {
        const desvio = (vela.close - prep.recta(j)) * dir;
        if (desvio < -MARGEN_RUPTURA * Math.max(prep.atr[j] ?? 0, 1e-9)) {
          salidaPrecio = vela.close;
          salidaBar = j;
          motivo = 'perder_raya';
          break;
        }
      }
    }
    if (!Number.isFinite(salidaPrecio)) salidaPrecio = bars[prep.ultima]!.close;

    const r = ((salidaPrecio - entrada) * dir - prep.costes) / riesgo;
    salida.push({
      entradaBar: barra,
      salidaBar,
      entrada,
      salida: salidaPrecio,
      stop,
      riesgo,
      r: Number.isFinite(r) ? r : 0,
      motivo,
      oos: barra >= prep.oosDesde,
    });
    ultimaSalida = salidaBar;
  }

  return salida;
}

export function metricas(trades: readonly TradeSimulado[]): MetricasSimulacion {
  if (!trades.length) {
    return { operaciones: 0, expectancy: 0, profitFactor: null, aciertos: 0 };
  }
  let suma = 0;
  let ganancia = 0;
  let perdida = 0;
  let aciertos = 0;
  for (const t of trades) {
    suma += t.r;
    if (t.r > 0) {
      ganancia += t.r;
      aciertos += 1;
    } else if (t.r < 0) {
      perdida -= t.r;
    }
  }
  return {
    operaciones: trades.length,
    expectancy: suma / trades.length,
    profitFactor: perdida > 0 ? ganancia / perdida : null,
    aciertos,
  };
}

/** Simula una regla con una lista de entradas ya preparada (controles y tests). */
export function simularDisparadores(
  bars: Bar[],
  regla: ReglaSimulada,
  disparadores: readonly number[],
  costes = 0,
): TradeSimulado[] {
  const prep = preparar(bars, regla, costes);
  return simularConDisparadores(bars, regla, prep, disparadores);
}

/** Simulación completa de una regla sobre una serie (para diagnóstico y tests). */
export function simularRegla(
  bars: Bar[],
  regla: ReglaSimulada,
  opciones: { costes?: number; desplazamiento?: number } = {},
): TradeSimulado[] {
  const prep = preparar(bars, regla, opciones.costes ?? 0);
  const base = disparadoresDe(bars, prep);
  const desplazamiento = Math.trunc(opciones.desplazamiento ?? 0);
  const disparadores =
    desplazamiento === 0
      ? base
      : base.map((b) => b + desplazamiento).filter((b) => b > 0 && b <= prep.ultima);
  return simularConDisparadores(bars, regla, prep, disparadores);
}

/** Puerta P2 (§9.1): la ventaja tiene que sobrevivir fuera de muestra. */
export function p2Pasa(oos: MetricasSimulacion): boolean {
  if (oos.operaciones < 5 || oos.expectancy <= 0) return false;
  return oos.profitFactor === null || oos.profitFactor >= 1;
}

/** Tabla del §9.3, aislada para poder probarla sin montar una serie. */
export function resolverEstado(
  puertas: { p1: EstadoPuerta; p2: EstadoPuerta; p3: EstadoPuerta },
  controles: { aleatorio: EstadoControl; retraso: EstadoControl },
): EstadoVeredicto {
  if (puertas.p1 === 'falla') return 'no_concluyente';
  if (puertas.p2 === 'falla' || puertas.p3 === 'falla') return 'descartada';
  if (puertas.p2 === 'no_aplicable' || puertas.p3 === 'no_aplicable') return 'orientativo';
  if (controles.aleatorio === 'falla' || controles.retraso === 'falla') return 'fragil';
  return 'valida';
}

function percentil(valores: readonly number[], fraccion: number): number | null {
  if (!valores.length) return null;
  const orden = [...valores].sort((a, b) => a - b);
  const indice = Math.min(orden.length - 1, Math.floor(fraccion * (orden.length - 1)));
  return orden[indice] ?? null;
}

function redondear(valor: number, decimales = 6): number {
  const factor = 10 ** decimales;
  return Math.round(valor * factor) / factor;
}

/**
 * Valida una regla contra el diario del usuario y su serie.
 * Determinista: mismas entradas, mismas semillas, mismo veredicto.
 */
export function validarRegla(opciones: OpcionesValidacion): Veredicto {
  const {
    operaciones,
    regla,
    bars,
    costes,
    motor = 1,
    simbolo = '',
    temporalidad = '',
    remuestreosAzar = 1000,
    remuestreosBootstrap = 1000,
    maxDesplazamiento = 60,
  } = opciones;

  const ultima = Math.max(0, bars.length - 2);
  const primera = bars[0];
  const ultimaBarra = bars[ultima];
  const hashDatos = hashCanonico({
    simbolo,
    temporalidad,
    primera: primera?.time ?? 0,
    ultima: ultimaBarra?.time ?? 0,
    barras: bars.length,
  });
  const hashDibujo = hashCanonico({ type: regla.dibujo.type, anchors: regla.dibujo.anchors });

  const pnls = operaciones.map((o) => (Number.isFinite(o.pnl) ? o.pnl : 0));

  if (bars.length < 3) {
    return {
      version: motor,
      estado: 'no_concluyente',
      confianza: 0,
      hallazgos: 0,
      puertas: { p1: pnls.length >= 5 ? 'pasa' : 'falla', p2: 'no_aplicable', p3: 'no_aplicable' },
      controles: {
        aleatorio: 'no_aplicable',
        retraso: 'no_aplicable',
        percentil95: null,
        expectancyAzar: null,
        expectancyRetraso: null,
      },
      metricas: { is: metricas([]), oos: metricas([]), total: metricas([]) },
      semillas: {
        motor,
        datos: hashDatos,
        dibujo: hashDibujo,
        aleatorio: semilla(`${motor}|${hashDatos}|${hashDibujo}|aleatorio`),
        bootstrap: semilla(`${motor}|${hashDatos}|${hashDibujo}|bootstrap`),
      },
      motivos: pnls.length >= 5 ? ['serie_corta'] : ['pocas_operaciones', 'serie_corta'],
    };
  }

  const prep = preparar(bars, regla, costes ?? 0);
  const disparadores = disparadoresDe(bars, prep);
  const totalTrades = simularConDisparadores(bars, regla, prep, disparadores);
  const total = metricas(totalTrades);
  // La confianza mide la ventaja de la regla, no el resultado del diario: se
  // remuestrean sus propias operaciones simuladas (§10.1).
  const confianza = bootstrapConfianza(
    totalTrades.map((trade) => trade.r),
    remuestreosBootstrap,
    mulberry32(semilla(`${motor}|${hashDatos}|${hashDibujo}|bootstrap`)),
  );
  const is = metricas(totalTrades.filter((t) => !t.oos));
  const oos = metricas(totalTrades.filter((t) => t.oos));

  const p1: EstadoPuerta = pnls.length >= 5 ? 'pasa' : 'falla';
  const p3: EstadoPuerta =
    costes === null
      ? 'no_aplicable'
      : total.operaciones > 0 && total.expectancy > 0
        ? 'pasa'
        : 'falla';

  let p2: EstadoPuerta = 'no_aplicable';
  if (pnls.length >= 10 && bars.length >= 1000) {
    p2 = oos.operaciones < 5 ? 'no_aplicable' : p2Pasa(oos) ? 'pasa' : 'falla';
  }

  const motivos: MotivoValidacion[] = [];
  if (p1 === 'falla') motivos.push('pocas_operaciones');
  if (total.operaciones === 0) motivos.push('sin_simulacion');
  if (costes === null) motivos.push('costes_desconocidos');
  if (confianza < CONFIANZA_MINIMA) motivos.push('confianza_baja');
  if (p2 === 'falla') motivos.push('p2_falla');
  if (p3 === 'falla') motivos.push('p3_falla');

  let aleatorio: EstadoControl = 'no_aplicable';
  let retraso: EstadoControl = 'no_aplicable';
  let percentil95: number | null = null;
  let expectancyAzar: number | null = null;
  let expectancyRetraso: number | null = null;

  if (p1 === 'pasa' && confianza >= CONFIANZA_MINIMA && p2 !== 'falla' && p3 !== 'falla') {
    if (total.operaciones >= 2 && remuestreosAzar > 0) {
      const rng = mulberry32(semilla(`${motor}|${hashDatos}|${hashDibujo}|aleatorio`));
      const distribucion: number[] = [];
      const desde = Math.max(1, Math.round(maxDesplazamiento));
      for (let k = 0; k < remuestreosAzar; k++) {
        const salto = Math.round((rng() * 2 - 1) * desde);
        if (salto === 0) continue;
        const movidos = disparadores
          .map((b) => b + salto)
          .filter((b) => b > 0 && b <= prep.ultima);
        distribucion.push(metricas(simularConDisparadores(bars, regla, prep, movidos)).expectancy);
      }
      percentil95 = percentil(distribucion, 0.95);
      expectancyAzar =
        distribucion.length > 0
          ? distribucion.reduce((a, b) => a + b, 0) / distribucion.length
          : null;
      aleatorio = percentil95 !== null && total.expectancy > percentil95 ? 'pasa' : 'falla';
    }

    const movidos = disparadores.map((b) => b + 1).filter((b) => b <= prep.ultima);
    const tradesRetraso = simularConDisparadores(bars, regla, prep, movidos);
    if (tradesRetraso.length > 0) {
      const m = metricas(tradesRetraso);
      expectancyRetraso = m.expectancy;
      retraso = m.expectancy > MUEVE_CONTROL * total.expectancy ? 'pasa' : 'falla';
    }
  }

  if (aleatorio === 'falla') motivos.push('control_aleatorio_falla');
  if (retraso === 'falla') motivos.push('control_retraso_falla');

  let estado = resolverEstado({ p1, p2, p3 }, { aleatorio, retraso });
  if (estado !== 'no_concluyente' && estado !== 'descartada' && confianza < CONFIANZA_MINIMA) {
    estado = 'no_concluyente';
  }

  const hallazgos = pnls.length >= 30 ? 3 : pnls.length >= 10 ? 2 : pnls.length >= 5 ? 1 : 0;

  return {
    version: motor,
    estado,
    confianza: redondear(confianza, 4),
    hallazgos,
    puertas: { p1, p2, p3 },
    controles: {
      aleatorio,
      retraso,
      percentil95: percentil95 === null ? null : redondear(percentil95, 6),
      expectancyAzar: expectancyAzar === null ? null : redondear(expectancyAzar, 6),
      expectancyRetraso: expectancyRetraso === null ? null : redondear(expectancyRetraso, 6),
    },
    metricas: {
      is: {
        ...is,
        expectancy: redondear(is.expectancy),
        profitFactor: is.profitFactor === null ? null : redondear(is.profitFactor),
      },
      oos: {
        ...oos,
        expectancy: redondear(oos.expectancy),
        profitFactor: oos.profitFactor === null ? null : redondear(oos.profitFactor),
      },
      total: {
        ...total,
        expectancy: redondear(total.expectancy),
        profitFactor: total.profitFactor === null ? null : redondear(total.profitFactor),
      },
    },
    semillas: {
      motor,
      datos: hashDatos,
      dibujo: hashDibujo,
      aleatorio: semilla(`${motor}|${hashDatos}|${hashDibujo}|aleatorio`),
      bootstrap: semilla(`${motor}|${hashDatos}|${hashDibujo}|bootstrap`),
    },
    motivos,
  };
}

import type { Bar } from '../data/csv';
import {
  esTipoAceptado,
  type AnclaMapeada,
  type DibujoEntrada,
  type Geometria,
  type MotivoDescarte,
} from './tipos';

export type ConfigGeometria = {
  pivL: number;
  pivR: number;
  atrPeriod: number;
  tolATR: number;
  maxSlopeATR: number;
  closedOnly: boolean;
};

export const CONFIG: ConfigGeometria = {
  pivL: 3,
  pivR: 3,
  atrPeriod: 14,
  tolATR: 0.25,
  maxSlopeATR: 1.2,
  closedOnly: true,
};

export type Pivote = {
  bar: number;
  price: number;
  type: 1 | -1;
};

export type ResultadoMapeo = {
  ok: boolean;
  anclas: AnclaMapeada[];
  motivo: MotivoDescarte | null;
};

const DESVIO_FORZADO = 0.25;
/** Ratio de beneficio/riesgo que el chart pone por defecto al dibujar la posición. */
const RATIO_POR_DEFECTO = 2;

function numeroOpcion(options: Record<string, unknown> | undefined, clave: string): number | null {
  const valor = options?.[clave];
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

export function atrSerie(bars: Bar[], periodo: number): number[] {
  const p = Math.max(1, Math.floor(periodo));
  const out = new Array<number>(bars.length).fill(0);
  let prev = bars.length ? bars[0]!.close : 0;
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]!;
    const tr = i
      ? Math.max(bar.high - bar.low, Math.abs(bar.high - prev), Math.abs(bar.low - prev))
      : bar.high - bar.low;
    out[i] = i < p ? ((out[i - 1] ?? 0) * i) / (i + 1) + tr / (i + 1) : ((out[i - 1] ?? 0) * (p - 1) + tr) / p;
    prev = bar.close;
  }
  return out;
}

export function pivotes(bars: Bar[], L: number, R: number, last: number): Pivote[] {
  const out: Pivote[] = [];
  const from = Math.max(0, Math.floor(L));
  const to = Math.min(Math.floor(last) - Math.floor(R), bars.length - 1);
  for (let i = from; i <= to; i++) {
    const bar = bars[i]!;
    const bh = Math.max(bar.open, bar.close);
    const bl = Math.min(bar.open, bar.close);
    let isH = true;
    let isL = true;
    for (let k = 1; k <= L && (isH || isL); k++) {
      const left = bars[i - k]!;
      if (bh <= Math.max(left.open, left.close)) isH = false;
      if (bl >= Math.min(left.open, left.close)) isL = false;
    }
    for (let k = 1; k <= R && (isH || isL); k++) {
      if (i + k >= bars.length) {
        isH = false;
        isL = false;
        break;
      }
      const right = bars[i + k]!;
      if (bh < Math.max(right.open, right.close)) isH = false;
      if (bl > Math.min(right.open, right.close)) isL = false;
    }
    if (isH) out.push({ bar: i, price: bh, type: 1 });
    if (isL) out.push({ bar: i, price: bl, type: -1 });
  }
  return out;
}

function intervaloMediano(bars: Bar[]): number {
  const diffs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const diff = bars[i]!.time - bars[i - 1]!.time;
    if (diff > 0) diffs.push(diff);
  }
  if (!diffs.length) return 1;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)]!;
}

export function mapearBarra(bars: Bar[], time: number, ultimaCerrada = bars.length - 2): number | null {
  if (!bars.length || !Number.isFinite(time)) return null;

  const ultima = Math.min(Math.max(ultimaCerrada, 0), bars.length - 1);
  let lo = 0;
  let hi = bars.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid]!.time <= time) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (idx < 0) return null;

  const bar = Math.min(idx, ultima);
  const paso = intervaloMediano(bars);
  if (paso <= 0) return null;
  if ((time - bars[bar]!.time) / paso > 3) return null;
  return bar;
}

export function mapearAnclajes(
  bars: Bar[],
  anchors: DibujoEntrada['anchors'],
  ultimaCerrada = bars.length - 2,
): ResultadoMapeo {
  if (!anchors.length) return { ok: false, anclas: [], motivo: 'anclas_insuficientes' };

  const anclas: AnclaMapeada[] = [];
  for (const anchor of anchors) {
    if (!Number.isFinite(anchor.price)) {
      return { ok: false, anclas, motivo: 'fuera_de_rango' };
    }
    const bar = mapearBarra(bars, anchor.time, ultimaCerrada);
    if (bar === null) return { ok: false, anclas, motivo: 'fuera_de_rango' };
    anclas.push({ bar, precio: anchor.price, time: anchor.time });
  }
  return { ok: true, anclas, motivo: null };
}

export function lineaEn(a: number, pa: number, b: number, pb: number, x: number): number {
  return pa + ((pb - pa) * (x - a)) / (b - a || 1);
}

function desviacionEstandar(valores: number[]): number {
  if (!valores.length) return 0;
  const media = valores.reduce((total, valor) => total + valor, 0) / valores.length;
  const varianza = valores.reduce((total, valor) => total + (valor - media) ** 2, 0) / valores.length;
  return Math.sqrt(varianza);
}

function invalida(
  dibujo: DibujoEntrada,
  motivo: MotivoDescarte,
  anclas: AnclaMapeada[] = [],
): Geometria {
  return {
    id: dibujo.id,
    tipo: dibujo.type,
    anclas,
    pendienteATR: 0,
    toques: 0,
    barrasToque: [],
    desvio: 0,
    span: 0,
    atr: 0,
    anchoATR: 0,
    bordeAlto: null,
    bordeBajo: null,
    intencion: null,
    valida: false,
    motivo,
  };
}

function trendLine(
  dibujo: DibujoEntrada,
  bars: Bar[],
  anclas: AnclaMapeada[],
  config: ConfigGeometria,
  ultima: number,
): Geometria {
  if (anclas.length < 2) return invalida(dibujo, 'anclas_insuficientes', anclas);

  const [a, b] = anclas[0]!.bar <= anclas[1]!.bar ? [anclas[0]!, anclas[1]!] : [anclas[1]!, anclas[0]!];
  if (a.bar === b.bar) return invalida(dibujo, 'anclas_mismo_tiempo', anclas);

  const atr = atrSerie(bars, config.atrPeriod);
  const atrB = atr[b.bar] ?? 0;
  if (!(atrB > 0)) return invalida(dibujo, 'sin_barras', anclas);

  const pendiente = (b.precio - a.precio) / (b.bar - a.bar);
  const pendienteATR = pendiente / atrB;
  const base: Geometria = {
    id: dibujo.id,
    tipo: dibujo.type,
    anclas: [a, b],
    pendienteATR,
    toques: 0,
    barrasToque: [],
    desvio: 0,
    span: b.bar - a.bar,
    atr: atrB,
    anchoATR: 0,
    bordeAlto: null,
    bordeBajo: null,
    intencion: null,
    valida: true,
    motivo: null,
  };

  if (Math.abs(pendienteATR) > config.maxSlopeATR) {
    return { ...base, valida: false, motivo: 'dibujo_vertical' };
  }

  const distancias: number[] = [];
  const barrasToque: number[] = [];
  for (const pivote of pivotes(bars, config.pivL, config.pivR, ultima)) {
    if (pivote.bar < a.bar || pivote.bar > ultima) continue;
    const atrP = atr[pivote.bar] ?? 0;
    if (!(atrP > 0)) continue;
    const linea = lineaEn(a.bar, a.precio, b.bar, b.precio, pivote.bar);
    const distancia = Math.abs(pivote.price - linea) / atrP;
    if (distancia <= config.tolATR) {
      distancias.push(distancia);
      barrasToque.push(pivote.bar);
    }
  }

  const geo: Geometria = {
    ...base,
    toques: barrasToque.length,
    barrasToque,
    desvio: desviacionEstandar(distancias),
  };
  if (!geo.toques) return { ...geo, valida: false, motivo: 'dibujo_sin_toques' };
  if (geo.desvio > DESVIO_FORZADO) return { ...geo, valida: false, motivo: 'dibujo_forzado' };
  return geo;
}

function horizontalLine(
  dibujo: DibujoEntrada,
  bars: Bar[],
  anclas: AnclaMapeada[],
  config: ConfigGeometria,
  ultima: number,
): Geometria {
  if (!anclas.length) return invalida(dibujo, 'anclas_insuficientes', anclas);

  const a = anclas[0]!;
  const atr = atrSerie(bars, config.atrPeriod);
  const atrU = atr[ultima] ?? 0;
  if (!(atrU > 0)) return invalida(dibujo, 'sin_barras', anclas);

  const distancias: number[] = [];
  const barrasToque: number[] = [];
  for (const pivote of pivotes(bars, config.pivL, config.pivR, ultima)) {
    if (pivote.bar > ultima) continue;
    const atrP = atr[pivote.bar] ?? 0;
    if (!(atrP > 0)) continue;
    const distancia = Math.abs(pivote.price - a.precio) / atrP;
    if (distancia <= config.tolATR) {
      distancias.push(distancia);
      barrasToque.push(pivote.bar);
    }
  }

  const geo: Geometria = {
    id: dibujo.id,
    tipo: dibujo.type,
    anclas,
    pendienteATR: 0,
    toques: barrasToque.length,
    barrasToque,
    desvio: desviacionEstandar(distancias),
    span: ultima - a.bar,
    atr: atrU,
    anchoATR: 0,
    bordeAlto: null,
    bordeBajo: null,
    intencion: null,
    valida: true,
    motivo: null,
  };
  if (!geo.toques) return { ...geo, valida: false, motivo: 'dibujo_sin_toques' };
  if (geo.desvio > DESVIO_FORZADO) return { ...geo, valida: false, motivo: 'dibujo_forzado' };
  return geo;
}

function parallelChannel(
  dibujo: DibujoEntrada,
  bars: Bar[],
  anclas: AnclaMapeada[],
  config: ConfigGeometria,
  ultima: number,
): Geometria {
  if (anclas.length < 3) return invalida(dibujo, 'anclas_insuficientes', anclas);

  const [a, b, c] = anclas as [AnclaMapeada, AnclaMapeada, AnclaMapeada];
  if (a.bar === b.bar) return invalida(dibujo, 'anclas_mismo_tiempo', anclas);

  const atr = atrSerie(bars, config.atrPeriod);
  const atrB = atr[b.bar] ?? 0;
  if (!(atrB > 0)) return invalida(dibujo, 'sin_barras', anclas);

  const pendiente = (b.precio - a.precio) / (b.bar - a.bar);
  const pendienteATR = pendiente / atrB;
  // El tercer anclaje fija por dónde pasa la paralela: su distancia a la base.
  const ancho = c.precio - lineaEn(a.bar, a.precio, b.bar, b.precio, c.bar);

  const base: Geometria = {
    id: dibujo.id,
    tipo: dibujo.type,
    anclas: [a, b, c],
    pendienteATR,
    toques: 0,
    barrasToque: [],
    desvio: 0,
    span: Math.abs(b.bar - a.bar),
    atr: atrB,
    anchoATR: Math.abs(ancho) / atrB,
    bordeAlto: null,
    bordeBajo: null,
    intencion: null,
    valida: true,
    motivo: null,
  };

  if (!(Math.abs(ancho) > 0)) return { ...base, valida: false, motivo: 'rango_invalido' };
  if (Math.abs(pendienteATR) > config.maxSlopeATR) {
    return { ...base, valida: false, motivo: 'dibujo_vertical' };
  }

  const desde = Math.min(a.bar, b.bar, c.bar);
  const distancias: number[] = [];
  const barrasToque: number[] = [];
  for (const pivote of pivotes(bars, config.pivL, config.pivR, ultima)) {
    if (pivote.bar < desde || pivote.bar > ultima) continue;
    const atrP = atr[pivote.bar] ?? 0;
    if (!(atrP > 0)) continue;
    const lineaBase = lineaEn(a.bar, a.precio, b.bar, b.precio, pivote.bar);
    const distancia =
      Math.min(
        Math.abs(pivote.price - lineaBase),
        Math.abs(pivote.price - (lineaBase + ancho)),
      ) / atrP;
    if (distancia <= config.tolATR) {
      distancias.push(distancia);
      barrasToque.push(pivote.bar);
    }
  }

  const geo: Geometria = {
    ...base,
    toques: barrasToque.length,
    barrasToque,
    desvio: desviacionEstandar(distancias),
  };
  if (!geo.toques) return { ...geo, valida: false, motivo: 'dibujo_sin_toques' };
  if (geo.desvio > DESVIO_FORZADO) return { ...geo, valida: false, motivo: 'dibujo_forzado' };
  return geo;
}

function rectangle(
  dibujo: DibujoEntrada,
  bars: Bar[],
  anclas: AnclaMapeada[],
  config: ConfigGeometria,
  ultima: number,
): Geometria {
  if (anclas.length < 2) return invalida(dibujo, 'anclas_insuficientes', anclas);

  const [a, b] = anclas as [AnclaMapeada, AnclaMapeada];
  const barA = Math.min(a.bar, b.bar);
  const barB = Math.max(a.bar, b.bar);
  if (barA === barB) return invalida(dibujo, 'anclas_mismo_tiempo', anclas);

  const alto = Math.max(a.precio, b.precio);
  const bajo = Math.min(a.precio, b.precio);
  if (!(alto > bajo)) return invalida(dibujo, 'rango_invalido', anclas);

  const atr = atrSerie(bars, config.atrPeriod);
  const atrU = atr[ultima] ?? 0;
  if (!(atrU > 0)) return invalida(dibujo, 'sin_barras', anclas);

  const distancias: number[] = [];
  const barrasToque: number[] = [];
  for (const pivote of pivotes(bars, config.pivL, config.pivR, ultima)) {
    if (pivote.bar < barA || pivote.bar > ultima) continue;
    const atrP = atr[pivote.bar] ?? 0;
    if (!(atrP > 0)) continue;
    const distancia = Math.min(Math.abs(pivote.price - alto), Math.abs(pivote.price - bajo)) / atrP;
    if (distancia <= config.tolATR) {
      distancias.push(distancia);
      barrasToque.push(pivote.bar);
    }
  }

  const geo: Geometria = {
    id: dibujo.id,
    tipo: dibujo.type,
    anclas: [a, b],
    pendienteATR: 0,
    toques: barrasToque.length,
    barrasToque,
    desvio: desviacionEstandar(distancias),
    span: barB - barA,
    atr: atrU,
    anchoATR: Math.abs(alto - bajo) / atrU,
    bordeAlto: alto,
    bordeBajo: bajo,
    intencion: null,
    valida: true,
    motivo: null,
  };
  if (!geo.toques) return { ...geo, valida: false, motivo: 'dibujo_sin_toques' };
  if (geo.desvio > DESVIO_FORZADO) return { ...geo, valida: false, motivo: 'dibujo_forzado' };
  return geo;
}

function riskReward(
  dibujo: DibujoEntrada,
  bars: Bar[],
  anclas: AnclaMapeada[],
  config: ConfigGeometria,
  ultima: number,
): Geometria {
  if (anclas.length < 2) return invalida(dibujo, 'anclas_insuficientes', anclas);

  const [entrada, stop] = anclas as [AnclaMapeada, AnclaMapeada];
  if (!Number.isFinite(entrada.precio) || !Number.isFinite(stop.precio)) {
    return invalida(dibujo, 'fuera_de_rango', anclas);
  }
  if (entrada.precio === stop.precio) return invalida(dibujo, 'rango_invalido', anclas);

  const ratio = numeroOpcion(dibujo.options, 'rewardRatio') ?? RATIO_POR_DEFECTO;
  if (!(ratio > 0)) return invalida(dibujo, 'rango_invalido', anclas);

  const riesgo = Math.abs(entrada.precio - stop.precio);
  const larga = stop.precio < entrada.precio;
  const objetivo = larga
    ? entrada.precio + riesgo * ratio
    : entrada.precio - riesgo * ratio;
  const atr = atrSerie(bars, config.atrPeriod);

  return {
    id: dibujo.id,
    tipo: dibujo.type,
    anclas: [entrada, stop],
    pendienteATR: 0,
    toques: 0,
    barrasToque: [],
    desvio: 0,
    span: Math.abs(stop.bar - entrada.bar),
    atr: atr[ultima] ?? 0,
    anchoATR: 0,
    bordeAlto: null,
    bordeBajo: null,
    intencion: {
      clase: 'riesgoBeneficio',
      entrada: entrada.precio,
      stop: stop.precio,
      objetivo,
      direccion: larga ? 'larga' : 'corta',
      ratio,
    },
    valida: true,
    motivo: null,
  };
}

function arrow(
  dibujo: DibujoEntrada,
  bars: Bar[],
  anclas: AnclaMapeada[],
  config: ConfigGeometria,
  ultima: number,
): Geometria {
  if (anclas.length < 2) return invalida(dibujo, 'anclas_insuficientes', anclas);

  const [desde, hasta] = anclas as [AnclaMapeada, AnclaMapeada];
  if (desde.bar === hasta.bar && desde.precio === hasta.precio) {
    return invalida(dibujo, 'rango_invalido', anclas);
  }

  const atr = atrSerie(bars, config.atrPeriod);
  return {
    id: dibujo.id,
    tipo: dibujo.type,
    anclas: [desde, hasta],
    pendienteATR: 0,
    toques: 0,
    barrasToque: [],
    desvio: 0,
    span: Math.abs(hasta.bar - desde.bar),
    atr: atr[ultima] ?? 0,
    anchoATR: 0,
    bordeAlto: null,
    bordeBajo: null,
    intencion: {
      clase: 'flecha',
      desde: desde.precio,
      hasta: hasta.precio,
      direccion: hasta.precio >= desde.precio ? 'larga' : 'corta',
    },
    valida: true,
    motivo: null,
  };
}

export function calcularGeometria(
  dibujo: DibujoEntrada,
  bars: Bar[],
  opciones: { ultimaCerrada?: number; config?: Partial<ConfigGeometria> } = {},
): Geometria {
  if (!esTipoAceptado(dibujo.type)) return invalida(dibujo, 'tipo_no_aceptado');
  if (bars.length < 2) return invalida(dibujo, 'sin_barras');

  const config: ConfigGeometria = { ...CONFIG, ...(opciones.config ?? {}) };
  const ultima = opciones.ultimaCerrada ?? (config.closedOnly ? bars.length - 2 : bars.length - 1);
  const ultimaBarra = Math.min(Math.max(ultima, 0), bars.length - 1);
  if (ultimaBarra < 1) return invalida(dibujo, 'sin_barras');

  const mapeo = mapearAnclajes(bars, dibujo.anchors, ultimaBarra);
  if (!mapeo.ok) return invalida(dibujo, mapeo.motivo ?? 'fuera_de_rango', mapeo.anclas);

  switch (dibujo.type) {
    case 'trendLine':
      return trendLine(dibujo, bars, mapeo.anclas, config, ultimaBarra);
    case 'horizontalLine':
      return horizontalLine(dibujo, bars, mapeo.anclas, config, ultimaBarra);
    case 'parallelChannel':
      return parallelChannel(dibujo, bars, mapeo.anclas, config, ultimaBarra);
    case 'rectangle':
      return rectangle(dibujo, bars, mapeo.anclas, config, ultimaBarra);
    case 'riskReward':
      return riskReward(dibujo, bars, mapeo.anclas, config, ultimaBarra);
    case 'arrow':
      return arrow(dibujo, bars, mapeo.anclas, config, ultimaBarra);
  }

  // Inalcanzable mientras `TIPOS_ACEPTADOS` y el `switch` coincidan; deja el
  // contrato explícito para quien añada una herramienta nueva.
  return invalida(dibujo, 'geometria_no_implementada', mapeo.anclas);
}

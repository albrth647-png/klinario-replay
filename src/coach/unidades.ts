/**
 * C4a · Unidades y pips.
 *
 * Convierte una distancia en precio a la unidad que usa el usuario para el
 * activo: pips en forex, dólares en acciones/cripto/materias, puntos en el
 * resto. Sin dependencias: lee `tickSize` de la ficha.
 *
 * Regla de pips (§5): un pip es 0,01 cuando la cotización es JPY y 0,0001
 * en el resto de forex, salvo que el tick sea más fino que 1 pip (5
 * decimales), en cuyo caso el pip son 10 ticks. Nunca se asume un número fijo
 * de ticks por pip.
 */

export type Unidad = 'pips' | 'puntos' | 'dolares';

export type FichaUnidad = {
  assetClass: string;
  tickSize: number;
  symbol: string;
  currency?: string;
};

export type UnidadInfo = {
  unidad: Unidad;
  /** Cuánto precio vale una unidad. */
  factor: number;
  decimales: number;
  etiqueta: string;
};

/** Deriva la unidad a partir de la ficha del instrumento. */
export function unidadDe(spec: FichaUnidad): UnidadInfo {
  if (spec.assetClass === 'forex') {
    const jpy = /JPY/i.test(spec.symbol);
    const factor = jpy
      ? 0.01
      : spec.tickSize <= 0.00002
        ? spec.tickSize * 10
        : 0.0001;
    return { unidad: 'pips', factor, decimales: jpy ? 1 : 1, etiqueta: 'pips' };
  }

  if (spec.assetClass === 'commodity' || spec.assetClass === 'crypto' || spec.assetClass === 'stock') {
    return {
      unidad: 'dolares',
      factor: 1,
      decimales: 2,
      etiqueta: spec.currency || 'USD',
    };
  }

  const factor = spec.tickSize > 0 ? spec.tickSize : 0.01;
  return { unidad: 'puntos', factor, decimales: 2, etiqueta: 'pts' };
}

function comoInfo(entrada: FichaUnidad | UnidadInfo): UnidadInfo {
  if ('unidad' in entrada && 'factor' in entrada) return entrada as UnidadInfo;
  return unidadDe(entrada as FichaUnidad);
}

/** Convierte una distancia en precio a la unidad del activo. */
export function aUnidad(valorPrecio: number, entrada: FichaUnidad | UnidadInfo): number {
  const info = comoInfo(entrada);
  if (!Number.isFinite(valorPrecio) || info.factor <= 0) return 0;
  return Math.round((valorPrecio / info.factor) * 10 ** info.decimales) / 10 ** info.decimales;
}

/** Formatea una distancia en precio con la unidad del activo. */
export function formatearUnidad(valorPrecio: number, entrada: FichaUnidad | UnidadInfo): string {
  const info = comoInfo(entrada);
  return `${aUnidad(valorPrecio, info).toFixed(info.decimales)} ${info.etiqueta}`;
}

/** Distancia entre dos precios en la unidad del activo. */
export function distanciaEnUnidades(
  a: number,
  b: number,
  entrada: FichaUnidad | UnidadInfo,
): number {
  return aUnidad(Math.abs(a - b), entrada);
}

/** Etiqueta corta para ejes y tooltips. */
export function etiquetaUnidad(entrada: FichaUnidad | UnidadInfo): string {
  return comoInfo(entrada).etiqueta;
}

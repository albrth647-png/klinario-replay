/**
 * Indicadores del script: EMA, SMA y ATR de Wilder.
 *
 * Se escriben aquí, no en `coach/geometria.ts`, porque el motor del script necesita
 * exactamente el mismo cálculo que `mt5-adversario/motor-reglas/motor.mjs`: el ATR no
 * está listo hasta la vela `periodo - 1` (`NaN` antes) y la EMA arranca en el primer
 * cierre. `atrSerie` rellena medias parciales en las primeras velas, así que no sirve
 * como patrón de equivalencia; coinciden a partir de `periodo - 1`.
 *
 * Módulo puro: sin DOM, sin red, sin reloj y sin `Math.random`.
 */

import type { Bar } from '../data/csv';

/** Un periodo menor que 1 se trata como 1: el motor solo recibe periodos positivos. */
function normalizarPeriodo(periodo: number): number {
  const n = Math.floor(periodo);
  return n >= 1 ? n : 1;
}

/**
 * Media móvil exponencial sobre los cierres.
 *
 * Arranca en el primer cierre y aplica `k = 2 / (periodo + 1)`. Una serie con `NaN`
 * se reanuda en el primer valor válido, igual que el motor.
 */
export function ema(serie: readonly number[], periodo: number): number[] {
  if (serie.length === 0) return [];
  const k = 2 / (normalizarPeriodo(periodo) + 1);
  const salida = new Array<number>(serie.length);
  let previo = Number.NaN;

  for (let i = 0; i < serie.length; i++) {
    const valor = serie[i]!;
    previo = Number.isNaN(previo) ? valor : valor * k + previo * (1 - k);
    salida[i] = previo;
  }
  return salida;
}

/**
 * Media móvil simple.
 *
 * `NaN` hasta completar el periodo: no hay media parcial. Es lo que permite que una
 * regla que usa `sma30` no dispare en las primeras 29 velas.
 */
export function sma(serie: readonly number[], periodo: number): number[] {
  if (serie.length === 0) return [];
  const n = normalizarPeriodo(periodo);
  const salida = new Array<number>(serie.length).fill(Number.NaN);
  let suma = 0;

  for (let i = 0; i < serie.length; i++) {
    suma += serie[i]!;
    if (i >= n) suma -= serie[i - n]!;
    if (i >= n - 1) salida[i] = suma / n;
  }
  return salida;
}

/** Rango verdadero de cada vela: el de la primera es su propio rango. */
function rangosVerdaderos(bars: readonly Bar[]): number[] {
  const salida = new Array<number>(bars.length);

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]!;
    if (i === 0) {
      salida[i] = bar.high - bar.low;
      continue;
    }
    const cierrePrevio = bars[i - 1]!.close;
    salida[i] = Math.max(
      bar.high - bar.low,
      Math.abs(bar.high - cierrePrevio),
      Math.abs(bar.low - cierrePrevio),
    );
  }
  return salida;
}

/**
 * ATR de Wilder.
 *
 * Semilla = media de los `n` primeros rangos verdaderos, después
 * `(anterior * (n - 1) + tr) / n`. `NaN` antes de la vela `n - 1`, como el motor:
 * sin ATR no se opera, y una media parcial sería un ATR falso.
 */
export function atr(bars: readonly Bar[], periodo: number): number[] {
  if (bars.length === 0) return [];
  const n = normalizarPeriodo(periodo);
  const tr = rangosVerdaderos(bars);
  const salida = new Array<number>(bars.length).fill(Number.NaN);
  if (tr.length < n) return salida;

  let suma = 0;
  for (let i = 0; i < n; i++) suma += tr[i]!;

  let previo = suma / n;
  salida[n - 1] = previo;
  for (let i = n; i < tr.length; i++) {
    previo = (previo * (n - 1) + tr[i]!) / n;
    salida[i] = previo;
  }
  return salida;
}

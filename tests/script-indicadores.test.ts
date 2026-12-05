import { describe, expect, test } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Bar } from '../src/data/csv';
import { atr, ema, sma } from '../src/script/indicadores';

const T0 = 1_700_000_000;
const PASO = 60;

/**
 * Velas cuyo rango verdadero es `i + 1`: high = 100 + (i+1)/2, low = 100 - (i+1)/2 y
 * cierre constante en 100. El TR de cada vela es exactamente `i + 1`, así el ATR se
 * puede comprobar a mano sin depender de la implementación.
 */
function barrasDeRango(n: number): Bar[] {
  const bars: Bar[] = [];
  for (let i = 0; i < n; i++) {
    const medio = (i + 1) / 2;
    bars.push({
      time: T0 + i * PASO,
      open: 100,
      high: 100 + medio,
      low: 100 - medio,
      close: 100,
      volume: 1,
    });
  }
  return bars;
}

/** Velas de rango constante 2: high 101, low 99 y cierre 100. */
function barrasPlanas(n: number): Bar[] {
  return Array.from({ length: n }, (_, i) => ({
    time: T0 + i * PASO,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 1,
  }));
}

describe('script · EMA', () => {
  test('arranca en el primer valor y aplica k = 2/(n+1)', () => {
    // k = 0.5 para n = 3: 1 → 1.5 → 2.25 → 3.125 → 4.0625
    expect(ema([1, 2, 3, 4, 5], 3)).toEqual([1, 1.5, 2.25, 3.125, 4.0625]);
  });

  test('con una vela devuelve ese cierre', () => {
    expect(ema([10], 5)).toEqual([10]);
  });

  test('sin velas devuelve vacío', () => {
    expect(ema([], 30)).toEqual([]);
  });
});

describe('script · SMA', () => {
  test('no hay media hasta completar el periodo', () => {
    // n = 3: NaN, NaN, 2, 3, 4
    const salida = sma([1, 2, 3, 4, 5], 3);
    expect(salida[0]).toBeNaN();
    expect(salida[1]).toBeNaN();
    expect(salida.slice(2)).toEqual([2, 3, 4]);
  });

  test('sin velas devuelve vacío', () => {
    expect(sma([], 30)).toEqual([]);
  });
});

describe('script · ATR de Wilder', () => {
  test('no hay ATR antes de la vela n-1: sin ATR no se opera', () => {
    const salida = atr(barrasDeRango(10), 3);
    expect(salida[0]).toBeNaN();
    expect(salida[1]).toBeNaN();
    expect(salida[2]).not.toBeNaN();
  });

  test('la semilla es la media de los n primeros rangos verdaderos', () => {
    // TR = 1, 2, 3 → semilla = (1+2+3)/3 = 2
    const salida = atr(barrasDeRango(5), 3);
    expect(salida[2]).toBeCloseTo(2, 10);
  });

  test('después aplica la recursión (anterior·(n-1) + TR)/n', () => {
    const salida = atr(barrasDeRango(5), 3);
    expect(salida[3]).toBeCloseTo(((2 * 2 + 4) / 3), 10);
    expect(salida[4]).toBeCloseTo(((((2 * 2 + 4) / 3) * 2 + 5) / 3), 10);
  });

  test('con rango constante devuelve ese rango', () => {
    const salida = atr(barrasPlanas(20), 14);
    for (let i = 13; i < salida.length; i++) expect(salida[i]).toBeCloseTo(2, 10);
  });

  test('con periodo 1 devuelve los rangos verdaderos', () => {
    // TR = 1, 2, 3, 4, 5
    expect(atr(barrasDeRango(5), 1).map((v) => Math.round(v))).toEqual([1, 2, 3, 4, 5]);
  });

  test('sin velas devuelve vacío', () => {
    expect(atr([], 14)).toEqual([]);
  });
});

describe('script · prohibición de Math.random', () => {
  test('ningún módulo del script usa Math.random', () => {
    const dir = join(__dirname, '..', 'src', 'script');
    const archivos = readdirSync(dir).filter((f) => f.endsWith('.ts'));
    const llamada = /Math\s*\.\s*random\s*\(/;
    const culpables = archivos.filter((f) => llamada.test(readFileSync(join(dir, f), 'utf8')));
    expect(culpables).toEqual([]);
  });
});

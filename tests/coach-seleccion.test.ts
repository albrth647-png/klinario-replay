import { describe, expect, test } from 'vitest';

import type { Bar } from '../src/data/csv';
import { rejilla } from '../src/coach/familias';
import { seleccionarParametros } from '../src/coach/seleccion';
import type { DibujoEntrada } from '../src/coach/tipos';
import { metricas, simularRegla } from '../src/coach/validar';

const T0 = 1_700_000_000;
const PASO = 60;
const CIERRES = [100.15, 100.2, 100.4, 100.6, 100.8, 101.0, 100.9, 100.7, 100.4, 100.0];

/** Ciclo de 10 velas que vuelve a tocar 100: soporte limpio cada 10 barras. */
function ciclo(n = 1200): Bar[] {
  const bars: Bar[] = [];
  let previo = 100.0;
  for (let i = 0; i < n; i++) {
    const close = CIERRES[i % CIERRES.length]!;
    const open = i === 0 ? 100.0 : previo;
    bars.push({
      time: T0 + i * PASO,
      open,
      high: Math.max(open, close) + 0.01,
      low: Math.min(open, close) - 0.01,
      close,
      volume: 1,
    });
    previo = close;
  }
  return bars;
}

function soporte(bars: Bar[], precio = 100): DibujoEntrada {
  return {
    id: 'h',
    type: 'horizontalLine',
    anchors: [{ time: bars[9]!.time, price: precio }],
  };
}

describe('selección determinista de parámetros', () => {
  test('elige una combinación de la rejilla y es reproducible', () => {
    const bars = ciclo();
    const parametros = rejilla('F3');
    const opciones = {
      dibujo: soporte(bars),
      familia: 'F3' as const,
      parametros,
      direccion: 'larga' as const,
      bars,
      costes: 0,
    };

    const a = seleccionarParametros(opciones);
    const b = seleccionarParametros(opciones);

    expect(a).not.toBeNull();
    expect(a).toEqual(b);
    expect(a!.evaluados).toBe(parametros.length);
    expect(a!.muestraCorta).toBe(false);
    expect(parametros).toContainEqual(a!.parametros);
  });

  test('ordena por expectancy IS, no por el tramo OOS', () => {
    const bars = ciclo();
    const dibujo = soporte(bars);
    const seleccion = seleccionarParametros({
      dibujo,
      familia: 'F3',
      parametros: rejilla('F3'),
      direccion: 'larga',
      bars,
      costes: 0,
    });

    const evaluaciones = rejilla('F3').map((parametros) => {
      const trades = simularRegla(
        bars,
        { dibujo, familia: 'F3', parametros, direccion: 'larga' },
        { costes: 0 },
      );
      return metricas(trades.filter((trade) => !trade.oos));
    });
    const conMuestra = evaluaciones.filter((is) => is.operaciones >= 5);
    const maxExpectancy = Math.max(...conMuestra.map((is) => is.expectancy));

    expect(seleccion).not.toBeNull();
    expect(seleccion!.is.operaciones).toBeGreaterThanOrEqual(5);
    expect(seleccion!.is.expectancy).toBeCloseTo(maxExpectancy, 10);
  });

  test('sin señales en la serie no inventa una combinación', () => {
    const bars = ciclo(300);
    const seleccion = seleccionarParametros({
      dibujo: soporte(bars, 500),
      familia: 'F3',
      parametros: rejilla('F3'),
      direccion: 'larga',
      bars,
      costes: 0,
    });
    expect(seleccion).toBeNull();
  });

  test('una rejilla vacía no se puede seleccionar', () => {
    const bars = ciclo(300);
    expect(
      seleccionarParametros({
        dibujo: soporte(bars),
        familia: 'F4',
        parametros: [],
        direccion: 'larga',
        bars,
        costes: 0,
      }),
    ).toBeNull();
  });
});

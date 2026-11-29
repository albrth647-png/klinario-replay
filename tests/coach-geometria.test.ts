import { describe, expect, test } from 'vitest';

import type { Bar } from '../src/data/csv';
import {
  CONFIG,
  atrSerie,
  calcularGeometria,
  mapearBarra,
  pivotes,
} from '../src/coach/geometria';

const T0 = Date.UTC(2024, 0, 1);
const PASO = 60_000;

function barra(time: number, close: number): Bar {
  return { time, open: close, high: close + 0.1, low: close - 0.1, close, volume: 1 };
}

function barrasTendencia(n = 40): Bar[] {
  return Array.from({ length: n }, (_, i) => {
    const linea = 100 + 0.1 * i;
    const time = T0 + i * PASO;
    if (i === 5 || i === 15 || i === 25) {
      return { time, open: linea - 0.2, close: linea + 0.2, high: linea + 0.2, low: linea - 0.2, volume: 1 };
    }
    return { time, open: linea + 0.2, close: linea + 0.2, high: linea + 0.3, low: linea + 0.1, volume: 1 };
  });
}

function barrasPlanas(n = 40): Bar[] {
  return Array.from({ length: n }, (_, i) => {
    const time = T0 + i * PASO;
    if (i === 5 || i === 15 || i === 25) {
      return { time, open: 100, close: 100.2, high: 100.2, low: 100, volume: 1 };
    }
    return { time, open: 100.2, close: 100.2, high: 100.3, low: 100.1, volume: 1 };
  });
}

function dibujo(type: string, anchors: Array<{ time: number; price: number }>) {
  return { id: 'dibujo-1', type, anchors };
}

describe('mapeo de tiempo a barra', () => {
  test('encuentra la coincidencia exacta', () => {
    const barras = barrasTendencia(10);
    expect(mapearBarra(barras, barras[5]!.time, 8)).toBe(5);
  });

  test('si no hay barra exacta usa la cerrada anterior', () => {
    const barras = [
      barra(T0, 100),
      barra(T0 + PASO, 101),
      barra(T0 + 3 * PASO, 102),
      barra(T0 + 4 * PASO, 103),
    ];
    expect(mapearBarra(barras, T0 + 2 * PASO, 2)).toBe(1);
  });

  test('ignora la vela en formación', () => {
    const barras = [barra(T0, 100), barra(T0 + PASO, 101), barra(T0 + 2 * PASO, 102), barra(T0 + 3 * PASO, 103)];
    expect(mapearBarra(barras, barras[3]!.time, 2)).toBe(2);
  });

  test('más de tres barras de distancia queda fuera de rango', () => {
    const barras = [barra(T0, 100), barra(T0 + PASO, 101), barra(T0 + 2 * PASO, 102), barra(T0 + 3 * PASO, 103)];
    expect(mapearBarra(barras, T0 + 6 * PASO, 2)).toBeNull();
    expect(mapearBarra(barras, T0 - PASO, 2)).toBeNull();
  });
});

describe('ATR y pivotes', () => {
  test('el ATR de una serie plana es constante', () => {
    const atr = atrSerie(barrasPlanas(), CONFIG.atrPeriod);
    for (const valor of atr) expect(valor).toBeCloseTo(0.2, 10);
  });

  test('detecta solo los mínimos de cuerpo preparados', () => {
    const piv = pivotes(barrasTendencia(), CONFIG.pivL, CONFIG.pivR, 38);
    expect(piv.filter((p) => p.type === -1).map((p) => p.bar)).toEqual([5, 15, 25]);
  });
});

describe('geometría de trendLine', () => {
  test('mide tres toques, pendiente en ATR y desvío cero', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('trendLine', [
        { time: barras[5]!.time, price: 100.3 },
        { time: barras[25]!.time, price: 102.3 },
      ]),
      barras,
    );

    expect(geo.valida).toBe(true);
    expect(geo.motivo).toBeNull();
    expect(geo.toques).toBe(3);
    expect(geo.barrasToque).toEqual([5, 15, 25]);
    expect(geo.pendienteATR).toBeCloseTo(0.44, 2);
    expect(geo.desvio).toBeCloseTo(0, 10);
    expect(geo.span).toBe(20);
    expect(geo.atr).toBeCloseTo(0.227, 3);
    expect(geo.anclas.map((a) => a.bar)).toEqual([5, 25]);
  });

  test('ordena los anclajes dibujados de derecha a izquierda', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('trendLine', [
        { time: barras[25]!.time, price: 102.3 },
        { time: barras[5]!.time, price: 100.3 },
      ]),
      barras,
    );
    expect(geo.anclas.map((a) => a.bar)).toEqual([5, 25]);
    expect(geo.pendienteATR).toBeCloseTo(0.44, 2);
  });

  test('descarta una raya vertical', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('trendLine', [
        { time: barras[5]!.time, price: 100.3 },
        { time: barras[6]!.time, price: 101.3 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(false);
    expect(geo.motivo).toBe('dibujo_vertical');
  });

  test('descarta una línea sin toques', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('trendLine', [
        { time: barras[5]!.time, price: 101.3 },
        { time: barras[25]!.time, price: 103.3 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(false);
    expect(geo.motivo).toBe('dibujo_sin_toques');
    expect(geo.toques).toBe(0);
  });

  test('descarta anclajes en la misma barra', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('trendLine', [
        { time: barras[5]!.time, price: 100.3 },
        { time: barras[5]!.time, price: 101.3 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(false);
    expect(geo.motivo).toBe('anclas_mismo_tiempo');
  });

  test('descarta un anclaje fuera de la serie', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('trendLine', [
        { time: T0 - 10 * PASO, price: 100 },
        { time: barras[25]!.time, price: 102.3 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(false);
    expect(geo.motivo).toBe('fuera_de_rango');
  });

  test('es determinista', () => {
    const barras = barrasTendencia();
    const d = dibujo('trendLine', [
      { time: barras[5]!.time, price: 100.3 },
      { time: barras[25]!.time, price: 102.3 },
    ]);
    expect(calcularGeometria(d, barras)).toEqual(calcularGeometria(d, barras));
  });
});

describe('geometría de horizontalLine', () => {
  test('cuenta los pivotes que tocan el nivel', () => {
    const barras = barrasPlanas();
    const geo = calcularGeometria(
      dibujo('horizontalLine', [{ time: barras[5]!.time, price: 100 }]),
      barras,
    );
    expect(geo.valida).toBe(true);
    expect(geo.toques).toBe(3);
    expect(geo.barrasToque).toEqual([5, 15, 25]);
    expect(geo.pendienteATR).toBe(0);
    expect(geo.desvio).toBeCloseTo(0, 10);
    expect(geo.span).toBe(33);
  });
});

describe('geometría de parallelChannel', () => {
  test('mide la base, la paralela y su anchura en ATR', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('parallelChannel', [
        { time: barras[5]!.time, price: 100.3 },
        { time: barras[25]!.time, price: 102.3 },
        { time: barras[15]!.time, price: 101.8 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(true);
    expect(geo.motivo).toBeNull();
    expect(geo.toques).toBe(3);
    expect(geo.barrasToque).toEqual([5, 15, 25]);
    expect(geo.pendienteATR).toBeCloseTo(0.44, 2);
    expect(geo.anchoATR).toBeCloseTo(2.2, 1);
    expect(geo.desvio).toBeCloseTo(0, 10);
    expect(geo.span).toBe(20);
  });

  test('exige tres anclajes', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('parallelChannel', [
        { time: barras[5]!.time, price: 100.3 },
        { time: barras[25]!.time, price: 102.3 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(false);
    expect(geo.motivo).toBe('anclas_insuficientes');
  });

  test('cuenta también los toques de la paralela', () => {
    const barras = barrasTendencia();
    // Base 0,5 por encima de los pivotes: los tres caen sobre la paralela.
    const geo = calcularGeometria(
      dibujo('parallelChannel', [
        { time: barras[5]!.time, price: 100.8 },
        { time: barras[25]!.time, price: 102.8 },
        { time: barras[15]!.time, price: 101.3 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(true);
    expect(geo.barrasToque).toEqual([5, 15, 25]);
    expect(geo.desvio).toBeCloseTo(0, 10);
    expect(geo.anchoATR).toBeCloseTo(2.2, 1);
  });
});

describe('geometría de rectangle', () => {
  test('toma los dos bordes y cuenta los toques en cualquiera', () => {
    const barras = barrasPlanas();
    const geo = calcularGeometria(
      dibujo('rectangle', [
        { time: barras[5]!.time, price: 100.2 },
        { time: barras[25]!.time, price: 100 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(true);
    expect(geo.bordeAlto).toBe(100.2);
    expect(geo.bordeBajo).toBe(100);
    expect(geo.toques).toBe(3);
    expect(geo.barrasToque).toEqual([5, 15, 25]);
    expect(geo.pendienteATR).toBe(0);
    expect(geo.span).toBe(20);
    expect(geo.anchoATR).toBeCloseTo(1, 10);
  });

  test('un rectángulo sin altura se descarta', () => {
    const barras = barrasPlanas();
    const geo = calcularGeometria(
      dibujo('rectangle', [
        { time: barras[5]!.time, price: 100 },
        { time: barras[25]!.time, price: 100 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(false);
    expect(geo.motivo).toBe('rango_invalido');
  });

  test('un rectángulo sin toques se descarta', () => {
    const barras = barrasPlanas();
    const geo = calcularGeometria(
      dibujo('rectangle', [
        { time: barras[5]!.time, price: 110 },
        { time: barras[25]!.time, price: 109 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(false);
    expect(geo.motivo).toBe('dibujo_sin_toques');
  });
});

describe('intención declarada: riskReward y arrow', () => {
  test('riskReward lee entrada, stop y ratio del propio dibujo', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      {
        ...dibujo('riskReward', [
          { time: barras[5]!.time, price: 103 },
          { time: barras[25]!.time, price: 101 },
        ]),
        options: { rewardRatio: 3 },
      },
      barras,
    );
    expect(geo.valida).toBe(true);
    expect(geo.toques).toBe(0);
    expect(geo.intencion).toEqual({
      clase: 'riesgoBeneficio',
      entrada: 103,
      stop: 101,
      objetivo: 109,
      direccion: 'larga',
      ratio: 3,
    });
  });

  test('riskReward usa ratio 2 por defecto y detecta el corto', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('riskReward', [
        { time: barras[5]!.time, price: 101 },
        { time: barras[25]!.time, price: 103 },
      ]),
      barras,
    );
    expect(geo.intencion).toMatchObject({ direccion: 'corta', objetivo: 97, ratio: 2 });
  });

  test('riskReward con entrada igual al stop se descarta', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('riskReward', [
        { time: barras[5]!.time, price: 101 },
        { time: barras[25]!.time, price: 101 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(false);
    expect(geo.motivo).toBe('rango_invalido');
  });

  test('arrow declara la dirección de la entrada', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('arrow', [
        { time: barras[5]!.time, price: 100 },
        { time: barras[25]!.time, price: 102 },
      ]),
      barras,
    );
    expect(geo.valida).toBe(true);
    expect(geo.intencion).toEqual({ clase: 'flecha', desde: 100, hasta: 102, direccion: 'larga' });
    expect(geo.span).toBe(20);
  });
});

describe('vocabulario', () => {
  test('ignora un tipo fuera del vocabulario', () => {
    const geo = calcularGeometria(
      dibujo('fibRetracement', [{ time: T0, price: 100 }]),
      barrasTendencia(),
    );
    expect(geo.valida).toBe(false);
    expect(geo.motivo).toBe('tipo_no_aceptado');
  });
});

/** Serie plana con tres mínimos de cuerpo en las barras 5, 15 y 25. */
function barrasConMinimos(precioBajo: number, n = 40): Bar[] {
  return Array.from({ length: n }, (_, i) => {
    const time = T0 + i * PASO;
    if (i === 5 || i === 15 || i === 25) {
      // El toque central queda justo en la línea; los otros, a media ATR.
      const bajo = i === 15 ? 100 : precioBajo;
      return { time, open: bajo, close: bajo, high: 100.4, low: bajo - 0.1, volume: 1 };
    }
    return { time, open: 100.4, close: 100.4, high: 100.5, low: 100.3, volume: 1 };
  });
}

describe('entradas inválidas y figuras degeneradas', () => {
  test('una serie vacía o de una sola barra no tiene geometría', () => {
    const d = dibujo('horizontalLine', [{ time: T0, price: 100 }]);
    expect(calcularGeometria(d, []).motivo).toBe('sin_barras');
    expect(calcularGeometria(d, [barra(T0, 100)]).motivo).toBe('sin_barras');
    expect(atrSerie([], 14)).toEqual([]);
    expect(mapearBarra([], T0)).toBeNull();
    expect(mapearBarra(barrasTendencia(), Number.POSITIVE_INFINITY)).toBeNull();
  });

  test('acepta un periodo de ATR degenerado sin romper', () => {
    const atr = atrSerie(barrasTendencia(5), 0);
    expect(atr).toHaveLength(5);
    expect(atr.every((v) => Number.isFinite(v))).toBe(true);
  });

  test('un dibujo sin anclajes o con precio no finito se descarta', () => {
    const barras = barrasTendencia();
    expect(calcularGeometria(dibujo('trendLine', []), barras).motivo).toBe('anclas_insuficientes');
    const noFinito = calcularGeometria(
      dibujo('horizontalLine', [{ time: barras[5]!.time, price: Number.NaN }]),
      barras,
    );
    expect(noFinito.motivo).toBe('fuera_de_rango');
  });

  test('un anclaje demasiado lejos de la barra cerrada se descarta', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('horizontalLine', [{ time: barras[35]!.time, price: 100 }]),
      barras,
      { ultimaCerrada: 30 },
    );
    expect(geo.motivo).toBe('fuera_de_rango');
  });

  test('los pivotes del borde de la serie no rompen el cálculo', () => {
    const barras = barrasTendencia();
    const piv = pivotes(barras, CONFIG.pivL, CONFIG.pivR, barras.length - 1);
    expect(Array.isArray(piv)).toBe(true);
    // Una última barra fuera de la serie recorta la ventana en vez de leer de más.
    expect(() => pivotes(barras, CONFIG.pivL, CONFIG.pivR, 10_000)).not.toThrow();
  });

  test('los tiempos repetidos usan el paso mínimo', () => {
    const barras = [
      barra(T0, 100),
      barra(T0, 101),
      barra(T0, 102),
    ];
    expect(mapearBarra(barras, T0, 1)).toBe(1);
  });

  test('una línea horizontal sin toques se descarta', () => {
    const barras = barrasTendencia();
    const geo = calcularGeometria(
      dibujo('horizontalLine', [{ time: barras[5]!.time, price: 90 }]),
      barras,
    );
    expect(geo.valida).toBe(false);
    expect(geo.motivo).toBe('dibujo_sin_toques');
  });

  test('un trazo forzado se descarta aunque toque la línea', () => {
    const barras = barrasConMinimos(100.135);
    const geo = calcularGeometria(
      dibujo('horizontalLine', [{ time: barras[5]!.time, price: 100 }]),
      barras,
      { config: { tolATR: 0.7 } },
    );
    expect(geo.toques).toBe(3);
    expect(geo.valida).toBe(false);
    expect(geo.motivo).toBe('dibujo_forzado');
  });

  test('el canal descarta una raya vertical, un ancho nulo y un trazo sin toques', () => {
    const barras = barrasTendencia();
    const vertical = calcularGeometria(
      dibujo('parallelChannel', [
        { time: barras[5]!.time, price: 100.3 },
        { time: barras[6]!.time, price: 102.3 },
        { time: barras[15]!.time, price: 101.3 },
      ]),
      barras,
    );
    expect(vertical.motivo).toBe('dibujo_vertical');

    const sinAncho = calcularGeometria(
      dibujo('parallelChannel', [
        { time: barras[5]!.time, price: 100.3 },
        { time: barras[25]!.time, price: 102.3 },
        { time: barras[15]!.time, price: 101.3 },
      ]),
      barras,
    );
    expect(sinAncho.motivo).toBe('rango_invalido');

    const lejos = calcularGeometria(
      dibujo('parallelChannel', [
        { time: barras[5]!.time, price: 90 },
        { time: barras[25]!.time, price: 92 },
        { time: barras[15]!.time, price: 91.5 },
      ]),
      barras,
    );
    expect(lejos.motivo).toBe('dibujo_sin_toques');
  });

  test('un rectángulo en la misma barra se descarta', () => {
    const barras = barrasPlanas();
    const geo = calcularGeometria(
      dibujo('rectangle', [
        { time: barras[5]!.time, price: 100.2 },
        { time: barras[5]!.time, price: 100 },
      ]),
      barras,
    );
    expect(geo.motivo).toBe('anclas_mismo_tiempo');
  });

  test('riskReward exige dos anclajes y un ratio positivo', () => {
    const barras = barrasTendencia();
    const base = [
      { time: barras[5]!.time, price: 103 },
      { time: barras[25]!.time, price: 101 },
    ];
    expect(calcularGeometria(dibujo('riskReward', [base[0]!]), barras).motivo).toBe(
      'anclas_insuficientes',
    );
    expect(
      calcularGeometria({ ...dibujo('riskReward', base), options: { rewardRatio: 0 } }, barras).motivo,
    ).toBe('rango_invalido');
    const sinNumero = calcularGeometria(
      { ...dibujo('riskReward', base), options: { rewardRatio: 'mucho' } },
      barras,
    );
    expect(sinNumero.intencion).toMatchObject({ ratio: 2 });
  });

  test('arrow exige dos anclajes y un recorrido real', () => {
    const barras = barrasTendencia();
    expect(
      calcularGeometria(
        dibujo('arrow', [{ time: barras[5]!.time, price: 100 }]),
        barras,
      ).motivo,
    ).toBe('anclas_insuficientes');
    expect(
      calcularGeometria(
        dibujo('arrow', [
          { time: barras[5]!.time, price: 100 },
          { time: barras[5]!.time, price: 100 },
        ]),
        barras,
      ).motivo,
    ).toBe('rango_invalido');
  });
});

import { describe, expect, test } from 'vitest';

import type { Bar } from '../src/data/csv';
import { inferir, type OperacionInferida } from '../src/coach/inferir';
import type { DibujoEntrada } from '../src/coach/tipos';

const T0 = Date.UTC(2024, 0, 1);
const PASO = 60_000;

type OpcionesSerie = {
  n?: number;
  /** Subida por vela; 0 deja una línea horizontal. */
  pendiente?: number;
  /** Añade una vela cerca justo antes de cada pivote. */
  doble?: boolean;
};

/**
 * Serie con un mínimo de cuerpo limpio cada 10 velas (10, 20, 30…). El cierre
 * del pivote queda 0,03 por encima de su mínimo, así que una línea que pase por
 * esos mínimos explica una entrada larga en el primer toque.
 */
function serie({ n = 80, pendiente = 0, doble = false }: OpcionesSerie = {}): Bar[] {
  const base = (i: number) => 100 + pendiente * i;
  const bars: Bar[] = [];
  for (let i = 0; i < n; i++) {
    const pivote = i > 0 && i % 10 === 0;
    const rocePrevio = doble && i % 10 === 9;
    let open: number;
    let close: number;
    if (pivote) {
      // Mínimo de cuerpo limpio, por debajo de las tres velas anteriores.
      open = base(i) - 0.2;
      close = base(i) - 0.17;
    } else if (rocePrevio) {
      open = base(i) - 0.15;
      close = base(i) - 0.13;
    } else {
      open = base(i) + 0.2;
      close = base(i) + 0.3;
    }
    bars.push({
      time: T0 + i * PASO,
      open,
      close,
      high: Math.max(open, close) + 0.01,
      low: Math.min(open, close) - 0.02,
      volume: 1,
    });
  }
  return bars;
}

function tendencia(bars: Bar[], id = 'd1'): DibujoEntrada {
  return {
    id,
    type: 'trendLine',
    anchors: [
      { time: bars[10]!.time, price: bars[10]!.open },
      { time: bars[70]!.time, price: bars[70]!.open },
    ],
  };
}

function horizontal(bars: Bar[], id = 'h1'): DibujoEntrada {
  return {
    id,
    type: 'horizontalLine',
    anchors: [{ time: bars[10]!.time, price: bars[10]!.open }],
  };
}

function canal(bars: Bar[], id = 'c1'): DibujoEntrada {
  return {
    id,
    type: 'parallelChannel',
    anchors: [
      { time: bars[10]!.time, price: bars[10]!.open },
      { time: bars[70]!.time, price: bars[70]!.open },
      { time: bars[40]!.time, price: bars[40]!.open + 1 },
    ],
  };
}

function operaciones(
  bars: Bar[],
  velas: number[],
  direccion: 'larga' | 'corta' = 'larga',
): OperacionInferida[] {
  return velas.map((v) => ({ entrada: bars[v]!.time, direccion, pnl: 10 }));
}

/** Un pivote cada 10 velas: 10, 20, 30, 40, 50, 60 y 70. */
const TOQUES = [10, 20, 30, 40, 50];

describe('inferencia: puerta de muestra', () => {
  test('sin operaciones no infiere nada', () => {
    const bars = serie({ pendiente: 0.1 });
    const r = inferir([], [tendencia(bars)], bars);
    expect(r.estado).toBe('sin_muestra');
    expect(r.confianza).toBeNull();
    expect(r.regla).toBeNull();
    expect(r.motivos).toEqual(['pocas_operaciones']);
  });

  test('con la primera operación ya intenta inferir', () => {
    const bars = serie({ pendiente: 0.1 });
    const r = inferir(operaciones(bars, [10]), [tendencia(bars)], bars);
    expect(r.estado).not.toBe('sin_muestra');
    expect(r.operaciones).toBe(1);
  });
});

describe('inferencia: la línea activa', () => {
  test('recupera el dibujo que explica las entradas al primer toque', () => {
    const bars = serie({ pendiente: 0.1 });
    const r = inferir(operaciones(bars, TOQUES), [tendencia(bars)], bars);

    expect(r.estado).toBe('inferida');
    expect(r.confianza).toBe('orientativa');
    expect(r.operaciones).toBe(5);
    expect(r.explicadas).toBe(5);
    expect(r.cobertura).toBe(1);
    expect(r.senales).toBe(7);
    expect(r.exceso).toBe(2);
    expect(r.score).toBeCloseTo(0.98, 10);
    expect(r.regla?.dibujoId).toBe('d1');
    expect(r.regla?.familia).toBe('F1');
    expect(r.regla?.firma.tipo).toBe('TEND');
    expect(r.regla?.firma.dir).toBe('alcista');
    expect(r.regla?.firma.toques).toBe(7);
    expect(r.regla?.fraseDatos).toMatchObject({ explicadas: 5, total: 5, resto: 0 });
  });

  test('también infiere sobre una línea horizontal', () => {
    const bars = serie();
    const r = inferir(operaciones(bars, TOQUES), [horizontal(bars)], bars);
    expect(r.estado).toBe('inferida');
    expect(r.regla?.familia).toBe('F3');
    expect(r.regla?.firma.tipo).toBe('HORI');
    expect(r.regla?.firma.dir).toBe('lateral');
  });

  test('una entrada en el lado contrario no la explica', () => {
    const bars = serie();
    const r = inferir(operaciones(bars, TOQUES, 'corta'), [horizontal(bars)], bars);
    expect(r.estado).toBe('no_concluyente');
    expect(r.explicadas).toBe(0);
    expect(r.motivos).toContain('cobertura_baja');
  });

  test('las entradas lejos de la línea no se explican', () => {
    const bars = serie();
    const r = inferir(operaciones(bars, [15, 25, 35, 45, 55]), [horizontal(bars)], bars);
    expect(r.estado).toBe('no_concluyente');
    expect(r.cobertura).toBe(0);
    expect(r.motivos).toContain('score_no_positivo');
  });

  test('dos roces seguidos cuentan como una sola señal', () => {
    const bars = serie({ doble: true });
    const r = inferir(operaciones(bars, [19, 29, 39, 49, 59]), [horizontal(bars)], bars);
    // Siete ciclos cerrados: un primer toque por ciclo, no catorce roces.
    expect(r.senales).toBe(7);
    expect(r.explicadas).toBe(5);
    expect(r.estado).toBe('inferida');
  });

  test('una operación fuera de la serie no se puede explicar', () => {
    const bars = serie();
    const ops: OperacionInferida[] = [
      ...operaciones(bars, TOQUES),
      { entrada: T0 - 5 * PASO, direccion: 'larga' },
    ];
    const r = inferir(ops, [horizontal(bars)], bars);
    expect(r.motivos).toContain('operaciones_fuera_de_rango');
    expect(r.operaciones).toBe(6);
    expect(r.explicadas).toBe(5);
  });
});

describe('inferencia: honestidad y motivos', () => {
  test('dice cuántas operaciones explica y cuántas quedan huérfanas', () => {
    const bars = serie();
    const r = inferir(operaciones(bars, [...TOQUES, 64]), [horizontal(bars)], bars);
    expect(r.explicadas).toBe(5);
    expect(r.operaciones).toBe(6);
    expect(r.cobertura).toBeCloseTo(5 / 6, 10);
    expect(r.regla?.fraseDatos?.resto).toBe(1);
  });

  test('sin dibujos válidos no inventa una regla', () => {
    const bars = serie();
    const r = inferir(operaciones(bars, TOQUES), [], bars);
    expect(r.estado).toBe('no_concluyente');
    expect(r.regla).toBeNull();
    expect(r.motivos).toEqual(['sin_dibujos_validos']);
  });

  test('sin velas no hay nada que inferir', () => {
    const op: OperacionInferida[] = [10, 20, 30, 40, 50].map((i) => ({
      entrada: T0 + i * PASO,
      direccion: 'larga',
    }));
    const r = inferir(op, [{ id: 'h', type: 'horizontalLine', anchors: [{ time: T0, price: 100 }] }], []);
    expect(r.estado).toBe('no_concluyente');
    expect(r.motivos).toEqual(['sin_dibujos_validos']);
  });

  test('un rectángulo se infiere por su borde bajo en largos', () => {
    const bars = serie();
    const caja: DibujoEntrada = {
      id: 'r1',
      type: 'rectangle',
      anchors: [
        { time: bars[10]!.time, price: bars[10]!.open },
        { time: bars[30]!.time, price: bars[30]!.open + 1 },
      ],
    };
    const r = inferir(operaciones(bars, TOQUES), [caja], bars);
    expect(r.estado).toBe('inferida');
    expect(r.explicadas).toBe(5);
    expect(r.regla?.familia).toBe('F5');
    expect(r.regla?.direccion).toBe('larga');
    expect(r.regla?.firma.tipo).toBe('RANG');
  });

  test('un dibujo descartado no se usa', () => {
    const bars = serie();
    const sinToques: DibujoEntrada = {
      id: 'x',
      type: 'trendLine',
      anchors: [
        { time: bars[10]!.time, price: 110 },
        { time: bars[70]!.time, price: 112 },
      ],
    };
    const r = inferir(operaciones(bars, TOQUES), [sinToques], bars);
    expect(r.estado).toBe('no_concluyente');
    expect(r.motivos).toEqual(['sin_dibujos_validos']);
  });
});

describe('inferencia: desempates', () => {
  test('a igual score gana la familia con menos parámetros', () => {
    const bars = serie({ pendiente: 0.1 });
    const r = inferir(operaciones(bars, TOQUES), [tendencia(bars), canal(bars)], bars);
    expect(r.estado).toBe('inferida');
    expect(r.regla?.familia).toBe('F2');
    expect(r.regla?.dibujoId).toBe('c1');
  });

  test('a igual familia y desvío gana el id lexicográfico', () => {
    const bars = serie({ pendiente: 0.1 });
    const r = inferir(
      operaciones(bars, TOQUES),
      [tendencia(bars, 'zeta'), tendencia(bars, 'alfa')],
      bars,
    );
    expect(r.regla?.dibujoId).toBe('alfa');
  });
});

describe('inferencia: confianza', () => {
  test('sube con la muestra sin cambiar el permiso', () => {
    const bars = serie();
    const dibujo = [horizontal(bars)];
    const muestra = (veces: number) => operaciones(bars, Array(veces).fill(TOQUES).flat());
    expect(inferir(muestra(1), dibujo, bars).confianza).toBe('orientativa');
    expect(inferir(muestra(2), dibujo, bars).confianza).toBe('provisional');
    expect(inferir(muestra(6), dibujo, bars).confianza).toBe('razonable');
    expect(inferir(muestra(20), dibujo, bars).confianza).toBe('consolidada');
  });
});

describe('inferencia: prueba de aceptación del plan (§17)', () => {
  test('recupera la regla conocida en al menos 8 de 10 diarios sintéticos', () => {
    const pendientes = [0, 0.05, 0.1, 0.15, -0.05, 0, -0.1, 0.08, 0.12, 0.03];
    const subconjuntos = [
      [10, 20, 30, 40, 50],
      [10, 30, 40, 50, 60],
      [10, 20, 40, 50, 70],
      [20, 30, 40, 60, 70],
      [10, 20, 30, 60, 70],
      [10, 40, 50, 60, 70],
      [20, 30, 50, 60, 70],
      [10, 20, 30, 40, 70],
      [10, 30, 50, 60, 70],
      [20, 40, 50, 60, 70],
    ];

    let aciertos = 0;
    for (let k = 0; k < 10; k++) {
      const bars = serie({ pendiente: pendientes[k]! });
      const dibujo = pendientes[k] === 0 ? horizontal(bars, `caso-${k}`) : tendencia(bars, `caso-${k}`);
      const r = inferir(operaciones(bars, subconjuntos[k]!), [dibujo], bars);
      if (r.estado === 'inferida' && r.regla?.dibujoId === dibujo.id) aciertos += 1;
    }

    expect(aciertos).toBeGreaterThanOrEqual(8);
  });
});

import { describe, expect, test } from 'vitest';

import {
  crearHallazgos,
  crearHallazgosConOtros,
  seleccionarHallazgos,
  type ContextoHallazgos,
  type Hallazgo,
} from '../src/coach/hallazgos';
import type { Inferencia } from '../src/coach/inferir';
import type { Geometria } from '../src/coach/tipos';
import type { FichaUnidad } from '../src/coach/unidades';
import type { MetricasSimulacion, Veredicto } from '../src/coach/validar';

function met(
  expectancy = 0,
  profitFactor: number | null = null,
  operaciones = 10,
): MetricasSimulacion {
  return { operaciones, expectancy, profitFactor, aciertos: 5 };
}

const FICHA: FichaUnidad = { assetClass: 'forex', tickSize: 0.0001, symbol: 'EURUSD' };

const GEO: Geometria = {
  id: 'd',
  tipo: 'trendLine',
  anclas: [
    { bar: 0, precio: 1.1, time: 0 },
    { bar: 10, precio: 1.11, time: 10 },
  ],
  pendienteATR: 0.1,
  toques: 3,
  barrasToque: [0, 5, 10],
  desvio: 0.1,
  span: 10,
  atr: 0.001,
  anchoATR: 0,
  bordeAlto: null,
  bordeBajo: null,
  intencion: null,
  valida: true,
  motivo: null,
};

const INFERENCIA: Inferencia = {
  estado: 'inferida',
  confianza: null,
  operaciones: 10,
  explicadas: 10,
  senales: 20,
  cobertura: 1,
  exceso: 0.2,
  score: 1,
  regla: null,
  motivos: [],
};

const VEREDICTO: Veredicto = {
  version: 1,
  estado: 'valida',
  confianza: 0.8,
  hallazgos: 3,
  puertas: { p1: 'pasa', p2: 'pasa', p3: 'pasa' },
  controles: {
    aleatorio: 'pasa',
    retraso: 'pasa',
    percentil95: null,
    expectancyAzar: null,
    expectancyRetraso: null,
  },
  metricas: { is: met(0), oos: met(0), total: met(0, null) },
  semillas: { motor: 1, datos: 'd', dibujo: 'b', aleatorio: 1, bootstrap: 2 },
  motivos: [],
};

function contexto(extra: Partial<ContextoHallazgos> = {}): ContextoHallazgos {
  return {
    inferencia: INFERENCIA,
    veredicto: VEREDICTO,
    geometria: GEO,
    operaciones: [],
    brutas: met(0),
    alternativas: {},
    ficha: FICHA,
    ...extra,
  };
}

function ids(contexto: ContextoHallazgos): string[] {
  return crearHallazgos(contexto).map((hallazgo) => hallazgo.id);
}

function veredictoCon(
  cambios: Partial<Veredicto['metricas']> & {
    retraso?: Veredicto['controles']['retraso'];
    hallazgos?: number;
  } = {},
): Veredicto {
  return {
    ...VEREDICTO,
    hallazgos: cambios.hallazgos ?? VEREDICTO.hallazgos,
    controles: {
      ...VEREDICTO.controles,
      retraso: cambios.retraso ?? VEREDICTO.controles.retraso,
      expectancyRetraso: 0,
    },
    metricas: {
      is: cambios.is ?? VEREDICTO.metricas.is,
      oos: cambios.oos ?? VEREDICTO.metricas.oos,
      total: cambios.total ?? VEREDICTO.metricas.total,
    },
  };
}

describe('crearHallazgos', () => {
  test('un contexto limpio no inventa hallazgos', () => {
    expect(ids(contexto())).toEqual([]);
  });

  test('H-01 detecta un trazo forzado', () => {
    expect(ids(contexto({ geometria: { ...GEO, desvio: 0.4 } }))).toContain('H-01');
  });

  test('H-02 detecta un stop demasiado cerca en ganadoras', () => {
    expect(
      ids(
        contexto({
          operaciones: [
            { entrada: 1, direccion: 'larga', pnl: 10, entradaPrecio: 1.1, stop: 1.0998 },
          ],
        }),
      ),
    ).toContain('H-02');
  });

  test('H-03 detecta que se captura poco del recorrido', () => {
    expect(
      ids(
        contexto({
          operaciones: [
            { entrada: 1, direccion: 'larga', pnl: 10, mfe: 100, riesgo: 20 },
            { entrada: 2, direccion: 'larga', pnl: 10, mfe: 100, riesgo: 20 },
          ],
        }),
      ),
    ).toContain('H-03');
  });

  test('H-04 detecta una regla que solo funciona en el tramo elegido', () => {
    expect(ids(contexto({ veredicto: veredictoCon({ is: met(0.5), oos: met(-0.1) }) }))).toContain(
      'H-04',
    );
  });

  test('H-05 separa la ventaja bruta de la neta', () => {
    expect(
      ids(
        contexto({
          veredicto: veredictoCon({ total: met(-0.1) }),
          brutas: met(0.3),
        }),
      ),
    ).toContain('H-05');
  });

  test('H-06 avisa de una recta con solo dos toques', () => {
    const inferencia: Inferencia = {
      ...INFERENCIA,
      cobertura: 0.5,
      regla: {
        dibujoId: 'd',
        firma: {
          tipo: 'TEND',
          dir: 'alcista',
          toques: 2,
          pendienteATR: 0.1,
          ancla: 'a',
          desvio: 0.1,
          span: 10,
          texto: 'TEND',
        },
        familia: 'F1',
        direccion: 'larga',
        parametros: [],
        explicadas: 5,
        fraseDatos: {
          explicadas: 5,
          total: 5,
          dibujoId: 'd1',
          tipo: 'TEND',
          firma: '',
          resto: 0,
        },
      },
    };
    expect(ids(contexto({ inferencia }))).toContain('H-06');
  });

  test('H-07 prefiere el primer toque cuando supera a la ruptura', () => {
    expect(
      ids(
        contexto({
          alternativas: { toque: met(0.8), ruptura: met(0.1) },
        }),
      ),
    ).toContain('H-07');
  });

  test('H-08 cuenta las operaciones que el dibujo no explica', () => {
    const inferencia: Inferencia = { ...INFERENCIA, explicadas: 5 };
    expect(ids(contexto({ inferencia }))).toContain('H-08');
  });

  test('H-09 comparar R 1.0 con R 2.0', () => {
    expect(
      ids(
        contexto({
          alternativas: { r1: met(0.6), r2: met(0.2) },
        }),
      ),
    ).toContain('H-09');
  });

  test('H-10 detecta dependencia del instante de entrada', () => {
    expect(ids(contexto({ veredicto: veredictoCon({ retraso: 'falla' }) }))).toContain('H-10');
  });

  test('H-11 es el único hallazgo cuando la regla ya funciona', () => {
    expect(
      ids(
        contexto({
          veredicto: veredictoCon({
            total: met(0.5, 1.8),
            is: met(0.6),
            oos: met(0.4),
          }),
        }),
      ),
    ).toEqual(['H-11']);
  });

  test('H-11 aparece cuando no hay pérdidas y el profit factor es nulo', () => {
    expect(
      ids(
        contexto({
          veredicto: veredictoCon({
            total: met(0.5, null),
            is: met(0.6),
            oos: met(0.4),
          }),
        }),
      ),
    ).toEqual(['H-11']);
  });

  test('H-11 no aparece si la expectancy total no es positiva', () => {
    expect(
      ids(
        contexto({
          veredicto: veredictoCon({ total: met(0, null), is: met(0), oos: met(0) }),
        }),
      ),
    ).not.toContain('H-11');
  });

  test('H-12 avisa de una muestra corta', () => {
    const inferencia: Inferencia = { ...INFERENCIA, operaciones: 6, explicadas: 6 };
    expect(ids(contexto({ inferencia }))).toContain('H-12');
  });

  test('respeta el máximo de hallazgos del veredicto', () => {
    const inferencia: Inferencia = {
      ...INFERENCIA,
      operaciones: 6,
      explicadas: 3,
      cobertura: 0.5,
      regla: {
        dibujoId: 'd',
        firma: {
          tipo: 'TEND',
          dir: 'alcista',
          toques: 2,
          pendienteATR: 0.1,
          ancla: 'a',
          desvio: 0.1,
          span: 10,
          texto: 'TEND',
        },
        familia: 'F1',
        direccion: 'larga',
        parametros: [],
        explicadas: 3,
        fraseDatos: {
          explicadas: 5,
          total: 5,
          dibujoId: 'd1',
          tipo: 'TEND',
          firma: '',
          resto: 0,
        },
      },
    };
    const hallazgos = crearHallazgos(
      contexto({
        inferencia,
        geometria: { ...GEO, desvio: 0.4 },
        veredicto: veredictoCon({ hallazgos: 2 }),
      }),
    );
    expect(hallazgos).toHaveLength(2);
  });
});

describe('crearHallazgosConOtros', () => {
  test('separa los mostrados del resto sin perder ninguno', () => {
    const inferencia: Inferencia = { ...INFERENCIA, operaciones: 6, explicadas: 3 };
    const { hallazgos, otros } = crearHallazgosConOtros(
      contexto({
        inferencia,
        geometria: { ...GEO, desvio: 0.4 },
        veredicto: veredictoCon({ hallazgos: 1 }),
      }),
    );
    expect(hallazgos).toHaveLength(1);
    expect(otros.length).toBeGreaterThan(0);
    expect([...hallazgos, ...otros]).toHaveLength(3);
  });

  test('H-11 no deja nada en otros', () => {
    const { hallazgos, otros } = crearHallazgosConOtros(
      contexto({
        inferencia: { ...INFERENCIA, operaciones: 6, explicadas: 3 },
        geometria: { ...GEO, desvio: 0.4 },
        veredicto: veredictoCon({
          total: met(0.5, 1.8),
          is: met(0.6),
          oos: met(0.4),
        }),
      }),
    );
    expect(hallazgos.map((hallazgo) => hallazgo.id)).toEqual(['H-11']);
    expect(otros).toEqual([]);
  });
});

describe('seleccionarHallazgos', () => {
  test('ordena por impacto absoluto y desempata por id', () => {
    const lista: Hallazgo[] = [
      { id: 'H-02', impacto: -2, muestra: 2, params: {} },
      { id: 'H-01', impacto: -4, muestra: 4, params: {} },
      { id: 'H-03', impacto: 4, muestra: 4, params: {} },
    ];
    expect(seleccionarHallazgos(lista, 3).map((h) => h.id)).toEqual(['H-01', 'H-03', 'H-02']);
  });

  test('con máximo cero no devuelve nada', () => {
    expect(seleccionarHallazgos([{ id: 'H-01', impacto: 1, muestra: 1, params: {} }], 0)).toEqual(
      [],
    );
  });
});

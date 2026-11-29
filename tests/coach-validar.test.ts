import { describe, expect, test } from 'vitest';
import type { Bar } from '../src/data/csv';
import { atrSerie } from '../src/coach/geometria';
import { canonico, mulberry32 } from '../src/coach/azar';
import {
  metricas,
  p2Pasa,
  resolverEstado,
  simularDisparadores,
  simularRegla,
  validarRegla,
  type ReglaSimulada,
} from '../src/coach/validar';

const T0 = 1_700_000_000;
const PASO = 60;
const CIERRES = [100.15, 100.2, 100.4, 100.6, 100.8, 101.0, 100.9, 100.7, 100.4, 100.0];

/** Ciclo de 10 velas que sube desde 100 y vuelve a tocar 100: soporte limpio cada 10 barras. */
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

function caminata(n: number, rng: () => number): Bar[] {
  const bars: Bar[] = [];
  let previo = 100;
  for (let i = 0; i < n; i++) {
    const open = previo;
    const close = open + (rng() - 0.5) * 2;
    bars.push({
      time: T0 + i * PASO,
      open,
      high: Math.max(open, close) + 0.05,
      low: Math.min(open, close) - 0.05,
      close,
      volume: 1,
    });
    previo = close;
  }
  return bars;
}

function soporte(bars: Bar[]): ReglaSimulada['dibujo'] {
  return {
    id: 'h',
    type: 'horizontalLine',
    anchors: [{ time: bars[9]!.time, price: 100.0 }],
  };
}

function regla(bars: Bar[], overrides: Partial<ReglaSimulada> = {}): ReglaSimulada {
  return {
    dibujo: soporte(bars),
    familia: 'F3',
    parametros: { familia: 'F3', entrada: 'toque', stop: '1.0 ATR', salida: 'R 2.0' },
    direccion: 'larga',
    ...overrides,
  };
}

function diario(n: number, pnl = 2): { pnl: number }[] {
  return Array.from({ length: n }, () => ({ pnl }));
}

describe('validar: tabla de estados (§9.3)', () => {
  test('sin P1 no hay veredicto', () => {
    expect(
      resolverEstado(
        { p1: 'falla', p2: 'no_aplicable', p3: 'pasa' },
        { aleatorio: 'no_aplicable', retraso: 'no_aplicable' },
      ),
    ).toBe('no_concluyente');
  });

  test('fallar P2 descarta aunque P3 pase', () => {
    expect(
      resolverEstado(
        { p1: 'pasa', p2: 'falla', p3: 'pasa' },
        { aleatorio: 'pasa', retraso: 'pasa' },
      ),
    ).toBe('descartada');
  });

  test('fallar P3 descarta', () => {
    expect(
      resolverEstado(
        { p1: 'pasa', p2: 'pasa', p3: 'falla' },
        { aleatorio: 'pasa', retraso: 'pasa' },
      ),
    ).toBe('descartada');
  });

  test('sin P2 aplicable el veredicto es orientativo', () => {
    expect(
      resolverEstado(
        { p1: 'pasa', p2: 'no_aplicable', p3: 'pasa' },
        { aleatorio: 'pasa', retraso: 'pasa' },
      ),
    ).toBe('orientativo');
  });

  test('fallar el control aleatorio deja la regla frágil', () => {
    expect(
      resolverEstado(
        { p1: 'pasa', p2: 'pasa', p3: 'pasa' },
        { aleatorio: 'falla', retraso: 'pasa' },
      ),
    ).toBe('fragil');
  });

  test('fallar el control de retraso deja la regla frágil', () => {
    expect(
      resolverEstado(
        { p1: 'pasa', p2: 'pasa', p3: 'pasa' },
        { aleatorio: 'pasa', retraso: 'falla' },
      ),
    ).toBe('fragil');
  });

  test('pasar las tres puertas y los dos controles es válida', () => {
    expect(
      resolverEstado(
        { p1: 'pasa', p2: 'pasa', p3: 'pasa' },
        { aleatorio: 'pasa', retraso: 'pasa' },
      ),
    ).toBe('valida');
  });

  test('sin costes conocidos no se puede afirmar: orientativo', () => {
    expect(
      resolverEstado(
        { p1: 'pasa', p2: 'pasa', p3: 'no_aplicable' },
        { aleatorio: 'pasa', retraso: 'pasa' },
      ),
    ).toBe('orientativo');
  });
});

describe('validar: simulación', () => {
  test('compra cada toque del soporte y sale en el objetivo de 2R', () => {
    const bars = ciclo();
    const trades = simularRegla(bars, regla(bars));
    expect(trades.length).toBeGreaterThan(50);
    for (const t of trades) {
      expect(t.entrada).toBeCloseTo(100.0, 6);
      expect(t.motivo).toBe('objetivo');
      expect(t.r).toBeCloseTo(2, 6);
    }
  });

  test('la simulación es determinista', () => {
    const bars = ciclo();
    expect(simularRegla(bars, regla(bars))).toEqual(simularRegla(bars, regla(bars)));
  });

  test('los costes bajan el R de cada operación', () => {
    const bars = ciclo();
    const sin = simularRegla(bars, regla(bars));
    const con = simularRegla(bars, regla(bars), { costes: 0.1 });
    expect(con.length).toBe(sin.length);
    for (let k = 0; k < sin.length; k++) {
      expect(con[k]!.r).toBeLessThan(sin[k]!.r);
      expect(con[k]!.r).toBeGreaterThan(1);
    }
  });

  test('el tramo OOS empieza en el 70 % de la serie', () => {
    const bars = ciclo();
    const corte = Math.floor((bars.length - 1) * 0.7);
    for (const t of simularRegla(bars, regla(bars))) {
      expect(t.oos).toBe(t.entradaBar >= corte);
    }
  });

  test('retrasar una vela mueve la entrada', () => {
    const bars = ciclo();
    const normal = simularRegla(bars, regla(bars));
    const tarde = simularRegla(bars, regla(bars), { desplazamiento: 1 });
    expect(tarde[0]!.entradaBar).toBe(normal[0]!.entradaBar + 1);
  });

  test('sin señal no hay operaciones', () => {
    const bars = ciclo();
    const lejos: ReglaSimulada['dibujo'] = {
      id: 'lejos',
      type: 'horizontalLine',
      anchors: [{ time: bars[9]!.time, price: 500 }],
    };
    expect(simularRegla(bars, regla(bars, { dibujo: lejos }))).toEqual([]);
    expect(metricas([])).toEqual({ operaciones: 0, expectancy: 0, profitFactor: null, aciertos: 0 });
  });
});

describe('validar: veredicto', () => {
  test('con menos de 5 operaciones no se concluye', () => {
    const bars = ciclo();
    const v = validarRegla({ operaciones: diario(4), regla: regla(bars), bars, costes: 0 });
    expect(v.estado).toBe('no_concluyente');
    expect(v.puertas.p1).toBe('falla');
    expect(v.hallazgos).toBe(0);
    expect(v.motivos).toContain('pocas_operaciones');
  });

  test('con 6 operaciones el veredicto es orientativo y muestra un hallazgo', () => {
    const bars = ciclo();
    const v = validarRegla({ operaciones: diario(6), regla: regla(bars), bars, costes: 0 });
    expect(v.estado).toBe('orientativo');
    expect(v.puertas.p2).toBe('no_aplicable');
    expect(v.hallazgos).toBe(1);
    expect(v.confianza).toBe(1);
  });

  test('con 40 operaciones y ventaja fuera de muestra la regla se valida', () => {
    const bars = ciclo();
    const conObjetivo = regla(bars, {
      parametros: { familia: 'F3', entrada: 'toque', stop: '1.0 ATR', salida: 'nivel_siguiente' },
    });
    const v = validarRegla({ operaciones: diario(40), regla: conObjetivo, bars, costes: 0 });
    expect(v.hallazgos).toBe(3);
    expect(v.puertas.p2).toBe('pasa');
    expect(v.puertas.p3).toBe('pasa');
    expect(v.metricas.oos.operaciones).toBeGreaterThanOrEqual(5);
    expect(v.metricas.oos.expectancy).toBeGreaterThan(0);
    expect(v.estado).toBe('valida');
  });

  test('sin costes conocidos P3 no aplica y el veredicto es orientativo', () => {
    const bars = ciclo();
    const v = validarRegla({ operaciones: diario(40), regla: regla(bars), bars, costes: null });
    expect(v.puertas.p3).toBe('no_aplicable');
    expect(v.estado).toBe('orientativo');
    expect(v.motivos).toContain('costes_desconocidos');
  });

  test('los costes que se comen la ventaja descartan la regla', () => {
    const bars = ciclo();
    const v = validarRegla({ operaciones: diario(40), regla: regla(bars), bars, costes: 2 });
    expect(v.estado).toBe('descartada');
    expect(v.puertas.p3).toBe('falla');
    expect(v.metricas.total.expectancy).toBeLessThan(0);
    expect(v.motivos).toContain('p3_falla');
  });

  test('la confianza mide la regla, no el resultado del diario', () => {
    const bars = ciclo();
    const conObjetivo = regla(bars, {
      parametros: { familia: 'F3', entrada: 'toque', stop: '1.0 ATR', salida: 'nivel_siguiente' },
    });
    const v = validarRegla({ operaciones: diario(40, -1), regla: conObjetivo, bars, costes: 0 });
    expect(v.confianza).toBe(1);
    expect(v.estado).toBe('valida');
  });

  test('el mismo análisis da el mismo informe byte a byte', () => {
    const bars = ciclo();
    const opciones = { operaciones: diario(40), regla: regla(bars), bars, costes: 0.02 };
    const a = validarRegla(opciones);
    const b = validarRegla(opciones);
    expect(canonico(a)).toBe(canonico(b));
  });

  test('cambiar la semilla del motor cambia la trazabilidad, no el veredicto', () => {
    const bars = ciclo();
    const base = { operaciones: diario(40), regla: regla(bars), bars, costes: 0 };
    const a = validarRegla(base);
    const b = validarRegla({ ...base, motor: 2 });
    expect(b.semillas.datos).toBe(a.semillas.datos);
    expect(b.semillas.aleatorio).not.toBe(a.semillas.aleatorio);
    expect(b.estado).toBe(a.estado);
  });

  test('sin serie no se descarta: falta información', () => {
    const sinSerie = regla(ciclo(), {
      dibujo: { id: 'h', type: 'horizontalLine', anchors: [{ time: T0, price: 100 }] },
    });
    const v = validarRegla({ operaciones: diario(40), regla: sinSerie, bars: [], costes: 0 });
    expect(v.estado).toBe('no_concluyente');
    expect(v.motivos).toContain('serie_corta');
    expect(v.puertas.p3).toBe('no_aplicable');
  });

  test('un análisis completo de 1.200 velas cabe en el presupuesto de 3 s', () => {
    const bars = ciclo();
    const inicio = performance.now();
    validarRegla({ operaciones: diario(40), regla: regla(bars), bars, costes: 0 });
    expect(performance.now() - inicio).toBeLessThan(3000);
  });

  test('una serie corta no puede validar fuera de muestra', () => {
    const bars = ciclo(400);
    const v = validarRegla({ operaciones: diario(40), regla: regla(bars), bars, costes: 0 });
    expect(v.puertas.p2).toBe('no_aplicable');
    expect(v.estado).toBe('orientativo');
  });
});

function reflejo(bars: Bar[]): Bar[] {
  return bars.map((b) => ({
    time: b.time,
    open: 200 - b.open,
    high: 200 - b.low,
    low: 200 - b.high,
    close: 200 - b.close,
    volume: 1,
  }));
}

function canal(bars: Bar[]): ReglaSimulada['dibujo'] {
  return {
    id: 'canal',
    type: 'parallelChannel',
    anchors: [
      { time: bars[9]!.time, price: 100 },
      { time: bars[109]!.time, price: 100 },
      { time: bars[119]!.time, price: 101 },
    ],
  };
}

function trade(r: number) {
  return {
    entradaBar: 1,
    salidaBar: 2,
    entrada: 100,
    salida: 100 + r,
    stop: 99,
    riesgo: 1,
    r,
    motivo: 'fin' as const,
    oos: false,
  };
}

describe('validar: ramas de parámetros', () => {
  test('la corta es simétrica sobre el espejo', () => {
    const bars = reflejo(ciclo());
    const trades = simularRegla(bars, regla(bars, { direccion: 'corta' }));
    expect(trades.length).toBeGreaterThan(50);
    for (const t of trades) expect(t.r).toBeCloseTo(2, 6);
  });

  test('un canal opera desde su banda y sale en la opuesta', () => {
    const bars = ciclo();
    const dibujo = canal(bars);
    const r = regla(bars, {
      dibujo,
      familia: 'F2',
      parametros: { familia: 'F2', entrada: 'banda_baja', stop: '0.3 × anchura', salida: 'banda_opuesta' },
    });
    const trades = simularRegla(bars, r);
    expect(trades.length).toBeGreaterThan(50);
    expect(trades[0]!.motivo).toBe('objetivo');
    expect(trades[0]!.r).toBeGreaterThan(1);
  });

  test('el stop fuera de banda queda por debajo de la entrada en una larga', () => {
    const bars = ciclo();
    const dibujo = canal(bars);
    const r = regla(bars, {
      dibujo,
      familia: 'F2',
      parametros: { familia: 'F2', entrada: 'banda_baja', stop: 'fuera_de_banda', salida: 'R 2.0' },
    });
    const trades = simularRegla(bars, r);
    expect(trades.length).toBeGreaterThan(0);
    for (const t of trades) expect(t.stop).toBeLessThan(t.entrada);
  });

  test('el stop del último pivote también opera', () => {
    const bars = ciclo();
    const r = regla(bars, {
      parametros: { familia: 'F3', entrada: 'toque', stop: 'ultimo_pivote', salida: 'R 2.0' },
    });
    const trades = simularRegla(bars, r);
    expect(trades.length).toBeGreaterThan(0);
    for (const t of trades) expect(t.stop).toBeLessThan(t.entrada);
  });

  test('la salida por perder la raya se registra', () => {
    const bars: Bar[] = [];
    let previo = 100;
    for (let i = 0; i < 60; i++) {
      // Tres ciclos con pivote en 100 y después una caída limpia por debajo.
      const close = i < 30 ? CIERRES[i % CIERRES.length]! : Math.max(97, 100 - (i - 29) * 0.15);
      bars.push({
        time: T0 + i * PASO,
        open: previo,
        high: Math.max(previo, close) + 0.01,
        low: Math.min(previo, close) - 0.01,
        close,
        volume: 1,
      });
      previo = close;
    }
    const r = regla(bars, {
      dibujo: { id: 'h', type: 'horizontalLine', anchors: [{ time: bars[0]!.time, price: 100 }] },
      parametros: { familia: 'F3', entrada: 'toque', stop: '10 ATR', salida: 'perder_raya' },
    });
    const trades = simularDisparadores(bars, r, [29]);
    expect(trades).toHaveLength(1);
    expect(trades[0]!.motivo).toBe('perder_raya');
  });

  test('la ruptura y el retest generan entradas', () => {
    const bars = ciclo();
    for (const entrada of ['cierre_tras_ruptura', 'retest']) {
      const r = regla(bars, {
        parametros: { familia: 'F3', entrada, stop: '1.0 ATR', salida: 'R 2.0' },
      });
      expect(simularRegla(bars, r).length).toBeGreaterThan(0);
    }
  });

  test('un rectángulo opera desde su borde y respeta la anchura', () => {
    const bars = ciclo();
    const dibujo: ReglaSimulada['dibujo'] = {
      id: 'r',
      type: 'rectangle',
      anchors: [
        { time: bars[9]!.time, price: 100 },
        { time: bars[109]!.time, price: 101 },
      ],
    };
    const r = regla(bars, {
      dibujo,
      familia: 'F5',
      parametros: {
        familia: 'F5',
        entrada: 'banda_baja',
        stop: '0.5 × anchura',
        salida: 'banda_opuesta',
      },
    });
    const trades = simularRegla(bars, r);
    expect(trades.length).toBeGreaterThan(0);
    for (const t of trades) {
      expect(t.stop).toBeLessThan(t.entrada);
      expect(t.entrada - t.stop).toBeCloseTo(0.5, 6);
    }
  });

  test('metricas distingue sin pérdidas, todo pérdidas y mixto', () => {
    expect(metricas([trade(2)])).toEqual({
      operaciones: 1,
      expectancy: 2,
      profitFactor: null,
      aciertos: 1,
    });
    expect(metricas([trade(-1)])!.profitFactor).toBe(0);
    expect(metricas([trade(2), trade(-1)]).profitFactor).toBe(2);
  });

  test('con cero remuestreos el control aleatorio no aplica', () => {
    const bars = ciclo();
    const v = validarRegla({
      operaciones: diario(40),
      regla: regla(bars),
      bars,
      costes: 0,
      remuestreosAzar: 0,
    });
    expect(v.controles.aleatorio).toBe('no_aplicable');
    expect(v.controles.percentil95).toBeNull();
  });

  test('un pnl no finito no rompe la puerta de muestra', () => {
    const bars = ciclo();
    const ops = diario(6).map(() => ({ pnl: Number.NaN }));
    const v = validarRegla({
      operaciones: ops,
      regla: regla(bars),
      bars,
      costes: 0,
      remuestreosBootstrap: 50,
    });
    expect(v.puertas.p1).toBe('pasa');
    expect(Number.isFinite(v.confianza)).toBe(true);
  });
});

describe('validar: reglas al azar', () => {
  test('entradas al azar no pasan P2 en al menos 95 de 100 casos', () => {
    let pasan = 0;
    const reglaFija = regla(ciclo(50));
    for (let k = 0; k < 100; k++) {
      const bars = caminata(2000, mulberry32(1000 + k));
      const atr = atrSerie(bars, 14);
      const medio = atr.reduce((a, b) => a + b, 0) / atr.length;
      const entradas: number[] = [];
      for (let i = 30; i < bars.length - 30; i += 25) entradas.push(i);
      const trades = simularDisparadores(bars, reglaFija, entradas, 0.6 * medio);
      const oos = metricas(trades.filter((t) => t.oos));
      if (p2Pasa(oos)) pasan += 1;
    }
    expect(pasan).toBeLessThanOrEqual(5);
  });
});

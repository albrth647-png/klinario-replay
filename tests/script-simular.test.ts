import { describe, expect, test } from 'vitest';
import type { Bar } from '../src/data/csv';
import type { ConfigScript, ReglaScript, TradeScript } from '../src/script/tipos';
import { resumen, simular } from '../src/script/simular';

const MIN = 60_000;
const T0 = Date.UTC(2026, 8, 22, 10, 0);

function vela(i: number, open: number, high: number, low: number, close: number): Bar {
  return { time: T0 + i * MIN, open, high, low, close, volume: 1 };
}

const config: ConfigScript = { spread_frac: 0, slippage_frac: 0 };

function regla(cambios: Partial<ReglaScript> = {}): ReglaScript {
  return {
    id: 'cruce',
    tf_disparo: 'M1',
    tf_contexto: null,
    contexto: null,
    disparador: 'close > open',
    direccion: 'long',
    entrada: 'next_open',
    stop: 'low',
    objetivo: 'high',
    caducidad: 1,
    ...cambios,
  };
}

function script(r: Partial<ReglaScript> = {}, cfg: ConfigScript = config) {
  return { config: cfg, reglas: [regla(r)] };
}

describe('script · simulación', () => {
  test('entra en la apertura siguiente y sale al agotarse la caducidad', () => {
    // Caducidad 1 = esta vela y la siguiente, como el motor: iEnt..iEnt+1.
    const bars = [
      vela(0, 100, 101, 99, 100.5),
      vela(1, 100.2, 100.8, 99.5, 100.1),
      vela(2, 100.1, 100.9, 99.3, 100.4),
    ];
    const { resultados, descartadas } = simular(bars, script());

    expect(descartadas).toEqual([]);
    expect(resultados).toHaveLength(1);
    const [trade] = resultados[0]!.trades;
    expect(trade).toBeDefined();
    expect(trade!.entradaBar).toBe(1);
    expect(trade!.entrada).toBeCloseTo(100.2, 10);
    expect(trade!.stop).toBe(99);
    expect(trade!.objetivo).toBe(101);
    expect(trade!.riesgo).toBeCloseTo(1.2, 10);
    expect(trade!.salidaBar).toBe(2);
    expect(trade!.salida).toBeCloseTo(100.4, 10);
    expect(trade!.motivo).toBe('caducidad');
    expect(trade!.r).toBeCloseTo((100.4 - 100.2) / 1.2, 10);
  });

  test('el stop se comprueba antes que el objetivo', () => {
    const bars = [vela(0, 100, 101, 99, 100.5), vela(1, 100.2, 102, 98.5, 101.5)];
    const [trade] = simular(bars, script()).resultados[0]!.trades;
    // La vela toca los dos: manda el stop, que es el riesgo declarado.
    expect(trade!.motivo).toBe('stop');
    expect(trade!.salida).toBe(99);
    expect(trade!.r).toBeCloseTo(-1, 10);
  });

  test('el objetivo cierra en su precio, no en el máximo de la vela', () => {
    const bars = [vela(0, 100, 101, 99, 100.5), vela(1, 100.2, 102, 99.5, 101.9)];
    const [trade] = simular(bars, script()).resultados[0]!.trades;
    expect(trade!.motivo).toBe('objetivo');
    expect(trade!.salida).toBe(101);
    expect(trade!.r).toBeCloseTo((101 - 100.2) / 1.2, 10);
  });

  test('sin vela siguiente no hay operación: la entrada es next_open', () => {
    const bars = [vela(0, 100, 101, 99, 100.5)];
    expect(simular(bars, script()).resultados[0]!.trades).toEqual([]);
  });

  test('el coste se descuenta del resultado en R', () => {
    const bars = [vela(0, 100, 101, 99, 100.5), vela(1, 100.2, 100.8, 99.5, 100.1)];
    const cfg = { spread_frac: 0.0001, slippage_frac: 0.0002 };
    const [trade] = simular(bars, script({}, cfg)).resultados[0]!.trades;
    const coste = 100.2 * 0.0003;
    expect(trade!.coste).toBeCloseTo(coste, 10);
    expect(trade!.r).toBeCloseTo((100.1 - 100.2 - coste) / 1.2, 10);
  });

  test('sin dedupe, cada vela que dispara entra', () => {
    const bars = [
      vela(0, 100, 101, 99, 100.5),
      vela(1, 100.2, 101.2, 99.2, 100.8),
      vela(2, 100.4, 101.4, 99.4, 101),
      vela(3, 100.6, 101.6, 99.6, 101.2),
    ];
    // La de la vela 3 no tiene apertura siguiente, así que no entra.
    expect(simular(bars, script()).resultados[0]!.trades).toHaveLength(3);
  });

  test('dedupe_velas bloquea la entrada siguiente de la misma regla', () => {
    const bars = [
      vela(0, 100, 101, 99, 100.5),
      vela(1, 100.2, 101.2, 99.2, 100.8),
      vela(2, 100.4, 101.4, 99.4, 101),
      vela(3, 100.6, 101.6, 99.6, 101.2),
    ];
    const { resultados } = simular(bars, script({ dedupe_velas: 2 }));
    expect(resultados[0]!.trades.map((t) => t.entradaBar)).toEqual([1, 3]);
  });

  test('el veto por hora cierra la puerta de noche', () => {
    const bars = [
      { ...vela(0, 100, 101, 99, 100.5), time: Date.UTC(2026, 8, 22, 22, 30) },
      { ...vela(1, 100.2, 100.8, 99.5, 100.1), time: Date.UTC(2026, 8, 22, 22, 31) },
    ];
    const veto = { tipo: 'hora' as const, desde: 22, hasta: 1 };
    expect(simular(bars, script()).resultados[0]!.trades).toHaveLength(1);
    expect(simular(bars, script({ vetos: [veto] })).resultados[0]!.trades).toHaveLength(0);
  });

  test('el veto por rango descarta velas demasiado anchas para el ATR', () => {
    const planas = Array.from({ length: 15 }, (_, i) => vela(i, 100, 101, 99, 100));
    const ancha = vela(15, 100, 105, 100, 104.9);
    const siguiente = vela(16, 104.9, 105, 104.8, 104.9);
    const bars = [...planas, ancha, siguiente];
    const veto = { tipo: 'rango_atr' as const, mult: 1.5 };
    // El veto necesita `atr14` en el entorno, como en el motor: sin él, no bloquea.
    const conAtr = { stop: 'min(low, entrada - 0.2*atr14)' };
    expect(simular(bars, script(conAtr)).resultados[0]!.trades.length).toBeGreaterThan(0);
    expect(simular(bars, script({ ...conAtr, vetos: [veto] })).resultados[0]!.trades).toHaveLength(0);
  });

  test('un corto entra y sale al revés, con el stop antes que el objetivo', () => {
    const bars = [
      vela(0, 100, 101, 99, 99.5),
      vela(1, 99.4, 99.6, 99.2, 99.3),
      vela(2, 99.3, 99.5, 99.1, 99.2),
    ];
    const cambios: Partial<ReglaScript> = {
      disparador: 'close < open',
      direccion: 'short',
      stop: 'high',
      objetivo: 'low',
    };
    const [trade] = simular(bars, script(cambios)).resultados[0]!.trades;
    expect(trade!.motivo).toBe('caducidad');
    expect(trade!.riesgo).toBeCloseTo(1.6, 10);
    expect(trade!.salida).toBeCloseTo(99.2, 10);
    expect(trade!.r).toBeCloseTo((99.4 - 99.2) / 1.6, 10);
  });

  test('un stop al otro lado del precio no es una operación', () => {
    const bars = [vela(0, 100, 101, 99, 100.5), vela(1, 100.2, 100.8, 99.5, 100.1)];
    expect(simular(bars, script({ stop: 'entrada + 1' })).resultados[0]!.trades).toEqual([]);
  });

  test('el stop del contrato resuelve el atr14 de las velas', () => {
    // 15 velas de rango 2 (ATR14 = 2 desde la 13), disparo y entrada.
    const planas = Array.from({ length: 15 }, (_, i) => vela(i, 100, 101, 99, 100));
    const disparo = vela(15, 100, 101.2, 99.8, 101);
    const entrada = vela(16, 100.8, 101, 100, 100.9);
    const [trade] = simular([...planas, disparo, entrada], script({ stop: 'entrada - 0.5*atr14' }))
      .resultados[0]!.trades;
    // TR de la vela 15: max(1.4, |101.2−100|, |99.8−100|) = 1.4.
    const atr15 = (2 * 13 + 1.4) / 14;
    expect(trade!.stop).toBeCloseTo(100.8 - 0.5 * atr15, 10);
    expect(trade!.riesgo).toBeCloseTo(0.5 * atr15, 10);
  });

  test('sin ATR suficiente no hay operación, no hay stop inventado', () => {
    const bars = [vela(0, 100, 101, 99, 100.5), vela(1, 100.2, 100.8, 99.5, 100.1)];
    expect(simular(bars, script({ stop: 'entrada - 1.2*atr14' })).resultados[0]!.trades).toEqual([]);
  });

  test('el contexto en falso cierra la puerta', () => {
    const bars = [vela(0, 100, 101, 99, 100.5), vela(1, 100.2, 100.8, 99.5, 100.1)];
    expect(simular(bars, script()).resultados[0]!.trades).toHaveLength(1);
    expect(simular(bars, script({ contexto: 'close < 0' })).resultados[0]!.trades).toHaveLength(0);
  });

  test('un contexto en otra temporalidad se descarta, no se simula a ciegas', () => {
    const bars = [vela(0, 100, 101, 99, 100.5), vela(1, 100.2, 100.8, 99.5, 100.1)];
    const { descartadas, resultados } = simular(bars, script({ tf_contexto: 'H1' }));
    expect(resultados).toEqual([]);
    expect(descartadas).toHaveLength(1);
    expect(descartadas[0]!.id).toBe('cruce');
    expect(descartadas[0]!.motivo).toMatch(/H1/);
  });

  test('resumen: aciertos, expectancy y profit factor', () => {
    const trades: TradeScript[] = [
      { ...tradeBase(), r: 1 },
      { ...tradeBase(), r: -0.5 },
    ];
    expect(resumen(trades)).toEqual({
      operaciones: 2,
      aciertos: 1,
      expectancy: 0.25,
      profitFactor: 2,
    });
    expect(resumen([])).toEqual({ operaciones: 0, aciertos: 0, expectancy: 0, profitFactor: null });
  });
});

function tradeBase(): TradeScript {
  return {
    regla: 'cruce',
    direccion: 'long',
    entradaBar: 0,
    salidaBar: 0,
    entrada: 100,
    salida: 100,
    stop: 99,
    objetivo: 101,
    riesgo: 1,
    coste: 0,
    rBruto: 0,
    r: 0,
    motivo: 'caducidad',
  };
}

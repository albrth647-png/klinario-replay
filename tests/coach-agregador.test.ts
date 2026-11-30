import { describe, expect, test } from 'vitest';

import type { Bar } from '../src/data/csv';
import { analizarDibujos } from '../src/coach/agregador';
import type { OperacionInferida } from '../src/coach/inferir';
import type { DibujoEntrada } from '../src/coach/tipos';

const T0 = 1_700_000_000;
const PASO = 60;
const CIERRES = [100.15, 100.2, 100.4, 100.6, 100.8, 101.0, 100.9, 100.7, 100.4, 100.0];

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

function soporte(bars: Bar[]): DibujoEntrada {
  return {
    id: 'h',
    type: 'horizontalLine',
    anchors: [{ time: bars[9]!.time, price: 100 }],
  };
}

function operaciones(bars: Bar[], velas = [9, 19, 29, 39, 49]): OperacionInferida[] {
  return velas.map((bar) => ({
    entrada: bars[bar]!.time,
    direccion: 'larga',
    pnl: 1,
  }));
}

describe('agregador del coach', () => {
  test('encadena inferencia, selección y validación', () => {
    const bars = ciclo();
    const dibujos = [soporte(bars)];
    const analisis = analizarDibujos({
      operaciones: operaciones(bars),
      dibujos,
      bars,
      costes: 0,
      remuestreosAzar: 20,
      remuestreosBootstrap: 20,
    });

    expect(analisis.motivo).toBeNull();
    expect(analisis.inferencia.estado).toBe('inferida');
    expect(analisis.dibujo?.id).toBe('h');
    expect(analisis.seleccion).not.toBeNull();
    expect(analisis.regla?.parametros).toEqual(analisis.seleccion!.parametros);
    expect(analisis.veredicto).not.toBeNull();
    expect(analisis.veredicto!.estado).toBe('orientativo');
    expect(analisis.veredicto!.puertas.p2).toBe('no_aplicable');
    expect(analisis.veredicto!.hallazgos).toBe(1);
  });

  test('sin dibujos no hay regla ni veredicto', () => {
    const bars = ciclo();
    const analisis = analizarDibujos({
      operaciones: operaciones(bars),
      dibujos: [],
      bars,
      costes: 0,
    });
    expect(analisis.motivo).toBe('sin_dibujos');
    expect(analisis.regla).toBeNull();
    expect(analisis.veredicto).toBeNull();
  });

  test('sin operaciones no se infiere ni se valida', () => {
    const bars = ciclo();
    const analisis = analizarDibujos({
      operaciones: [],
      dibujos: [soporte(bars)],
      bars,
      costes: 0,
    });
    expect(analisis.inferencia.estado).toBe('sin_muestra');
    expect(analisis.motivo).toBe('sin_regla');
    expect(analisis.seleccion).toBeNull();
    expect(analisis.veredicto).toBeNull();
  });

  test('un riskReward valida la intención declarada aunque no haya regla inferida', () => {
    const bars = ciclo();
    const dibujo: DibujoEntrada = {
      id: 'rr',
      type: 'riskReward',
      anchors: [
        { time: bars[0]!.time, price: 100 },
        { time: bars[1]!.time, price: 99 },
      ],
      options: { rewardRatio: 0.5 },
    };
    const conPrecio = operaciones(bars).map((operacion) => ({
      ...operacion,
      entradaPrecio: 100,
    }));

    const analisis = analizarDibujos({
      operaciones: conPrecio,
      dibujos: [dibujo],
      bars,
      costes: 0,
    });

    expect(analisis.motivo).toBe('sin_regla');
    expect(analisis.intencion?.resultado.clase).toBe('riesgoBeneficio');
    expect(analisis.intencion?.resultado.coincidentes).toBe(5);
    expect(analisis.intencion?.resultado.objetivoAlcanzado).toBe(5);
    expect(analisis.intencion?.resultado.estado).toBe('valida');
    expect(analisis.intencion?.resultado.motivos).toEqual([]);
    expect(analisis.intencion?.ratio).toBe(0.5);
  });

  test('con menos de 5 operaciones la intención queda no concluyente', () => {
    const bars = ciclo();
    const dibujo: DibujoEntrada = {
      id: 'rr',
      type: 'riskReward',
      anchors: [
        { time: bars[0]!.time, price: 100 },
        { time: bars[1]!.time, price: 99 },
      ],
      options: { rewardRatio: 0.5 },
    };
    const pocas = operaciones(bars, [9, 19]).map((operacion) => ({
      ...operacion,
      entradaPrecio: 100,
    }));

    const analisis = analizarDibujos({
      operaciones: pocas,
      dibujos: [dibujo],
      bars,
      costes: 0,
    });

    expect(analisis.intencion?.resultado.estado).toBe('no_concluyente');
    expect(analisis.intencion?.resultado.motivos).toContain('pocas_operaciones');
  });

  test('un dibujo que no explica las entradas no produce veredicto', () => {
    const bars = ciclo();
    const lejos: DibujoEntrada = {
      id: 'lejos',
      type: 'horizontalLine',
      anchors: [{ time: bars[9]!.time, price: 500 }],
    };
    const analisis = analizarDibujos({
      operaciones: operaciones(bars),
      dibujos: [lejos],
      bars,
      costes: 0,
    });
    expect(analisis.motivo).toBe('sin_regla');
    expect(analisis.veredicto).toBeNull();
  });
});

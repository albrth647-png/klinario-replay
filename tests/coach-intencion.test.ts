import { describe, expect, test } from 'vitest';

import type { Bar } from '../src/data/csv';
import { calcularGeometria } from '../src/coach/geometria';
import { validarIntencion, type OperacionIntencion } from '../src/coach/intencion';
import type { DibujoEntrada } from '../src/coach/tipos';

const T0 = Date.UTC(2024, 0, 1);
const PASO = 60_000;

function serie(despues: { high: number; low: number }): Bar[] {
  return Array.from({ length: 80 }, (_, i) => {
    const time = T0 + i * PASO;
    const rango = i <= 10 ? { high: 100.1, low: 99.9 } : despues;
    return {
      time,
      open: 100,
      close: 100,
      high: rango.high,
      low: rango.low,
      volume: 1,
    };
  });
}

function riesgoBeneficio(bars: Bar[]): DibujoEntrada {
  return {
    id: 'rr',
    type: 'riskReward',
    anchors: [
      { time: bars[5]!.time, price: 100 },
      { time: bars[10]!.time, price: 99 },
    ],
    options: { rewardRatio: 2 },
  };
}

function flecha(bars: Bar[]): DibujoEntrada {
  return {
    id: 'flecha',
    type: 'arrow',
    anchors: [
      { time: bars[5]!.time, price: 100 },
      { time: bars[10]!.time, price: 102 },
    ],
  };
}

function operaciones(bars: Bar[], direccion: 'larga' | 'corta' = 'larga'): OperacionIntencion[] {
  return [10, 15, 20, 25, 30].map((i) => ({
    entrada: bars[i]!.time,
    precioEntrada: 100,
    direccion,
    stop: 99.5,
    pnl: 10,
  }));
}

describe('intención declarada: riskReward', () => {
  test('cuenta el objetivo alcanzado antes del stop y el stop real estrecho', () => {
    const bars = serie({ high: 102.5, low: 99.8 });
    const geo = calcularGeometria(riesgoBeneficio(bars), bars);
    expect(geo.intencion?.clase).toBe('riesgoBeneficio');

    const r = validarIntencion(operaciones(bars), geo, bars);
    expect(r.estado).toBe('valida');
    expect(r.coincidentes).toBe(5);
    expect(r.objetivoAlcanzado).toBe(5);
    expect(r.stopAntes).toBe(0);
    expect(r.stopRealMasEstrecho).toBe(5);
    expect(r.mfeMedioATR).not.toBeNull();
    expect(r.mfeMedioATR!).toBeGreaterThan(0);
  });

  test('si el stop llega antes, la intención se descarta', () => {
    const bars = serie({ high: 101, low: 98.5 });
    const geo = calcularGeometria(riesgoBeneficio(bars), bars);
    const r = validarIntencion(operaciones(bars), geo, bars);
    expect(r.estado).toBe('descartada');
    expect(r.objetivoAlcanzado).toBe(0);
    expect(r.stopAntes).toBe(5);
    expect(r.motivos).toContain('objetivo_no_alcanzado');
  });

  test('con menos de 5 operaciones no concluye', () => {
    const bars = serie({ high: 102.5, low: 99.8 });
    const geo = calcularGeometria(riesgoBeneficio(bars), bars);
    const r = validarIntencion(operaciones(bars).slice(0, 4), geo, bars);
    expect(r.estado).toBe('no_concluyente');
    expect(r.motivos).toContain('pocas_operaciones');
  });

  test('las operaciones del lado contrario no cuentan', () => {
    const bars = serie({ high: 102.5, low: 99.8 });
    const geo = calcularGeometria(riesgoBeneficio(bars), bars);
    const r = validarIntencion(operaciones(bars, 'corta'), geo, bars);
    expect(r.coincidentes).toBe(0);
    expect(r.estado).toBe('no_concluyente');
  });

  test('sin objetivo ni stop alcanzados no se puede afirmar', () => {
    const bars = serie({ high: 101.5, low: 99.5 });
    const geo = calcularGeometria(riesgoBeneficio(bars), bars);
    const r = validarIntencion(operaciones(bars), geo, bars);
    expect(r.objetivoAlcanzado).toBe(0);
    expect(r.stopAntes).toBe(0);
    expect(r.estado).toBe('descartada');
    expect(r.motivos).toContain('objetivo_no_alcanzado');
  });

  test('sin stop real no se inventa que sea más estrecho', () => {
    const bars = serie({ high: 102.5, low: 99.8 });
    const geo = calcularGeometria(riesgoBeneficio(bars), bars);
    const sinStop = operaciones(bars).map(({ stop: _stop, ...resto }) => resto);
    const r = validarIntencion(sinStop, geo, bars);
    expect(r.estado).toBe('valida');
    expect(r.stopRealMasEstrecho).toBe(0);
  });

  test('una serie demasiado corta no permite validar', () => {
    const bars = serie({ high: 102.5, low: 99.8 });
    const geo = calcularGeometria(riesgoBeneficio(bars), bars);
    const r = validarIntencion(operaciones(bars), geo, bars.slice(0, 2));
    expect(r.estado).toBe('no_concluyente');
    expect(r.motivos).toContain('sin_intencion');
  });
});

describe('intención declarada: arrow', () => {
  test('valida las operaciones alineadas con la flecha', () => {
    const bars = serie({ high: 102.5, low: 99.8 });
    const geo = calcularGeometria(flecha(bars), bars);
    const r = validarIntencion(operaciones(bars), geo, bars);
    expect(r.clase).toBe('flecha');
    expect(r.coincidentes).toBe(5);
    expect(r.estado).toBe('valida');
  });

  test('una flecha larga no valida operaciones cortas', () => {
    const bars = serie({ high: 102.5, low: 99.8 });
    const geo = calcularGeometria(flecha(bars), bars);
    const r = validarIntencion(operaciones(bars, 'corta'), geo, bars);
    expect(r.coincidentes).toBe(0);
    expect(r.estado).toBe('no_concluyente');
  });

  test('con menos de 5 operaciones alineadas no concluye', () => {
    const bars = serie({ high: 102.5, low: 99.8 });
    const geo = calcularGeometria(flecha(bars), bars);
    const r = validarIntencion(operaciones(bars).slice(0, 4), geo, bars);
    expect(r.estado).toBe('no_concluyente');
    expect(r.motivos).toContain('pocas_operaciones');
  });
});

describe('intención declarada: sin intención', () => {
  test('un dibujo sin intención no inventa un resultado', () => {
    const bars = serie({ high: 102.5, low: 99.8 });
    const geo = calcularGeometria(
      {
        id: 'linea',
        type: 'horizontalLine',
        anchors: [{ time: bars[5]!.time, price: 100 }],
      },
      bars,
    );
    const r = validarIntencion(operaciones(bars), geo, bars);
    expect(r.estado).toBe('no_concluyente');
    expect(r.motivos).toContain('sin_intencion');
  });
});

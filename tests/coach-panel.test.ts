import { describe, expect, test } from 'vitest';

import type { Bar } from '../src/data/csv';
import { analizarDibujos } from '../src/coach/agregador';
import type { OperacionInferida } from '../src/coach/inferir';
import { resumirPanel } from '../src/coach/panel';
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

describe('resumen del panel', () => {
  test('expone la frase, la confianza y el veredicto del agregador', () => {
    const bars = ciclo();
    const analisis = analizarDibujos({
      operaciones: operaciones(bars),
      dibujos: [soporte(bars)],
      bars,
      costes: 0,
      remuestreosAzar: 20,
      remuestreosBootstrap: 20,
    });
    const resumen = resumirPanel(analisis);

    expect(resumen.clase).toBe('analizada');
    expect(resumen.operaciones).toBe(5);
    expect(resumen.confianza).toBe('orientativa');
    expect(resumen.estado).toBe('orientativo');
    expect(resumen.fraseDatos).toMatchObject({ explicadas: 5, total: 5, resto: 0 });
    expect(resumen.parametros).toEqual(analisis.seleccion!.parametros);
    expect(resumen.veredicto).toEqual(analisis.veredicto);
  });

  test('sin dibujos lo dice sin inventar estado', () => {
    const bars = ciclo();
    const analisis = analizarDibujos({
      operaciones: operaciones(bars),
      dibujos: [],
      bars,
      costes: 0,
    });
    const resumen = resumirPanel(analisis);

    expect(resumen.clase).toBe('sin_dibujos');
    expect(resumen.estado).toBeNull();
    expect(resumen.fraseDatos).toBeNull();
    expect(resumen.parametros).toBeNull();
  });

  test('expone la intención declarada y la marca como analizada sin regla', () => {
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

    const resumen = resumirPanel(
      analizarDibujos({ operaciones: conPrecio, dibujos: [dibujo], bars, costes: 0 }),
    );

    expect(resumen.clase).toBe('analizada');
    expect(resumen.fraseDatos).toBeNull();
    expect(resumen.estado).toBe('valida');
    expect(resumen.intencion).toMatchObject({
      clase: 'riesgoBeneficio',
      estado: 'valida',
      coincidentes: 5,
      objetivoAlcanzado: 5,
      ratio: 0.5,
    });
  });

  test('sin operaciones distingue el motivo', () => {
    const bars = ciclo();
    const analisis = analizarDibujos({
      operaciones: [],
      dibujos: [soporte(bars)],
      bars,
      costes: 0,
    });
    expect(resumirPanel(analisis).clase).toBe('sin_regla');
  });
});

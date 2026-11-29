import { describe, expect, test } from 'vitest';

import type { Bar } from '../src/data/csv';
import { analizarDibujos } from '../src/coach/agregador';
import { construirInforme } from '../src/coach/informe';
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

function operaciones(bars: Bar[]): OperacionInferida[] {
  return [9, 19, 29, 39, 49].map((bar) => ({
    entrada: bars[bar]!.time,
    direccion: 'larga',
    pnl: 1,
  }));
}

function analisisDe(bars: Bar[]) {
  return analizarDibujos({
    operaciones: operaciones(bars),
    dibujos: [soporte(bars)],
    bars,
    costes: 0,
    remuestreosAzar: 20,
    remuestreosBootstrap: 20,
  });
}

describe('informe reproducible', () => {
  test('incluye datos, dibujo, regla, veredicto y hash', () => {
    const bars = ciclo();
    const informe = construirInforme({
      analisis: analisisDe(bars),
      bars,
      simbolo: 'EURUSD',
      temporalidad: '1m',
      creado: 100,
    });

    expect(informe).not.toBeNull();
    expect(informe!.motor).toBe(1);
    expect(informe!.datos.simbolo).toBe('EURUSD');
    expect(informe!.datos.barras).toBe(bars.length);
    expect(informe!.dibujo.tipo).toBe('horizontalLine');
    expect(informe!.dibujo.anclas[0]!.bar).toBe(9);
    expect(informe!.firma).toContain('HORI');
    expect(informe!.inferencia.regla).toContain('F3|');
    expect(informe!.estado).toBe('orientativo');
    expect(informe!.hash).toHaveLength(64);
  });

  test('el mismo análisis da el mismo hash aunque cambie la fecha de creación', () => {
    const bars = ciclo();
    const analisis = analisisDe(bars);
    const a = construirInforme({
      analisis,
      bars,
      simbolo: 'EURUSD',
      temporalidad: '1m',
      creado: 100,
    });
    const b = construirInforme({
      analisis,
      bars,
      simbolo: 'EURUSD',
      temporalidad: '1m',
      creado: 200,
    });

    expect(a!.hash).toBe(b!.hash);
    expect(a!.creado).not.toBe(b!.creado);
  });

  test('cambiar los datos cambia el hash', () => {
    const bars = ciclo();
    const analisis = analisisDe(bars);
    const base = construirInforme({
      analisis,
      bars,
      simbolo: 'EURUSD',
      temporalidad: '1m',
    });

    const otros = bars.slice();
    otros[100] = { ...otros[100]!, close: 100.5 };
    const cambiado = construirInforme({
      analisis,
      bars: otros,
      simbolo: 'EURUSD',
      temporalidad: '1m',
    });

    expect(cambiado!.hash).not.toBe(base!.hash);
  });

  test('ordena los hallazgos por id para que el hash no dependa del orden', () => {
    const bars = ciclo();
    const analisis = analisisDe(bars);
    const a = construirInforme({
      analisis,
      bars,
      simbolo: 'EURUSD',
      temporalidad: '1m',
      hallazgos: [
        { id: 'H-10', impacto: 1 },
        { id: 'H-02', impacto: 2 },
      ],
    });
    const b = construirInforme({
      analisis,
      bars,
      simbolo: 'EURUSD',
      temporalidad: '1m',
      hallazgos: [
        { id: 'H-02', impacto: 2 },
        { id: 'H-10', impacto: 1 },
      ],
    });

    expect(a!.hallazgos.map((h) => h.id)).toEqual(['H-02', 'H-10']);
    expect(a!.hash).toBe(b!.hash);
  });

  test('el referido se incluye sin cambiar el hash del análisis', () => {
    const bars = ciclo();
    const analisis = analisisDe(bars);
    const sin = construirInforme({
      analisis,
      bars,
      simbolo: 'EURUSD',
      temporalidad: '1m',
    });
    const con = construirInforme({
      analisis,
      bars,
      simbolo: 'EURUSD',
      temporalidad: '1m',
      referido: 'KLR-ABC123',
    });

    expect(con!.referido).toBe('KLR-ABC123');
    expect(con!.hash).toBe(sin!.hash);
  });

  test('marca motor_distinto sin cambiar el hash del análisis', () => {
    const bars = ciclo();
    const analisis = analisisDe(bars);
    const base = construirInforme({
      analisis,
      bars,
      simbolo: 'EURUSD',
      temporalidad: '1m',
    });
    const distinto = construirInforme({
      analisis,
      bars,
      simbolo: 'EURUSD',
      temporalidad: '1m',
      motorLicencia: 2,
    });
    const igual = construirInforme({
      analisis,
      bars,
      simbolo: 'EURUSD',
      temporalidad: '1m',
      motorLicencia: 1,
    });

    expect(distinto!.motor_distinto).toBe(true);
    expect(igual!.motor_distinto).toBeUndefined();
    expect(distinto!.hash).toBe(base!.hash);
  });

  test('sin veredicto no hay informe que firmar', () => {
    const bars = ciclo();
    const sinDibujos = analizarDibujos({
      operaciones: operaciones(bars),
      dibujos: [],
      bars,
      costes: 0,
    });
    expect(
      construirInforme({
        analisis: sinDibujos,
        bars,
        simbolo: 'EURUSD',
        temporalidad: '1m',
      }),
    ).toBeNull();
  });
});

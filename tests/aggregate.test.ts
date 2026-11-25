import { describe, expect, test } from 'vitest';

import { agregar, minutosDe } from '../src/data/aggregate';
import type { Bar } from '../src/data/sources/types';

const MIN = 60_000;
const T0 = Date.UTC(2024, 0, 1, 0, 0, 0);

/** Velas M1 deterministas: el cierre es la hora del día, así se comprueba el orden. */
function m1(n: number, desde = T0): Bar[] {
  const out: Bar[] = [];
  for (let i = 0; i < n; i++) {
    const open = 100 + i;
    const close = 100 + i + 0.5;
    out.push({ time: desde + i * MIN, open, high: close + 1, low: open - 1, close, volume: 10 });
  }
  return out;
}

describe('minutosDe', () => {
  test('entiende minutos, horas, días y semanas', () => {
    expect(minutosDe('1m')).toBe(1);
    expect(minutosDe('45m')).toBe(45);
    expect(minutosDe('4h')).toBe(240);
    expect(minutosDe('1d')).toBe(1440);
    expect(minutosDe('1w')).toBe(10080);
  });

  test('devuelve null en el mes, que no tiene minutos fijos', () => {
    expect(minutosDe('1M')).toBeNull();
  });

  test('devuelve null en algo que no es una temporalidad', () => {
    expect(minutosDe('')).toBeNull();
    expect(minutosDe('mañana')).toBeNull();
    expect(minutosDe('0m')).toBeNull();
  });
});

describe('agregar', () => {
  test('agrupa 60 velas M1 en 4 velas de 15m', () => {
    const velas = agregar(m1(60), '15m');
    expect(velas).toHaveLength(4);

    const primera = velas[0]!;
    expect(primera.time).toBe(T0);
    expect(primera.open).toBe(100); // apertura de la primera M1
    expect(primera.close).toBe(100 + 14 + 0.5); // cierre de la última M1 del bloque
    expect(primera.high).toBe(100 + 14 + 0.5 + 1); // máximo de las 15 velas
    expect(primera.low).toBe(100 - 1); // mínimo de las 15 velas
    expect(primera.volume).toBe(150); // 15 velas × 10
  });

  test('alinea los bloques al inicio del periodo', () => {
    const velas = agregar(m1(30, T0 + 7 * MIN), '15m');
    expect(velas[0]!.time).toBe(T0); // el primer bloque sigue siendo 00:00
    expect(velas[1]!.time).toBe(T0 + 15 * MIN);
  });

  test('en 4h usa bloques de 4 horas desde la medianoche UTC', () => {
    const velas = agregar(m1(300), '4h');
    expect(velas).toHaveLength(2);
    expect(velas[0]!.time).toBe(T0);
    expect(velas[1]!.time).toBe(T0 + 240 * MIN);
  });

  test('en 1m devuelve las mismas velas, sin tocar nada', () => {
    const original = m1(20);
    const velas = agregar(original, '1m');
    expect(velas).toHaveLength(20);
    expect(velas[0]!.close).toBe(original[0]!.close);
  });

  test('no inventa velas: una serie vacía devuelve vacío', () => {
    expect(agregar([], '15m')).toEqual([]);
  });

  test('ordena la entrada aunque llegue desordenada', () => {
    const velas = agregar(m1(10).reverse(), '5m');
    expect(velas).toHaveLength(2);
    expect(velas[0]!.time).toBe(T0);
  });

  test('no crea velas donde no hubo datos (hueco de sesión)', () => {
    const conHueco = [...m1(10), ...m1(10, T0 + 10 * 24 * 60 * MIN)];
    const velas = agregar(conHueco, '4h');
    // Cada tramo cae en un solo bloque de 4 h: dos velas, y ninguna en los 10 días
    // de en medio. Rellenar el hueco sería inventar precio.
    expect(velas).toHaveLength(2);
    expect(velas[1]!.time - velas[0]!.time).toBeGreaterThan(9 * 24 * 60 * MIN);
  });
});

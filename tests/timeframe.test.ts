import { describe, expect, test } from 'vitest';

import { ALL_TIMEFRAMES, TF_MINUTES, tfLabel } from '../src/shared/timeframe';

describe('tfLabel', () => {
  test('traduce la escala a la etiqueta del gráfico', () => {
    expect(tfLabel('1m')).toBe('M1');
    expect(tfLabel('15m')).toBe('M15');
    expect(tfLabel('4h')).toBe('H4');
    expect(tfLabel('1d')).toBe('D1');
    expect(tfLabel('1w')).toBe('W1');
  });

  test('el mes lleva MO para no leerse como millones', () => {
    expect(tfLabel('1M')).toBe('MO1');
  });

  test('una escala desconocida se muestra en mayúsculas', () => {
    expect(tfLabel('tick')).toBe('TICK');
  });
});

describe('TF_MINUTES', () => {
  test('todas las escalas publicadas tienen minutos', () => {
    for (const tf of ALL_TIMEFRAMES) {
      expect(TF_MINUTES[tf]).toBeGreaterThan(0);
    }
  });

  test('la tabla va de la más fina a la más gruesa', () => {
    const minutos = ALL_TIMEFRAMES.map((tf) => TF_MINUTES[tf]);
    expect(minutos).toEqual([...minutos].sort((a, b) => a - b));
  });
});

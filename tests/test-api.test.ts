import { describe, expect, test } from 'vitest';

import { crearTestApi, instalarTestApi, testApiHabilitada } from '../src/app/test-api';

describe('testApiHabilitada', () => {
  test('queda apagada sin query y sin modo desarrollo', () => {
    expect(testApiHabilitada('', false)).toBe(false);
    expect(testApiHabilitada('?foo=1', false)).toBe(false);
    expect(testApiHabilitada('?e2e=0', false)).toBe(false);
  });

  test('se enciende con ?e2e=1 o en desarrollo', () => {
    expect(testApiHabilitada('?e2e=1', false)).toBe(true);
    expect(testApiHabilitada('?x=1&e2e=1', false)).toBe(true);
    expect(testApiHabilitada('', true)).toBe(true);
  });
});

describe('crearTestApi', () => {
  test('las lecturas reflejan el estado actual, no una copia', () => {
    let chart: unknown = 'viejo';
    let bars = [1, 2];
    const api = crearTestApi(() => ({ widget: 'w', chart, paper: null, bars, store: 'store' }));

    expect(api.chart).toBe('viejo');
    chart = 'nuevo';
    bars = [1, 2, 3];
    expect(api.chart).toBe('nuevo');
    expect(api.bars).toHaveLength(3);
    expect(api.store).toBe('store');
  });
});

describe('instalarTestApi', () => {
  test('no publica nada cuando la puerta está cerrada', () => {
    const objetivo: Record<string, unknown> = {};
    instalarTestApi(() => ({ widget: 'w', chart: 'c', paper: null, bars: [], store: 's' }), {
      search: '',
      dev: false,
      objetivo,
    });
    expect(objetivo.__fxr).toBeUndefined();
  });

  test('publica un objeto vivo con ?e2e=1', () => {
    const objetivo: Record<string, unknown> = {};
    let chart: unknown = 'uno';
    instalarTestApi(() => ({ widget: 'w', chart, paper: 'p', bars: [1], store: 's' }), {
      search: '?e2e=1',
      dev: false,
      objetivo,
    });
    const api = objetivo.__fxr as { chart: unknown; widget: string };
    expect(api.chart).toBe('uno');
    expect(api.widget).toBe('w');
    chart = 'dos';
    expect(api.chart).toBe('dos');
  });
});

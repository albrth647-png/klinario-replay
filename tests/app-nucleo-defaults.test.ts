import { afterEach, describe, expect, test, vi } from 'vitest';

import { crearBus } from '../src/app/bus';
import { crearStore } from '../src/app/state';
import { instalarTestApi } from '../src/app/test-api';

describe('núcleo: valores por defecto', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (globalThis as Record<string, unknown>).__fxr;
  });

  test('el bus sin manejador reporta por consola y sigue con los demás oyentes', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bus = crearBus();
    const sano = vi.fn();

    bus.on('hecho', () => {
      throw new Error('oyente roto');
    });
    bus.on('hecho', sano);
    bus.emit('hecho', 1);

    expect(error).toHaveBeenCalled();
    expect(sano).toHaveBeenCalledWith(1);
  });

  test('el estado sin manejador reporta por consola y no tumba a los demás', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = crearStore({ n: 0 });
    const sano = vi.fn();

    store.subscribe(() => {
      throw new Error('suscriptor roto');
    });
    store.subscribe(sano);
    store.set({ n: 1 });

    expect(error).toHaveBeenCalled();
    expect(sano).toHaveBeenCalled();
  });

  test('la API de prueba no se publica sin e2e ni desarrollo', () => {
    const leer = () => ({ widget: 1, chart: 2, paper: 3, bars: [], store: {} });

    instalarTestApi(leer, { search: '', dev: false });

    expect((globalThis as Record<string, unknown>).__fxr).toBeUndefined();
  });

  test('la API de prueba toma el search de location cuando no se le pasa', () => {
    vi.stubGlobal('location', { search: '?e2e=1' });

    instalarTestApi(() => ({ widget: 1, chart: 2, paper: 3, bars: [], store: {} }));

    expect((globalThis as Record<string, unknown>).__fxr).toBeDefined();
  });

  test('la API de prueba se publica en el objeto global si no se indica objetivo', () => {
    instalarTestApi(() => ({ widget: 'w', chart: 'c', paper: 'p', bars: [1], store: 's' }), {
      search: '?e2e=1',
    });

    const api = (globalThis as Record<string, unknown>).__fxr as Record<string, unknown>;
    expect(api.widget).toBe('w');
    expect(api.bars).toEqual([1]);
  });
});

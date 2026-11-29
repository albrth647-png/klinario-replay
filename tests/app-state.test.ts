import { describe, expect, test, vi } from 'vitest';

import { crearStore } from '../src/app/state';

type Estado = { vista: string; capital: number; derecho: string | null };

describe('crearStore', () => {
  test('devuelve el estado inicial y lo aplica por parches', () => {
    const store = crearStore<Estado>({ vista: 'inicio', capital: 1_000, derecho: null });
    expect(store.get()).toEqual({ vista: 'inicio', capital: 1_000, derecho: null });

    store.set({ capital: 500 });
    expect(store.get()).toEqual({ vista: 'inicio', capital: 500, derecho: null });
  });

  test('no muta la instantánea anterior', () => {
    const store = crearStore<Estado>({ vista: 'inicio', capital: 1_000, derecho: null });
    const antes = store.get();
    store.set({ vista: 'diario' });
    expect(antes.vista).toBe('inicio');
    expect(store.get().vista).toBe('diario');
    expect(store.get()).not.toBe(antes);
  });

  test('avisa a los suscriptores solo cuando algo cambia', () => {
    const store = crearStore<Estado>({ vista: 'inicio', capital: 1_000, derecho: null });
    const oyente = vi.fn();
    store.subscribe(oyente);

    store.set({ capital: 1_000 });
    expect(oyente).not.toHaveBeenCalled();

    store.set({ capital: 200 });
    expect(oyente).toHaveBeenCalledTimes(1);
    expect(oyente).toHaveBeenCalledWith({ vista: 'inicio', capital: 200, derecho: null });
  });

  test('la baja del suscriptor detiene los avisos', () => {
    const store = crearStore<Estado>({ vista: 'inicio', capital: 1_000, derecho: null });
    const oyente = vi.fn();
    const baja = store.subscribe(oyente);
    baja();
    store.set({ vista: 'ajustes' });
    expect(oyente).not.toHaveBeenCalled();
  });

  test('un suscriptor que lanza no impide avisar a los demás', () => {
    const onError = vi.fn();
    const store = crearStore<Estado>(
      { vista: 'inicio', capital: 1_000, derecho: null },
      { onError },
    );
    const sano = vi.fn();
    store.subscribe(() => {
      throw new Error('oyente roto');
    });
    store.subscribe(sano);

    store.set({ vista: 'licencia' });

    expect(sano).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

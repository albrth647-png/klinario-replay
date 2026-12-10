import { describe, expect, test, vi } from 'vitest';

import { crearBus } from '../src/app/bus';

type Hechos = {
  'entitlement:changed': { estado: string };
  'dataset:changed': { symbol: string };
};

describe('crearBus', () => {
  test('entrega el hecho a todos los oyentes del tipo', () => {
    const bus = crearBus<Hechos>();
    const uno = vi.fn();
    const dos = vi.fn();
    bus.on('entitlement:changed', uno);
    bus.on('entitlement:changed', dos);

    bus.emit('entitlement:changed', { estado: 'prueba' });

    expect(uno).toHaveBeenCalledWith({ estado: 'prueba' });
    expect(dos).toHaveBeenCalledTimes(1);
  });

  test('no entrega hechos de otro tipo', () => {
    const bus = crearBus<Hechos>();
    const oyente = vi.fn();
    bus.on('dataset:changed', oyente);
    bus.emit('entitlement:changed', { estado: 'lectura' });
    expect(oyente).not.toHaveBeenCalled();
  });

  test('la baja deja de recibir hechos', () => {
    const bus = crearBus<Hechos>();
    const oyente = vi.fn();
    const baja = bus.on('dataset:changed', oyente);
    baja();
    bus.emit('dataset:changed', { symbol: 'EURUSD' });
    expect(oyente).not.toHaveBeenCalled();
    expect(bus.oyentes('dataset:changed')).toBe(0);
  });

  test('un oyente que lanza no impide avisar a los demás', () => {
    const onError = vi.fn();
    const bus = crearBus<Hechos>({ onError });
    const sano = vi.fn();
    bus.on('dataset:changed', () => {
      throw new Error('oyente roto');
    });
    bus.on('dataset:changed', sano);

    bus.emit('dataset:changed', { symbol: 'BTCUSDT' });

    expect(sano).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(expect.any(Error), 'dataset:changed');
  });

  test('emitir sin oyentes no falla y clear los quita todos', () => {
    const bus = crearBus<Hechos>();
    expect(() => bus.emit('entitlement:changed', { estado: 'lectura' })).not.toThrow();

    bus.on('entitlement:changed', vi.fn());
    bus.on('dataset:changed', vi.fn());
    expect(bus.oyentes()).toBe(2);

    bus.clear();
    expect(bus.oyentes()).toBe(0);
  });
});

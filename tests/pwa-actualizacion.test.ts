import { describe, expect, test, vi } from 'vitest';

import {
  crearManejadorPreloadError,
  puedeRecargarPorVersion,
  type AlmacenSesion,
} from '../src/pwa/actualizacion';

function crearAlmacen(): AlmacenSesion {
  const datos = new Map<string, string>();
  return {
    getItem: (clave) => datos.get(clave) ?? null,
    setItem: (clave, valor) => {
      datos.set(clave, valor);
    },
  };
}

describe('recuperación de chunks', () => {
  test('permite una recarga y bloquea el bucle durante un minuto', () => {
    const almacen = crearAlmacen();
    expect(puedeRecargarPorVersion(almacen, 1_000)).toBe(true);
    expect(puedeRecargarPorVersion(almacen, 2_000)).toBe(false);
    expect(puedeRecargarPorVersion(almacen, 60_999)).toBe(false);
    expect(puedeRecargarPorVersion(almacen, 61_000)).toBe(true);
  });

  test('si no hay almacenamiento no recarga para no entrar en bucle', () => {
    expect(puedeRecargarPorVersion(null, 1_000)).toBe(false);
  });

  test('previene el error y recarga una sola vez', () => {
    const almacen = crearAlmacen();
    const recargar = vi.fn();
    const manejador = crearManejadorPreloadError(recargar, almacen);
    const evento = { preventDefault: vi.fn() } as unknown as Event;

    manejador(evento);
    manejador(evento);

    expect(evento.preventDefault).toHaveBeenCalledTimes(2);
    expect(recargar).toHaveBeenCalledTimes(1);
  });
});

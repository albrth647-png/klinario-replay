import { describe, expect, test, vi } from 'vitest';

import { conReintentos, esErrorTransitorio } from '../src/referidos/reintentos.ts';

function errorConNombre(nombre: string): Error {
  return Object.assign(new Error(nombre), { name: nombre });
}

describe('conReintentos', () => {
  test('no reintenta si la primera vez funciona', async () => {
    const operacion = vi.fn(async () => 'ok');

    await expect(conReintentos(operacion)).resolves.toBe('ok');
    expect(operacion).toHaveBeenCalledTimes(1);
  });

  test('reintenta fallos transitorios con backoff y jitter', async () => {
    const operacion = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(errorConNombre('UnknownError'))
      .mockRejectedValueOnce(errorConNombre('AbortError'))
      .mockResolvedValueOnce('ok');
    const dormir = vi.fn<(ms: number) => Promise<void>>(async () => undefined);

    await expect(
      conReintentos(operacion, {
        intentos: 3,
        baseMs: 10,
        maxMs: 100,
        aleatorio: () => 0.5,
        dormir,
      }),
    ).resolves.toBe('ok');

    expect(operacion).toHaveBeenCalledTimes(3);
    expect(dormir.mock.calls.map(([ms]) => ms)).toEqual([5, 10]);
  });

  test('no reintenta un error permanente', async () => {
    const permanente = errorConNombre('DataCloneError');
    const operacion = vi.fn<() => Promise<string>>().mockRejectedValue(permanente);
    const dormir = vi.fn(async () => undefined);

    await expect(
      conReintentos(operacion, { intentos: 4, dormir }),
    ).rejects.toBe(permanente);

    expect(operacion).toHaveBeenCalledTimes(1);
    expect(dormir).not.toHaveBeenCalled();
  });

  test('agota los intentos y lanza el último error', async () => {
    const primero = errorConNombre('UnknownError');
    const ultimo = errorConNombre('AbortError');
    const operacion = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(primero)
      .mockRejectedValueOnce(ultimo);

    await expect(
      conReintentos(operacion, { intentos: 2, dormir: async () => undefined }),
    ).rejects.toBe(ultimo);

    expect(operacion).toHaveBeenCalledTimes(2);
  });

  test('el backoff respeta el tope', async () => {
    const operacion = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(errorConNombre('UnknownError'))
      .mockRejectedValueOnce(errorConNombre('UnknownError'))
      .mockResolvedValueOnce('ok');
    const dormir = vi.fn<(ms: number) => Promise<void>>(async () => undefined);

    await expect(
      conReintentos(operacion, {
        intentos: 3,
        baseMs: 10,
        maxMs: 10,
        aleatorio: () => 0.5,
        dormir,
      }),
    ).resolves.toBe('ok');

    expect(dormir.mock.calls.map(([ms]) => ms)).toEqual([5, 5]);
  });

  test('clasifica los errores permanentes y los transitorios', () => {
    expect(esErrorTransitorio(errorConNombre('UnknownError'))).toBe(true);
    expect(esErrorTransitorio(errorConNombre('AbortError'))).toBe(true);
    expect(esErrorTransitorio(new Error('sin nombre'))).toBe(true);
    expect(esErrorTransitorio(errorConNombre('DataCloneError'))).toBe(false);
    expect(esErrorTransitorio(errorConNombre('QuotaExceededError'))).toBe(false);
  });
});

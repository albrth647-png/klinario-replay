import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { setMeta } from '../src/data/db';
import {
  CLAVE_ATRIBUCION,
  CLAVE_PENDIENTE,
  atribuirDesdeEnlace,
  leerAtribucion,
  olvidarAtribucion,
} from '../src/referidos/atribucion.ts';

const AHORA = 1_800_000_000;
const CODIGO = 'KL-BXV1YM-N';
const OTRO = 'KL-7F3A2C-D';

function crearAlmacen(): Storage {
  const datos = new Map<string, string>();
  return {
    get length() {
      return datos.size;
    },
    clear: () => datos.clear(),
    getItem: (clave) => datos.get(clave) ?? null,
    key: (indice) => [...datos.keys()][indice] ?? null,
    removeItem: (clave) => {
      datos.delete(clave);
    },
    setItem: (clave, valor) => {
      datos.set(clave, String(valor));
    },
  };
}

let almacen: Storage;

beforeEach(() => {
  almacen = crearAlmacen();
  vi.stubGlobal('localStorage', almacen);
});

afterEach(async () => {
  await olvidarAtribucion();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function transitorio(): Error {
  return Object.assign(new Error('transitorio'), { name: 'UnknownError' });
}

function permanente(): Error {
  return Object.assign(new Error('permanente'), { name: 'DataCloneError' });
}

function fallarGet(veces: number, error: () => Error): { llamadas: () => number } {
  const original = IDBObjectStore.prototype.get;
  let restantes = veces;
  let llamadas = 0;

  vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (
    this: IDBObjectStore,
    key,
  ) {
    llamadas += 1;
    if (restantes > 0) {
      restantes -= 1;
      throw error();
    }
    return original.call(this, key);
  });

  return { llamadas: () => llamadas };
}

describe('atribución con reintentos y outbox local', () => {
  test('reintenta un fallo transitorio y confirma la atribución', async () => {
    const spy = fallarGet(1, transitorio);

    const r = await atribuirDesdeEnlace(`https://x.app/?ref=${CODIGO}`, AHORA, {
      intentos: 3,
      dormir: async () => undefined,
    });

    expect(r?.codigo).toBe(CODIGO);
    expect(spy.llamadas()).toBe(2);
    expect(almacen.getItem(CLAVE_PENDIENTE)).toBeNull();
    expect((await leerAtribucion(AHORA))?.codigo).toBe(CODIGO);
  });

  test('un error permanente no se reintenta y deja la intención', async () => {
    const spy = fallarGet(Infinity, permanente);

    await expect(
      atribuirDesdeEnlace(`https://x.app/?ref=${CODIGO}`, AHORA, {
        intentos: 4,
        dormir: async () => undefined,
      }),
    ).rejects.toMatchObject({ name: 'DataCloneError' });

    expect(spy.llamadas()).toBe(1);
    expect(JSON.parse(almacen.getItem(CLAVE_PENDIENTE) ?? 'null')).toMatchObject({
      codigo: CODIGO,
      ts: AHORA,
    });
  });

  test('si se agotan los intentos, la intención se recupera después', async () => {
    const spy = fallarGet(Infinity, transitorio);

    await expect(
      atribuirDesdeEnlace(`https://x.app/?ref=${CODIGO}`, AHORA, {
        intentos: 2,
        dormir: async () => undefined,
      }),
    ).rejects.toThrow('transitorio');

    expect(spy.llamadas()).toBe(2);
    expect(JSON.parse(almacen.getItem(CLAVE_PENDIENTE) ?? 'null')).toMatchObject({
      codigo: CODIGO,
      ts: AHORA,
    });

    vi.restoreAllMocks();

    const leida = await leerAtribucion(AHORA + 1, {
      intentos: 2,
      dormir: async () => undefined,
    });
    expect(leida?.codigo).toBe(CODIGO);
    expect(almacen.getItem(CLAVE_PENDIENTE)).toBeNull();
    expect((await leerAtribucion(AHORA + 1))?.codigo).toBe(CODIGO);
  });

  test('una intención anterior gana a una escritura posterior', async () => {
    await setMeta(CLAVE_ATRIBUCION, { codigo: OTRO, ts: AHORA, via: 'enlace' });
    almacen.setItem(
      CLAVE_PENDIENTE,
      JSON.stringify({ codigo: CODIGO, ts: AHORA - 100, via: 'enlace' }),
    );

    const leida = await leerAtribucion(AHORA, {
      intentos: 2,
      dormir: async () => undefined,
    });

    expect(leida?.codigo).toBe(CODIGO);
    expect(almacen.getItem(CLAVE_PENDIENTE)).toBeNull();
    expect((await leerAtribucion(AHORA))?.codigo).toBe(CODIGO);
  });

  test('sin localStorage la atribución sigue funcionando', async () => {
    vi.stubGlobal('localStorage', undefined);

    const r = await atribuirDesdeEnlace(`https://x.app/?ref=${CODIGO}`, AHORA, {
      intentos: 2,
      dormir: async () => undefined,
    });

    expect(r?.codigo).toBe(CODIGO);
  });
});

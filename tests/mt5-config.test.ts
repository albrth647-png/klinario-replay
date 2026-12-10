import { beforeEach, describe, expect, test, vi } from 'vitest';

const memoria = new Map<string, string>();
vi.mock('../src/platform', () => ({
  secureStorage: {
    guardar: async (clave: string, valor: string) => {
      memoria.set(clave, valor);
    },
    leer: async (clave: string) => memoria.get(clave) ?? null,
    borrar: async (clave: string) => {
      memoria.delete(clave);
    },
  },
}));

import { Mt5DataSource } from '../src/data/sources/mt5';

describe('Mt5DataSource: credenciales fuera de localStorage (S5-1)', () => {
  beforeEach(() => {
    memoria.clear();
    const datos = new Map<string, string>();
    (globalThis as Record<string, unknown>).localStorage = {
      _datos: datos,
      getItem(k: string) {
        return datos.get(k) ?? null;
      },
      setItem(k: string, v: string) {
        datos.set(k, v);
      },
      removeItem(k: string) {
        datos.delete(k);
      },
    };
  });

  test('setConfig no deja el password en localStorage', async () => {
    const src = new Mt5DataSource({
      bridgeUrl: 'http://localhost:8080',
      server: 'Weltrade',
      login: '12345',
      password: 'secreta-123',
    });
    await src.setConfig({
      bridgeUrl: 'http://localhost:8080',
      server: 'Weltrade',
      login: '12345',
      password: 'secreta-123',
    });

    const ls = (globalThis as Record<string, unknown>).localStorage as {
      _datos: Map<string, string>;
    };
    const volcado = [...ls._datos.values()].join('\n');
    expect(volcado).not.toContain('secreta-123');
    expect(memoria.get('mt5:password')).toBe('secreta-123');
    expect(memoria.get('mt5:login')).toBe('12345');
  });

  test('una instancia nueva recupera login/password desde secureStorage', async () => {
    const a = new Mt5DataSource({
      bridgeUrl: 'http://localhost:8080',
      server: 'Weltrade',
      login: '999',
      password: 'clave-9',
    });
    await a.setConfig({
      bridgeUrl: 'http://localhost:8080',
      server: 'Weltrade',
      login: '999',
      password: 'clave-9',
    });

    const b = new Mt5DataSource();
    const cfg = await b.configCompleta();
    expect(cfg?.login).toBe('999');
    expect(cfg?.password).toBe('clave-9');
  });

  test('migra la config vieja de localStorage una sola vez y la borra', async () => {
    const ls = (globalThis as Record<string, unknown>).localStorage as {
      _datos: Map<string, string>;
    };
    ls._datos.set(
      'klinario_mt5_config',
      JSON.stringify({
        bridgeUrl: 'http://localhost:9999',
        server: 'Viejo',
        login: 'viejo1',
        password: 'vieja-clave',
      }),
    );

    const src = new Mt5DataSource();
    const cfg = await src.configCompleta();
    expect(cfg?.login).toBe('viejo1');
    expect(cfg?.password).toBe('vieja-clave');
    expect(cfg?.bridgeUrl).toBe('http://localhost:9999');
    expect(ls._datos.has('klinario_mt5_config')).toBe(false);
    expect(memoria.get('mt5:password')).toBe('vieja-clave');
  });

  test('clearConfig borra tambien las credenciales seguras', async () => {
    const src = new Mt5DataSource({
      bridgeUrl: 'http://localhost:8080',
      server: 'Weltrade',
      login: '1',
      password: 'p1',
    });
    await src.setConfig({
      bridgeUrl: 'http://localhost:8080',
      server: 'Weltrade',
      login: '1',
      password: 'p1',
    });
    await src.clearConfig();
    expect(memoria.has('mt5:password')).toBe(false);
    expect(memoria.has('mt5:login')).toBe(false);
    expect(await src.configCompleta()).toBeNull();
  });
});

import { afterEach, describe, expect, test, vi } from 'vitest';

const piezas = vi.hoisted(() => {
  const creadas: Record<string, Record<string, unknown>> = {};
  const deps: Record<string, () => Record<string, unknown>> = {};
  return {
    creadas,
    deps,
    iniciarIdioma: null as null | ReturnType<typeof vi.fn>,
    capturarRef: null as null | ReturnType<typeof vi.fn>,
    instalarTestApi: null as null | ReturnType<typeof vi.fn>,
    nodos: null as null | Record<string, unknown>,
  };
});

vi.mock('../src/i18n/t.ts', () => ({
  iniciarIdioma: (piezas.iniciarIdioma ??= vi.fn()),
}));

vi.mock('../src/features/referidos', () => ({
  crearReferidos: feature('referidos'),
  capturarRefDesdeUrl: (piezas.capturarRef ??= vi.fn(async () => undefined)),
}));

vi.mock('../src/app/dom', () => ({
  crearNodos: () => (piezas.nodos ??= { id: 'nodos' }),
}));

vi.mock('../src/app/test-api', () => ({
  instalarTestApi: (piezas.instalarTestApi ??= vi.fn()),
}));

vi.mock('../src/data/db', () => ({ listDatasets: vi.fn(async () => []) }));

function feature(nombre: string, extra: Record<string, unknown> = {}) {
  return (dep: () => Record<string, unknown>) => {
    const api = { montar: vi.fn(), ...extra };
    piezas.creadas[nombre] = api;
    piezas.deps[nombre] = dep;
    return api;
  };
}

vi.mock('../src/features/chart', () => ({
  crearChart: feature('chart', {
    widget: () => ({ id: 'widget' }),
    chart: () => ({ id: 'chart' }),
    paper: () => ({ id: 'paper' }),
    barras: () => [{ time: 1 }],
  }),
}));
vi.mock('../src/features/journal', () => ({ crearDiario: feature('journal') }));
vi.mock('../src/features/library', () => ({ crearBiblioteca: feature('library') }));
vi.mock('../src/features/suscripcion', () => ({ crearSuscripcion: feature('entitlement') }));
vi.mock('../src/features/auth', () => ({
  crearAuth: feature('auth', {
    estaRegistrado: vi.fn(async () => false),
    montar: vi.fn(),
  }),
}));
vi.mock('../src/features/shell', () => ({
  crearShell: feature('shell', { iniciar: vi.fn(async () => undefined) }),
}));
vi.mock('../src/features/sources', () => ({ crearFuentes: feature('sources') }));
vi.mock('../src/features/script', () => ({
  crearScript: feature('script', {
    abrir: vi.fn(),
    aplicar: vi.fn(),
    ejemplo: vi.fn(),
    limpiar: vi.fn(),
  }),
}));

import { createApp } from '../src/app/orchestrator';

describe('composition root', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    piezas.capturarRef?.mockResolvedValue(undefined);
    vi.clearAllMocks();
    for (const clave of Object.keys(piezas.creadas)) delete piezas.creadas[clave];
  });

  test('crea las nueve features, las monta y arranca el marco', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/?lang=en&e2e=1' });

    await createApp();

    expect(Object.keys(piezas.creadas).sort()).toEqual([
      'auth',
      'chart',
      'entitlement',
      'journal',
      'library',
      'referidos',
      'script',
      'shell',
      'sources',
    ]);
    for (const api of Object.values(piezas.creadas)) {
      expect((api as { montar: ReturnType<typeof vi.fn> }).montar).toHaveBeenCalledTimes(1);
    }
    expect(
      (piezas.creadas.shell as { iniciar: ReturnType<typeof vi.fn> }).iniciar,
    ).toHaveBeenCalledTimes(1);
    expect(piezas.iniciarIdioma).toHaveBeenCalledWith('http://localhost/?lang=en&e2e=1');
  });

  test('la captura del referido no bloquea el arranque y avisa si falla', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/?ref=ABC' });
    piezas.capturarRef!.mockRejectedValue(new Error('sin IndexedDB'));
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(createApp()).resolves.toBeUndefined();

    expect(piezas.capturarRef).toHaveBeenCalledWith(
      'http://localhost/?ref=ABC',
      expect.any(Number),
    );
    expect(aviso).toHaveBeenCalledWith(
      expect.stringContaining('código de referido para el checkout'),
      expect.any(Error),
    );
  });

  test('la API de prueba lee los objetos vivos del gráfico y del almacén', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' });
    await createApp();

    const leer = (piezas.instalarTestApi as ReturnType<typeof vi.fn>).mock.calls[0][0] as () => Record<
      string,
      unknown
    >;
    const api = leer();

    expect(api.widget).toEqual({ id: 'widget' });
    expect(api.chart).toEqual({ id: 'chart' });
    expect(api.paper).toEqual({ id: 'paper' });
    expect(api.bars).toEqual([{ time: 1 }]);
    expect(api.store).toBeDefined();
  });

  test('el contexto se pasa como función y ya está completo al usarse', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' });
    await createApp();

    for (const dep of Object.values(piezas.deps)) {
      const ctx = dep();
      expect(ctx.dom).toEqual({ id: 'nodos' });
      expect(ctx.bus).toBeDefined();
      expect(ctx.estado).toBeDefined();
      expect(ctx.store).toBeDefined();
      expect(ctx.chart).toBe(piezas.creadas.chart);
      expect(ctx.shell).toBe(piezas.creadas.shell);
      expect(ctx.entitlement).toBe(piezas.creadas.entitlement);
      expect(ctx.referidos).toBe(piezas.creadas.referidos);
      expect(ctx.auth).toBe(piezas.creadas.auth);
      expect(ctx.script).toBe(piezas.creadas.script);
    }
  });
});

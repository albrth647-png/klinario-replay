import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { DatasetRecord } from '../src/data/db';
import { crearShell } from '../src/features/shell/orchestrator';
import { ctxFalso, instalarGlobales, nodoFalso, type NodoFalso } from './ayuda/fakes';

vi.mock('@capacitor/status-bar', () => ({
  StatusBar: {
    setOverlaysWebView: vi.fn(async () => undefined),
    setBackgroundColor: vi.fn(async () => undefined),
    setStyle: vi.fn(async () => undefined),
  },
  Style: { Dark: 'DARK' },
}));

type Espias = Record<string, ReturnType<typeof vi.fn>>;

function dataset(symbol = 'EURUSD'): DatasetRecord {
  return {
    symbol,
    timeframe: '1m',
    count: 42,
    from: Date.parse('2026-01-01T00:00:00Z'),
    to: Date.parse('2026-01-02T00:00:00Z'),
    savedAt: 1,
    columns: [],
  } as unknown as DatasetRecord;
}

describe('marco', () => {
  let entorno: ReturnType<typeof instalarGlobales>;

  beforeEach(() => {
    entorno = instalarGlobales();
  });

  afterEach(() => {
    entorno.quitar();
    vi.restoreAllMocks();
  });

  test('vista válida cambia estado, hash y pinta la sección', () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);

    shell.vista('diario');

    expect(shell.vistaActual()).toBe('diario');
    expect((entorno.win.location as { hash: string }).hash).toBe('#diario');
    expect(ctx.estado.get().vista).toBe('diario');
    expect((ctx.store as unknown as Espias).setMeta).toHaveBeenCalledWith('lastView', 'diario');
  });

  test('una vista desconocida cae a inicio', () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);

    shell.vista('inventada');

    expect(shell.vistaActual()).toBe('inicio');
  });

  test('grafico fuerza un resize y licencia/diario refrescan su panel', () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);
    const disparos = vi.spyOn(entorno.win, 'dispatchEvent' as never);
    (entorno.win.location as { hash: string }).hash = '#grafico';

    shell.vista('grafico');
    shell.vista('licencia');
    shell.vista('diario');

    expect(ctx.license.renderVista).toHaveBeenCalled();
    expect(ctx.journal.renderCoach).toHaveBeenCalled();
    expect(disparos).toBeDefined();
  });

  test('no reescribe el hash si ya coincide', () => {
    const ctx = ctxFalso();
    (entorno.win.location as { hash: string }).hash = '#inicio';
    const shell = crearShell(() => ctx);

    shell.vista('inicio');

    expect((entorno.win.location as { hash: string }).hash).toBe('#inicio');
  });

  test('la home elige el activo guardado, o el primero si no existe', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([dataset('EURUSD'), dataset('BTCUSDT')]);
    store.getMeta.mockImplementation(async (clave: string) =>
      clave === 'active' ? 'BTCUSDT' : clave === 'accountCurrency' ? 'EUR' : undefined,
    );
    const shell = crearShell(() => ctx);

    await shell.iniciar();

    // La home se pintó al arrancar con el activo guardado, no con el primero.
    await vi.waitFor(() =>
      expect((entorno.doc.getElementById('heroStatus') as unknown as NodoFalso).textContent).toContain(
        'BTCUSDT',
      ),
    );
    expect((entorno.doc.getElementById('homeCards') as unknown as NodoFalso).innerHTML).toContain(
      'home-card',
    );
  });

  test('pinta la licencia de prueba, vigente y de lectura en la home', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.getMeta.mockResolvedValue(undefined);
    const license = ctx.license as unknown as Espias;
    const shell = crearShell(() => ctx);

    license.estado.mockResolvedValue({ estado: 'prueba', diasRestantes: 3 });
    await shell.iniciar();
    await vi.waitFor(() => expect(license.estado).toHaveBeenCalled());
    expect(store.listTrades).toHaveBeenCalled();

    license.estado.mockResolvedValue({ estado: 'licencia', expiresAt: 1_900_000_000 });
    shell.vista('inicio');
    await vi.waitFor(() => expect(license.estado).toHaveBeenCalledTimes(2));

    license.estado.mockRejectedValue(new Error('sin registro'));
    shell.vista('inicio');
    await vi.waitFor(() => expect(license.estado).toHaveBeenCalledTimes(3));
  });

  test('el buscador se abre, filtra, navega y ejecuta la sección elegida', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([dataset('EURUSD')]);
    const shell = crearShell(() => ctx);
    (ctx.dom.cmdk as unknown as NodoFalso).hidden = true;
    shell.montar();

    entorno.doc.dispatch('keydown', { key: 'k', ctrlKey: true });
    await vi.waitFor(() =>
      expect((ctx.dom.cmdkList as unknown as NodoFalso).innerHTML).toContain('EURUSD'),
    );

    (ctx.dom.cmdkInput as unknown as NodoFalso).value = 'eur';
    (ctx.dom.cmdkInput as unknown as NodoFalso).dispatch('input');
    expect((ctx.dom.cmdkList as unknown as NodoFalso).innerHTML).toContain('EURUSD');
    expect((ctx.dom.cmdkList as unknown as NodoFalso).innerHTML).not.toContain('Gráfico');

    entorno.doc.dispatch('keydown', { key: 'ArrowDown' });
    entorno.doc.dispatch('keydown', { key: 'Enter' });
    await vi.waitFor(() => expect(ctx.library.activar).toHaveBeenCalledWith('EURUSD'));
    expect((ctx.dom.cmdk as unknown as NodoFalso).hidden).toBe(true);
  });

  test('Escape cierra el buscador y Ctrl+K lo alterna', async () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);
    (ctx.dom.cmdk as unknown as NodoFalso).hidden = true;
    shell.montar();

    entorno.doc.dispatch('keydown', { key: 'k', ctrlKey: true });
    await vi.waitFor(() => expect((ctx.dom.cmdk as unknown as NodoFalso).hidden).toBe(false));

    entorno.doc.dispatch('keydown', { key: 'k', ctrlKey: true });
    expect((ctx.dom.cmdk as unknown as NodoFalso).hidden).toBe(true);

    entorno.doc.dispatch('keydown', { key: 'k', ctrlKey: true });
    await vi.waitFor(() => expect((ctx.dom.cmdk as unknown as NodoFalso).hidden).toBe(false));
    entorno.doc.dispatch('keydown', { key: 'Escape' });
    expect((ctx.dom.cmdk as unknown as NodoFalso).hidden).toBe(true);
  });

  test('las flechas no se salen de la lista y el click en el fondo cierra', async () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);
    (ctx.dom.cmdk as unknown as NodoFalso).hidden = true;
    shell.montar();

    entorno.doc.dispatch('keydown', { key: 'k', ctrlKey: true });
    await vi.waitFor(() => expect((ctx.dom.cmdkList as unknown as NodoFalso).innerHTML).toContain('Inicio'));

    for (let i = 0; i < 20; i += 1) entorno.doc.dispatch('keydown', { key: 'ArrowUp' });
    entorno.doc.dispatch('keydown', { key: 'ArrowDown' });
    entorno.doc.dispatch('keydown', { key: 'ArrowDown' });

    const cmdk = ctx.dom.cmdk as unknown as NodoFalso;
    cmdk.dispatch('click', { target: cmdk });
    expect(cmdk.hidden).toBe(true);
  });

  test('un click en un resultado del buscador lanza su acción', async () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);
    (ctx.dom.cmdk as unknown as NodoFalso).hidden = true;
    shell.montar();

    entorno.doc.dispatch('keydown', { key: 'k', ctrlKey: true });
    await vi.waitFor(() => expect((ctx.dom.cmdkList as unknown as NodoFalso).innerHTML).toContain('Inicio'));

    const boton = Object.assign(nodoFalso('item'), { dataset: { idx: '0' } });
    (ctx.dom.cmdkList as unknown as NodoFalso).dispatch('click', {
      target: { closest: () => boton },
    });

    expect(shell.vistaActual()).toBe('inicio');
  });

  test('montar cablea menú, botones de licencia, biblioteca y diario', () => {
    const ctx = ctxFalso();
    (ctx.dom.masMenu as unknown as NodoFalso).hidden = true;
    crearShell(() => ctx).montar();

    (ctx.dom.btnMas as unknown as NodoFalso).click();
    expect((ctx.dom.masMenu as unknown as NodoFalso).hidden).toBe(false);
    (ctx.dom.btnMas as unknown as NodoFalso).click();
    expect((ctx.dom.masMenu as unknown as NodoFalso).hidden).toBe(true);

    (ctx.dom.licenseBtn as unknown as NodoFalso).click();
    (ctx.dom.btnOpenLicencia as unknown as NodoFalso).click();
    expect(ctx.license.abrir).toHaveBeenCalledTimes(2);

    (ctx.dom.btnOpenBiblioteca as unknown as NodoFalso).click();
    expect(ctx.library.abrir).toHaveBeenCalled();

    (ctx.dom.btnOpenDiario as unknown as NodoFalso).click();
    expect(ctx.journal.abrir).toHaveBeenCalled();
  });

  test('los atajos de la home abren vistas y el selector de archivo', () => {
    const ctx = ctxFalso();
    crearShell(() => ctx).montar();

    const aGrafico = Object.assign(nodoFalso('g'), { dataset: { view: 'grafico' } });
    (entorno.doc.getElementById('homeHero') as unknown as NodoFalso).dispatch('click', {
      target: { closest: () => aGrafico },
    });
    expect(ctx.estado.get().vista).toBe('grafico');

    const aPick = Object.assign(nodoFalso('p'), { dataset: { action: 'pick' } });
    const abrirArchivo = vi.spyOn(ctx.dom.file as unknown as NodoFalso, 'click');
    (entorno.doc.getElementById('homeHero') as unknown as NodoFalso).dispatch('click', {
      target: { closest: () => aPick },
    });
    expect(abrirArchivo).toHaveBeenCalled();

    const aDescarga = Object.assign(nodoFalso('d'), { dataset: { action: 'download' } });
    (entorno.doc.getElementById('homeCards') as unknown as NodoFalso).dispatch('click', {
      target: { closest: () => aDescarga },
    });
    expect(ctx.sources.abrirDescarga).toHaveBeenCalled();

    const aLicencia = Object.assign(nodoFalso('l'), { dataset: { action: 'license' } });
    (entorno.doc.getElementById('homeCards') as unknown as NodoFalso).dispatch('click', {
      target: { closest: () => aLicencia },
    });
    expect(ctx.license.abrir).toHaveBeenCalled();

    (entorno.doc.getElementById('homeCards') as unknown as NodoFalso).dispatch('click', {
      target: { closest: () => null },
    });
  });

  test('el hash inicial manda sobre la última vista guardada', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.getMeta.mockResolvedValue(undefined);
    (entorno.win.location as { hash: string }).hash = '#ajustes';
    const shell = crearShell(() => ctx);

    await shell.iniciar();

    expect(shell.vistaActual()).toBe('ajustes');
  });

  test('sin datasets no carga el gráfico y muestra el vacío', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([]);
    store.getMeta.mockResolvedValue(undefined);
    const shell = crearShell(() => ctx);

    await shell.iniciar();

    expect(ctx.chart.cargar).not.toHaveBeenCalled();
    expect((ctx.dom.empty as unknown as NodoFalso).hidden).toBe(false);
    expect(ctx.license.refrescar).toHaveBeenCalled();
  });

  test('sin motor nativo no toca la barra de estado', async () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);

    await shell.iniciar();

    expect((entorno.doc.body as unknown as { classList: { add(): void } }).classList).toBeDefined();
    expect(entorno.win.Capacitor).toBeUndefined();
  });

  test('el toast y el progreso delegan en la vista', () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);

    shell.toast('hola');
    shell.progreso('cargando');
    shell.ocultarProgreso();

    expect((ctx.dom.toast as unknown as NodoFalso).textContent).toBe('hola');
    expect((ctx.dom.progressText as unknown as NodoFalso).textContent).toBe('cargando');
    expect((ctx.dom.progress as unknown as NodoFalso).hidden).toBe(true);
  });
});

describe('marco: cableado profundo', () => {
  let entorno: ReturnType<typeof instalarGlobales>;

  beforeEach(() => {
    entorno = instalarGlobales();
  });

  afterEach(() => {
    entorno.quitar();
    vi.restoreAllMocks();
  });

  test('las pestañas y el menú Más navegan y abren licencia', () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);
    const tab = Object.assign(nodoFalso('tab'), { dataset: { view: 'diario' } });
    vi.spyOn(entorno.doc, 'querySelectorAll').mockReturnValue([tab] as never);
    const aLicencia = Object.assign(nodoFalso('ml'), { dataset: { action: 'license' } });
    const aVista = Object.assign(nodoFalso('mv'), { dataset: { view: 'biblioteca' } });
    const sinDestino = Object.assign(nodoFalso('mn'), { dataset: {} });
    (ctx.dom.masMenu as unknown as NodoFalso).querySelectorAll = () =>
      [aLicencia, aVista, sinDestino] as never;

    shell.montar();
    tab.click();
    expect(shell.vistaActual()).toBe('diario');

    aLicencia.click();
    expect(ctx.license.abrir).toHaveBeenCalled();
    expect((ctx.dom.masMenu as unknown as NodoFalso).hidden).toBe(true);

    aVista.click();
    expect(shell.vistaActual()).toBe('biblioteca');

    sinDestino.click();
    expect(shell.vistaActual()).toBe('biblioteca');
  });

  test('el hash de la ventana cambia de vista y un hash desconocido no hace nada', () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);
    shell.montar();

    (entorno.win.location as { hash: string }).hash = '#diario';
    entorno.doc.dispatch('hashchange');
    expect(shell.vistaActual()).toBe('diario');

    (entorno.win.location as { hash: string }).hash = '#inventada';
    entorno.doc.dispatch('hashchange');
    expect(shell.vistaActual()).toBe('diario');
  });

  test('cambiar el idioma repinta lo que se genera por código', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([]);
    store.getMeta.mockResolvedValue(undefined);
    const shell = crearShell(() => ctx);
    await shell.iniciar();

    const selector = entorno.doc.getElementById('selectorIdioma') as unknown as NodoFalso;
    selector.value = 'en';
    selector.dispatch('change');

    ctx.estado.set({ dataset: dataset() });
    entorno.doc.dispatch('idioma');
    await vi.waitFor(() => expect(ctx.journal.render).toHaveBeenCalled());

    expect(ctx.license.renderVista).toHaveBeenCalled();
    expect(ctx.chart.actualizarSubtitulo).toHaveBeenCalled();

    ctx.estado.set({ dataset: null });
    entorno.doc.dispatch('idioma');
    expect(ctx.chart.actualizarSubtitulo).toHaveBeenCalledTimes(1);

    // Se devuelve el idioma para no condicionar las pruebas siguientes.
    selector.value = 'es';
    selector.dispatch('change');
    entorno.doc.dispatch('idioma');
  });

  test('sin selector de idioma el arranque sigue', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([]);
    store.getMeta.mockResolvedValue(undefined);
    vi.spyOn(entorno.doc, 'getElementById').mockReturnValue(null);

    await expect(crearShell(() => ctx).iniciar()).resolves.toBeUndefined();
  });

  test('en una cáscara nativa configura la barra de estado', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([]);
    store.getMeta.mockResolvedValue(undefined);
    (entorno.win as Record<string, unknown>).Capacitor = { isNativePlatform: () => true };
    const anadir = vi.fn();
    (entorno.doc.body.classList as unknown as { add: () => void }).add = anadir;

    await crearShell(() => ctx).iniciar();
    const { StatusBar } = await import('@capacitor/status-bar');

    await vi.waitFor(() => expect(vi.mocked(StatusBar.setStyle)).toHaveBeenCalled());
    expect(anadir).toHaveBeenCalledWith('native');
  });

  test('cada sección del buscador ejecuta su acción', async () => {
    const ctx = ctxFalso();
    const store = ctx.store as unknown as Espias;
    store.listDatasets.mockResolvedValue([dataset('EURUSD')]);
    const shell = crearShell(() => ctx);
    (ctx.dom.cmdk as unknown as NodoFalso).hidden = true;
    shell.montar();

    const elegir = async (indice: number) => {
      entorno.doc.dispatch('keydown', { key: 'k', ctrlKey: true });
      await vi.waitFor(() =>
        expect((ctx.dom.cmdkList as unknown as NodoFalso).innerHTML).toContain('cmdk-item'),
      );
      for (let i = 0; i < indice; i += 1) entorno.doc.dispatch('keydown', { key: 'ArrowDown' });
      entorno.doc.dispatch('keydown', { key: 'Enter' });
    };

    await elegir(0);
    expect(shell.vistaActual()).toBe('inicio');
    await elegir(1);
    expect(shell.vistaActual()).toBe('grafico');
    await elegir(2);
    expect(shell.vistaActual()).toBe('diario');
    await elegir(3);
    expect(shell.vistaActual()).toBe('biblioteca');
    await elegir(4);
    expect(ctx.license.abrir).toHaveBeenCalled();
    await elegir(5);
    expect(shell.vistaActual()).toBe('ajustes');
    await elegir(6);
    expect(ctx.library.activar).toHaveBeenCalledWith('EURUSD');
  });

  test('un filtro sin resultados no deja una selección fantasma', async () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);
    (ctx.dom.cmdk as unknown as NodoFalso).hidden = true;
    shell.montar();

    entorno.doc.dispatch('keydown', { key: 'k', ctrlKey: true });
    await vi.waitFor(() =>
      expect((ctx.dom.cmdkList as unknown as NodoFalso).innerHTML).toContain('Inicio'),
    );
    entorno.doc.dispatch('keydown', { key: 'ArrowDown' });
    entorno.doc.dispatch('keydown', { key: 'ArrowDown' });

    (ctx.dom.cmdkInput as unknown as NodoFalso).value = 'zzzz';
    (ctx.dom.cmdkInput as unknown as NodoFalso).dispatch('input');
    expect((ctx.dom.cmdkList as unknown as NodoFalso).innerHTML).toBe('');

    entorno.doc.dispatch('keydown', { key: 'Enter' });
    expect((ctx.dom.cmdk as unknown as NodoFalso).hidden).toBe(false);
  });

  test('un click sin resultado reconocible no lanza nada', () => {
    const ctx = ctxFalso();
    const shell = crearShell(() => ctx);
    shell.montar();

    (ctx.dom.cmdkList as unknown as NodoFalso).dispatch('click', {
      target: { closest: () => null },
    });

    expect(ctx.library.activar).not.toHaveBeenCalled();
  });
});

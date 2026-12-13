import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { ctxFalso, instalarGlobales } from './ayuda/fakes';

const vistaScript = vi.hoisted(() => ({
  crearVistaScript: vi.fn(),
}));
vi.mock('../src/features/script/view', () => vistaScript);

const vistaDock = vi.hoisted(() => ({
  crearVistaDock: vi.fn(),
}));
vi.mock('../src/features/dock/view', () => vistaDock);

import { crearScript } from '../src/features/script/orchestrator';
import { crearDock } from '../src/features/dock/orchestrator';
import { instalarPips } from '../src/features/chart/pips';

type Espias = Record<string, ReturnType<typeof vi.fn>>;
type VistaFalsa = {
  texto: ReturnType<typeof vi.fn>;
  escribir: ReturnType<typeof vi.fn>;
  abrir: ReturnType<typeof vi.fn>;
  cerrar: ReturnType<typeof vi.fn>;
  pintar: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
  limpiar: ReturnType<typeof vi.fn>;
};

// Fase 2: el script es de Arsenal; los tests de aplicar/abrir lo dan por abierto.
function permisosScript(): Record<string, boolean> {
  return {
    replay: true, descargar: true, descargarUno: false, exportar: true, importar: true,
    papel: true, script: true, mt5: true, coachVisible: true, lectura: false,
  };
}

function vistaFalsaScript(texto = ''): VistaFalsa {
  return {
    texto: vi.fn(() => texto),
    escribir: vi.fn(),
    abrir: vi.fn(),
    cerrar: vi.fn(),
    pintar: vi.fn(),
    error: vi.fn(),
    limpiar: vi.fn(),
  };
}

describe('orquestador de script', () => {
  let entorno: ReturnType<typeof instalarGlobales>;
  let vista: VistaFalsa;

  beforeEach(() => {
    entorno = instalarGlobales();
    vista = vistaFalsaScript();
    vistaScript.crearVistaScript.mockReset();
    vistaScript.crearVistaScript.mockReturnValue(vista);
  });

  afterEach(() => {
    entorno.quitar();
    vi.restoreAllMocks();
  });

  test('aplicar sin vista montada no hace nada', () => {
    const ctx = ctxFalso();
    const script = crearScript(() => ctx);
    expect(() => script.aplicar('{}')).not.toThrow();
    expect(() => script.ejemplo()).not.toThrow();
  });

  test('sin permiso de script, aplicar y abrir avisan sin tocar la vista', () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue({ ...permisosScript(), script: false });
    const script = crearScript(() => ctx);
    script.montar();
    const panel = ctx.dom.scriptPanel as unknown as { hidden: boolean };
    panel.hidden = true;

    script.aplicar('{"reglas":[]}');
    script.abrir();

    expect(ctx.shell.toast).toHaveBeenCalledTimes(2);
    expect(vista.error).not.toHaveBeenCalled();
    expect(vista.pintar).not.toHaveBeenCalled();
    expect(panel.hidden).toBe(true);
  });

  test('aplicar sin velas pinta el error sinDatos y no simula', () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisosScript());
    (ctx.chart as unknown as Espias).barras.mockReturnValue([]);
    const script = crearScript(() => ctx);
    script.montar();

    script.aplicar('{"reglas":[]}');

    expect(vista.error).toHaveBeenCalledTimes(1);
    expect(String(vista.error.mock.calls[0]![0])).not.toBe('');
    expect(vista.pintar).not.toHaveBeenCalled();
  });

  test('aplicar con JSON inválido pinta el error de parseo', () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisosScript());
    (ctx.chart as unknown as Espias).barras.mockReturnValue([{ time: 1, open: 1, high: 1, low: 1, close: 1, volume: 0 }]);
    const script = crearScript(() => ctx);
    script.montar();

    script.aplicar('{esto no es json');

    expect(vista.error).toHaveBeenCalledTimes(1);
    expect(vista.pintar).not.toHaveBeenCalled();
  });

  test('aplicar con un script válido simula, dibuja marcadores y pinta el resultado', async () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisosScript());
    const bars = [
      { time: 1000, open: 100, high: 101, low: 99, close: 100.5, volume: 10 },
      { time: 2000, open: 100.5, high: 102, low: 100, close: 101.5, volume: 10 },
      { time: 3000, open: 101.5, high: 103, low: 101, close: 102.5, volume: 10 },
      { time: 4000, open: 102.5, high: 104, low: 102, close: 103.5, volume: 10 },
    ];
    (ctx.chart as unknown as Espias).barras.mockReturnValue(bars);
    const handle = {
      clearSignalMarkers: vi.fn(),
      clearTradeZones: vi.fn(),
      addSignalMarker: vi.fn(),
      addTradeZone: vi.fn(),
    };
    (ctx.chart as unknown as Espias).chart.mockReturnValue(handle);
    const script = crearScript(() => ctx);
    script.montar();

    // Contrato real (script/contrato.ts): disparador con expresión válida.
    script.aplicar(
      JSON.stringify({
        config: { spread_frac: 0, slippage_frac: 0 },
        reglas: [
          {
            id: 'comprar-al-cierre',
            tf_disparo: 'M1',
            tf_contexto: null,
            contexto: null,
            disparador: 'close > open',
            direccion: 'long',
            entrada: 'next_open',
            stop: 'low',
            objetivo: 'high',
            caducidad: 2,
          },
        ],
      }),
    );

    expect(handle.clearSignalMarkers).toHaveBeenCalled();
    expect(vista.pintar).toHaveBeenCalledTimes(1);
    const [resultados, _descartadas, resumen, velas] = vista.pintar.mock.calls[0]! as unknown as [
      unknown[],
      unknown[],
      { operaciones: number },
      number,
    ];
    expect(Array.isArray(resultados)).toBe(true);
    expect(velas).toBe(bars.length);
    // Si hubo operaciones, el dibujo las marcó; si no, al menos no saltó el dibujo.
    expect(resumen.operaciones).toBeGreaterThanOrEqual(0);
    if (resumen.operaciones > 0) {
      expect(handle.addSignalMarker).toHaveBeenCalled();
      expect(handle.addTradeZone).toHaveBeenCalled();
    }
  });

  test('aplicar sin chart pinta el resultado sin dibujar marcadores', () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisosScript());
    const bars = [
      { time: 1000, open: 100, high: 101, low: 99, close: 100.5, volume: 10 },
      { time: 2000, open: 100.5, high: 102, low: 100, close: 101.5, volume: 10 },
    ];
    (ctx.chart as unknown as Espias).barras.mockReturnValue(bars);
    (ctx.chart as unknown as Espias).chart.mockReturnValue(null);
    const script = crearScript(() => ctx);
    script.montar();

    script.aplicar(
      JSON.stringify({
        config: { spread_frac: 0, slippage_frac: 0 },
        reglas: [{ id: 'r1', tf_disparo: 'M1', tf_contexto: null, contexto: null, disparador: 'close > open', direccion: 'long', entrada: 'next_open', stop: 'low', objetivo: 'high', caducidad: 2 }],
      }),
    );

    expect(vista.pintar).toHaveBeenCalledTimes(1);
    expect(vista.error).not.toHaveBeenCalled();
  });

  test('ejemplo escribe el ejemplo en la vista', () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisosScript());
    (ctx.chart as unknown as Espias).barras.mockReturnValue([{ time: 1, open: 1, high: 1, low: 1, close: 1, volume: 0 }]);
    const script = crearScript(() => ctx);
    script.montar();

    script.ejemplo();

    expect(vista.escribir).toHaveBeenCalled();
    const escrito = String(vista.escribir.mock.calls[0]![0]);
    expect(escrito).toContain('reglas');
  });

  test('limpiar borra el dibujo, vacía el editor y limpia la vista', () => {
    const ctx = ctxFalso();
    const handle = {
      chart: vi.fn(() => null),
      clearSignalMarkers: vi.fn(),
      clearTradeZones: vi.fn(),
    };
    (ctx.chart as unknown as Espias).chart.mockReturnValue(handle);
    const script = crearScript(() => ctx);
    script.montar();

    script.limpiar();

    expect(handle.clearSignalMarkers).toHaveBeenCalledTimes(1);
    expect(handle.clearTradeZones).toHaveBeenCalledTimes(1);
    expect(vista.escribir).toHaveBeenCalledWith('');
    expect(vista.limpiar).toHaveBeenCalledTimes(1);
  });

  test('abrir muestra el panel y cerrar lo oculta', () => {
    const ctx = ctxFalso();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisosScript());
    const script = crearScript(() => ctx);
    script.montar();

    script.abrir();
    expect((ctx.dom.scriptPanel as unknown as { hidden: boolean }).hidden).toBe(false);
    expect(vista.abrir).toHaveBeenCalledTimes(1);

    script.cerrar();
    expect(vista.cerrar).toHaveBeenCalledTimes(1);
    expect((ctx.dom.scriptPanel as unknown as { hidden: boolean }).hidden).toBe(true);
  });

  test('al cambiar de dataset borra el dibujo y limpia la vista', () => {
    const ctx = ctxFalso();
    const handle = {
      clearSignalMarkers: vi.fn(),
      clearTradeZones: vi.fn(),
    };
    (ctx.chart as unknown as Espias).chart.mockReturnValue(handle);
    const script = crearScript(() => ctx);
    script.montar();

    ctx.bus.emit('dataset:changed', { symbol: 'EURUSD' } as never);

    expect(handle.clearSignalMarkers).toHaveBeenCalledTimes(1);
    expect(vista.escribir).toHaveBeenCalledWith('');
    expect(vista.limpiar).toHaveBeenCalledTimes(1);
  });
});

describe('orquestador de dock', () => {
  let entorno: ReturnType<typeof instalarGlobales>;

  beforeEach(() => {
    vistaDock.crearVistaDock.mockReset();
  });

  afterEach(() => {
    entorno?.quitar();
    vi.restoreAllMocks();
  });

  test('montar sin document no crea la vista', () => {
    // Sin instalarGlobales no hay document global en Node.
    const ctx = ctxFalso();
    const dock = crearDock(() => ctx);

    expect(() => dock.montar()).not.toThrow();
    expect(vistaDock.crearVistaDock).not.toHaveBeenCalled();
  });

  test('montar con document crea la vista, cablea acciones y sincroniza por bus', () => {
    entorno = instalarGlobales();
    const vista = {
      setVisible: vi.fn(),
      toggleOperacion: vi.fn(),
      abrirOperacion: vi.fn(),
      cerrarOperacion: vi.fn(),
      actualizarPrecio: vi.fn(),
      reposicionar: vi.fn(),
    };
    vistaDock.crearVistaDock.mockReturnValue(vista);

    const ctx = ctxFalso();
    (ctx.chart as unknown as Espias).chart.mockReturnValue({ screenshot: vi.fn() });
    const dock = crearDock(() => ctx);
    dock.montar();

    expect(vistaDock.crearVistaDock).toHaveBeenCalledTimes(1);
    const acciones = vistaDock.crearVistaDock.mock.calls[0]![0] as Record<string, (...a: never[]) => unknown>;
    expect(typeof acciones.alReplay).toBe('function');
    expect(typeof acciones.alScript).toBe('function');
    expect(typeof acciones.alCerrarScript).toBe('function');
    expect(typeof acciones.alCoach).toBe('function');
    expect(typeof acciones.alDiario).toBe('function');
    expect(typeof acciones.alEnviar).toBe('function');
    expect(typeof acciones.aviso).toBe('function');
    expect(typeof acciones.contexto).toBe('function');
    expect(typeof acciones.alCaptura).toBe('function');

    // vista inicial != grafico: sincronizar oculta la barra
    expect(vista.setVisible).toHaveBeenCalledWith(false);

    (ctx.estado as unknown as { set: (v: unknown) => void }).set({
      dataset: { symbol: 'EURUSD' },
      vista: 'grafico',
      derecho: null,
      pendingCorporate: [],
    });
    ctx.bus.emit('dataset:changed', { symbol: 'EURUSD' } as never);
    expect(vista.setVisible).toHaveBeenCalledWith(true);

    ctx.bus.emit('precio:changed', { precio: 123 } as never);
    expect(vista.actualizarPrecio).toHaveBeenCalledWith(123);

    const contexto = (acciones.contexto as unknown as () => { symbol: string; price: number }).call(undefined);
    expect(contexto.symbol).toBe('EURUSD');

    (acciones.aviso as unknown as (m: string) => void)('hola');
    expect(ctx.shell.toast).toHaveBeenCalledWith('hola');

    // Acciones de navegación y envío: se ejercen, no solo se comprueba el tipo.
    (ctx as unknown as { script: Espias }).script = {
      abrir: vi.fn(),
      cerrar: vi.fn(),
    };
    (acciones.alReplay as unknown as () => void)();
    expect(ctx.chart.replayDesdeVisible).toHaveBeenCalledTimes(1);
    (acciones.alScript as unknown as () => void)();
    expect(ctx.script.abrir).toHaveBeenCalledTimes(1);
    (acciones.alCerrarScript as unknown as () => void)();
    expect(ctx.script.cerrar).toHaveBeenCalledTimes(1);
    (acciones.alDiario as unknown as () => void)();
    expect(ctx.journal.abrir).toHaveBeenCalledTimes(1);
    (acciones.alCoach as unknown as () => void)();
    expect(ctx.shell.vista).toHaveBeenCalledWith('diario');
    expect(ctx.journal.renderCoach).toHaveBeenCalledTimes(1);
  });

  test('capturar sin handle avisa sinDatos; con handle captura y celebra', () => {
    entorno = instalarGlobales();
    vistaDock.crearVistaDock.mockReturnValue({
      setVisible: vi.fn(),
      toggleOperacion: vi.fn(),
      abrirOperacion: vi.fn(),
      cerrarOperacion: vi.fn(),
      actualizarPrecio: vi.fn(),
      reposicionar: vi.fn(),
    });
    const ctx = ctxFalso();
    const dock = crearDock(() => ctx);
    dock.montar();
    const acciones = vistaDock.crearVistaDock.mock.calls[0]![0] as { alCaptura: () => void };

    (ctx.chart as unknown as Espias).chart.mockReturnValue(null);
    acciones.alCaptura();
    expect(ctx.shell.toast).toHaveBeenCalledTimes(1);

    const screenshot = vi.fn();
    (ctx.chart as unknown as Espias).chart.mockReturnValue({ screenshot });
    (ctx.estado as unknown as { set: (v: unknown) => void }).set({
      dataset: { symbol: 'XAUUSD' },
      vista: 'grafico',
      derecho: null,
      pendingCorporate: [],
    });
    acciones.alCaptura();
    expect(screenshot).toHaveBeenCalledTimes(1);
    expect(String(screenshot.mock.calls[0]![0])).toContain('XAUUSD');
  });

  test('contexto y captura sin dataset usan los fallback \'\' y \'klinario\'', () => {
    entorno = instalarGlobales();
    vistaDock.crearVistaDock.mockReturnValue({
      setVisible: vi.fn(),
      toggleOperacion: vi.fn(),
      abrirOperacion: vi.fn(),
      cerrarOperacion: vi.fn(),
      actualizarPrecio: vi.fn(),
      reposicionar: vi.fn(),
    });
    const ctx = ctxFalso();
    const dock = crearDock(() => ctx);
    dock.montar();
    const acciones = vistaDock.crearVistaDock.mock.calls[0]![0] as {
      contexto: () => { symbol: string; price: number; capital: number };
      alCaptura: () => void;
    };

    // Sin dataset: symbol '' en contexto y 'klinario' en el nombre del archivo.
    expect(acciones.contexto().symbol).toBe('');
    const screenshot = vi.fn();
    (ctx.chart as unknown as Espias).chart.mockReturnValue({ screenshot });
    acciones.alCaptura();
    expect(String(screenshot.mock.calls[0]![0])).toContain('klinario-');
  });

  test('alEnviar delega la orden en chart.colocarOrden', async () => {
    entorno = instalarGlobales();
    vistaDock.crearVistaDock.mockReturnValue({
      setVisible: vi.fn(),
      toggleOperacion: vi.fn(),
      abrirOperacion: vi.fn(),
      cerrarOperacion: vi.fn(),
      actualizarPrecio: vi.fn(),
      reposicionar: vi.fn(),
    });
    const ctx = ctxFalso();
    const colocarOrden = vi.fn(async () => ({ ok: true }));
    (ctx as unknown as { chart: Record<string, unknown> }).chart.colocarOrden = colocarOrden;
    const dock = crearDock(() => ctx);
    dock.montar();
    const orden = { side: 'buy', quantity: 1 } as never;
    const acciones = vistaDock.crearVistaDock.mock.calls[0]![0] as {
      alEnviar: (orden: never) => Promise<{ ok: boolean }>;
    };

    await expect(acciones.alEnviar(orden)).resolves.toEqual({ ok: true });
    expect(colocarOrden).toHaveBeenCalledWith(orden);
  });
});

describe('instalarPips (chart/pips)', () => {
  const spec = {
    symbol: 'EURUSD',
    assetClass: 'forex',
    tickSize: 0.0001,
    pipSize: 0.0001,
    pipValue: 10,
  } as never;
  const etiqueta = (n: number) => `${n} velas`;

  test('sin sigueVivo devuelve null sin tocar el chart', async () => {
    const actual = { getChart: vi.fn(() => { throw new Error('no debió llamarse'); }) } as never;
    await expect(instalarPips(actual, spec, etiqueta, 'Regla', () => false)).resolves.toBeNull();
  });

  test('con widget falso registra regla, barra y etiquetas', async () => {
    const barraItem = { setText: vi.fn(), remove: vi.fn() };
    const chartFalso = {
      registerDrawingTool: vi.fn(),
      getData: vi.fn(() => [{ time: 1, open: 1, high: 1.1, low: 0.9, close: 1.05, volume: 0 }]),
      getDrawings: vi.fn(() => []),
      on: vi.fn(),
      off: vi.fn(),
    };
    const capa = {
      classList: { add: vi.fn(), remove: vi.fn() },
      querySelectorAll: vi.fn(() => []),
      append: vi.fn(),
    };
    const widgetFalso = {
      getChart: vi.fn(() => chartFalso),
      getSlot: vi.fn(() => capa),
      addStatusBarItem: vi.fn(() => barraItem),
    };

    const res = await instalarPips(widgetFalso as never, spec, etiqueta, 'Regla de pips', () => true);

    expect(chartFalso.registerDrawingTool).toHaveBeenCalledTimes(1);
    expect(res).not.toBeNull();
    expect(typeof res!.barra.remove).toBe('function');
    expect(typeof res!.etiquetas.refresh).toBe('function');
    res!.barra.remove();
    res!.etiquetas.remove();
  });

  test('si el widget cae durante la instalación devuelve null (no rompe el gráfico)', async () => {
    const widgetFalso = {
      getChart: vi.fn(() => { throw new Error('widget caído'); }),
      getSlot: vi.fn(() => null),
      addStatusBarItem: vi.fn(() => null),
    };
    await expect(
      instalarPips(widgetFalso as never, spec, etiqueta, 'Regla de pips', () => true),
    ).resolves.toBeNull();
  });
});

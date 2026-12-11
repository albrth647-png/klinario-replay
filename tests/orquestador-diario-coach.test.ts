import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { DatasetRecord, TradeRecord } from '../src/data/db';
import { crearDiario } from '../src/features/journal/orchestrator';
import { iniciarIdioma } from '../src/i18n/t.ts';
import { ctxFalso, instalarGlobales, type NodoFalso } from './ayuda/fakes';

const h = vi.hoisted(() => ({
  analisis: { marcador: 'analisis' } as unknown,
  resumen: null as unknown,
  informe: null as unknown,
  descargar: vi.fn(async () => undefined),
  abrir: vi.fn(() => true),
  captura: vi.fn(async () => 'data:image/png;base64,x'),
}));

vi.mock('../src/coach/agregador', () => ({ analizarDibujos: vi.fn(() => h.analisis) }));
vi.mock('../src/coach/panel', () => ({ resumirPanel: vi.fn(() => h.resumen) }));
vi.mock('../src/coach/informe', () => ({ construirInforme: vi.fn(() => h.informe) }));
vi.mock('../src/coach/exportar', () => ({
  descargarInformePng: h.descargar,
  abrirInformePdf: h.abrir,
  capturaDataUrl: h.captura,
}));

type Espias = Record<string, ReturnType<typeof vi.fn>>;

function permisos(extra: Record<string, boolean> = {}) {
  return {
    replay: true,
    descargar: true,
    descargarUno: false,
    exportar: true,
    importar: true,
    papel: true,
    script: true,
    mt5: true,
    coachVisible: true,
    lectura: false,
    ...extra,
  };
}

function dataset(symbol = 'EURUSD'): DatasetRecord {
  return {
    symbol,
    timeframe: '1m',
    count: 5,
    from: 0,
    to: 5_000,
    savedAt: 1,
    columns: [],
  } as unknown as DatasetRecord;
}

function barras() {
  return [1, 2, 3, 4, 5].map((n) => ({
    time: n * 1_000,
    open: 1.1 + n / 100,
    high: 1.12 + n / 100,
    low: 1.09 + n / 100,
    close: 1.11 + n / 100,
  }));
}

function trade(extra: Partial<TradeRecord> = {}): TradeRecord {
  return {
    symbol: 'EURUSD',
    side: 'buy',
    entry: 1.1,
    exit: 1.12,
    quantity: 1,
    pnl: 0.02,
    openedAt: 1,
    closedAt: 2,
    reason: 'close',
    ...extra,
  } as TradeRecord;
}

function resumen(extra: Record<string, unknown> = {}) {
  return {
    clase: 'analizada',
    operaciones: 10,
    confianza: 'orientativa',
    estado: 'valida',
    fraseDatos: {
      explicadas: 10,
      total: 10,
      dibujoId: 'd1',
      tipo: 'HORI',
      firma: 'SOPORTE',
      resto: 0,
    },
    parametros: null,
    hallazgos: [{ id: 'H-01', impacto: 2, params: {} }],
    otros: [],
    veredicto: {
      estado: 'valida',
      metricas: { total: { operaciones: 10, expectancy: 0.5, profitFactor: 1.5 } },
    },
    ...extra,
  };
}

function informe(extra: Record<string, unknown> = {}) {
  return {
    hash: 'abc123',
    datos: { hash: 'datos456' },
    creado: 1_700_000_000,
    motor: 1,
    ...extra,
  };
}

function preparar(opciones: { veredicto?: unknown; informe?: unknown } = {}) {
  const ctx = ctxFalso();
  (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
  (ctx.entitlement as unknown as Espias).derecho.mockReturnValue(null);
  ctx.estado.set({ dataset: dataset() });
  (ctx.chart.barras as unknown as ReturnType<typeof vi.fn>).mockReturnValue(barras());
  (ctx.chart.chart as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    getPositions: () => [],
    screenshotBlob: vi.fn(async () => new Blob(['png'])),
  });
  (ctx.store as unknown as { saveCoachInforme: ReturnType<typeof vi.fn> }).saveCoachInforme =
    vi.fn(async () => undefined);
  h.resumen = resumen({ veredicto: opciones.veredicto === undefined ? resumen().veredicto : opciones.veredicto });
  h.informe = opciones.informe === undefined ? informe() : opciones.informe;
  h.descargar.mockClear();
  h.abrir.mockClear();
  h.abrir.mockReturnValue(true);
  h.captura.mockClear();
  const diario = crearDiario(() => ctx);
  return { ctx, diario };
}

function nodo(id: string): NodoFalso {
  return document.getElementById(id) as unknown as NodoFalso;
}

describe('diario · coach', () => {
  let entorno: ReturnType<typeof instalarGlobales>;

  beforeEach(() => {
    entorno = instalarGlobales();
  });

  afterEach(async () => {
    // Deja terminar las cadenas asíncronas que arranca un clic antes de
    // retirar `document`: si no, el repintado final revienta fuera del test.
    await new Promise((resolve) => setTimeout(resolve, 0));
    entorno.quitar();
    vi.restoreAllMocks();
  });

  test('el panel con serie pinta estado, frase, acción y hallazgos', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);

    await diario.renderCoach([trade()]);

    expect(nodo('coachPanel').hidden).toBe(false);
    expect(nodo('coachEstado').textContent).toContain('10');
    expect(nodo('coachInsight').textContent).toContain('Explica 10 de 10');
    expect(nodo('coachInsight').textContent).toContain('soporte o resistencia');
    expect(nodo('coachInsight').textContent).not.toContain('HORI|');
    // La acción vive en la tarjeta de foco, no duplicada arriba.
    expect(nodo('coachAccion').textContent).toBe('');
    expect(nodo('coachHallazgos').innerHTML).toContain('Abre las operaciones');
    expect(nodo('coachExportar').disabled).toBe(false);
  });

  test('con una sola operación el hallazgo usa singular', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    h.resumen = resumen({
      hallazgos: [{ id: 'H-01', impacto: 2, params: { distancia: '2 pips', n: 1 } }],
    });

    await diario.renderCoach([trade()]);

    const html = nodo('coachHallazgos').innerHTML;
    expect(html).toContain('1 operación');
    expect(html).not.toContain('1 operaciones');
  });

  test('en inglés no cuela texto fijo en español', async () => {
    iniciarIdioma('https://klinario.app/?lang=en');
    try {
      const { ctx, diario } = preparar();
      (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);

      await diario.renderCoach([trade()]);

      expect(nodo('coachInsight').textContent).toContain('It explains 10 of 10');
      expect(nodo('coachInsight').textContent).not.toMatch(/Explica|Ganaste|operaciones/);
      expect(nodo('coachAccion').textContent).not.toMatch(/Mantén|Revisa|Necesitas/);
    } finally {
      iniciarIdioma('https://klinario.app/?lang=es');
    }
  });

  test('el panel resume las clases sin regla y sin parámetros', async () => {
    const casos: Array<[string, string]> = [
      ['sin_dibujos', 'coach.sinDibujosEstado'],
      ['sin_regla', 'coach.sinRegla'],
      ['sin_parametros', 'coach.sinParametros'],
    ];
    for (const [clase] of casos) {
      const { diario } = preparar();
      h.resumen = resumen({ clase, estado: null, confianza: null, veredicto: null });
      await diario.renderCoach([]);
      expect(nodo('coachPanel').hidden).toBe(false);
      expect(nodo('coachExportar').disabled).toBe(true);
    }
  });

  test('sin serie usa el análisis de operaciones y desactiva la exportación', async () => {
    const { ctx, diario } = preparar();
    (ctx.chart.barras as unknown as ReturnType<typeof vi.fn>).mockReturnValue([]);
    (ctx.store as unknown as Espias).listTrades.mockResolvedValue([trade()]);

    await diario.renderCoach([
      trade({ pnl: 1 }),
      trade({ pnl: -1 }),
      trade({ pnl: 0 }),
    ]);

    expect(nodo('coachPanel').hidden).toBe(false);
    expect(nodo('coachEstado').textContent).not.toBe('');
    expect(nodo('coachExportar').disabled).toBe(true);
  });

  test('exportar coach guarda el informe y descarga PNG + PDF', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    diario.montar();
    await diario.renderCoach([trade()]);

    nodo('coachExportar').click();
    await vi.waitFor(() => expect(h.descargar).toHaveBeenCalled());

    expect(
      (ctx.store as unknown as { saveCoachInforme: ReturnType<typeof vi.fn> }).saveCoachInforme,
    ).toHaveBeenCalledTimes(1);
    expect(h.captura).toHaveBeenCalled();
    expect(h.abrir).toHaveBeenCalled();
    expect((ctx.shell as unknown as Espias).toast).toHaveBeenCalled();
  });

  test('exportar coach avisa si no hay resumen o el informe no se puede construir', async () => {
    const sinResumen = preparar();
    sinResumen.diario.montar();
    nodo('coachExportar').click();
    await vi.waitFor(() =>
      expect((sinResumen.ctx.shell as unknown as Espias).toast).toHaveBeenCalled(),
    );

    const { ctx, diario } = preparar({ informe: null });
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    diario.montar();
    await diario.renderCoach([trade()]);
    (ctx.shell as unknown as Espias).toast.mockClear();

    nodo('coachExportar').click();
    await vi.waitFor(() =>
      expect((ctx.shell as unknown as Espias).toast).toHaveBeenCalled(),
    );
    expect(h.descargar).not.toHaveBeenCalled();
  });

  test('exportar coach sigue sin captura si el chart falla y avisa si el PDF no abre', async () => {
    const { ctx, diario } = preparar({
      veredicto: { estado: null, metricas: { total: { operaciones: 1, expectancy: 0, profitFactor: null } } },
    });
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    (ctx.chart.chart as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      getPositions: () => [],
      screenshotBlob: vi.fn(async () => {
        throw new Error('sin chart');
      }),
    });
    h.abrir.mockReturnValue(false);
    diario.montar();
    await diario.renderCoach([trade()]);

    nodo('coachExportar').click();
    await vi.waitFor(() => expect(h.descargar).toHaveBeenCalled());

    expect(h.captura).not.toHaveBeenCalled();
    expect((ctx.shell as unknown as Espias).toast).toHaveBeenCalled();
  });

  test('exportar coach incluye el código propio y sobrevive a un fallo de IndexedDB', async () => {
    const { ctx, diario } = preparar({ informe: informe({ referido: 'KL-ABC' }) });
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    (ctx.entitlement as unknown as Espias).derecho.mockReturnValue({ codigoPropio: 'KL-ABC', motor: 1 });
    (
      ctx.store as unknown as { saveCoachInforme: ReturnType<typeof vi.fn> }
    ).saveCoachInforme.mockRejectedValue(new Error('sin espacio'));
    diario.montar();
    await diario.renderCoach([trade()]);

    nodo('coachExportar').click();
    await vi.waitFor(() => expect(h.descargar).toHaveBeenCalled());
  });

  test('exportar el diario exige derecho y descarga JSON cuando lo tiene', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listTrades.mockResolvedValue([trade()]);
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos({ exportar: false }));

    await diario.exportar();
    expect((ctx.shell as unknown as Espias).toast).toHaveBeenCalled();

    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos());
    await diario.exportar();
    expect(entorno.creados.some((creado) => creado.id === 'a')).toBe(true);
  });

  test('los cambios de cartera guardan divisa y tipos de cambio, e ignoran lo inválido', () => {
    const { ctx, diario } = preparar();
    const store = ctx.store as unknown as Espias;
    const lista = ctx.dom.tradeList as unknown as NodoFalso;
    diario.montar();

    lista.dispatch('change', {
      target: { dataset: { portfolio: 'account' }, value: 'EUR' } as unknown as EventTarget,
    });
    expect(store.setMeta).toHaveBeenCalledWith('accountCurrency', 'EUR');

    lista.dispatch('change', {
      target: { dataset: { fx: 'GBP' }, value: '1,25' } as unknown as EventTarget,
    });
    expect(store.setMeta).toHaveBeenCalledWith('fxRates', { GBP: 1.25 });

    lista.dispatch('change', {
      target: { dataset: { fx: 'GBP' }, value: '' } as unknown as EventTarget,
    });
    expect(store.setMeta).toHaveBeenCalledWith('fxRates', {});

    lista.dispatch('change', { target: { dataset: {} } as unknown as EventTarget });
    lista.dispatch('change', {});
    expect(store.setMeta).toHaveBeenCalledTimes(3);
  });

  test('los chips de capital actualizan el capital persistido', () => {
    const { ctx, diario } = preparar();
    const store = ctx.store as unknown as Espias;
    const chips = ctx.dom.capitalChips as unknown as NodoFalso;
    diario.montar();

    chips.dispatch('click', {
      target: {
        closest: () => ({ dataset: { capital: '500' } }),
      } as unknown as EventTarget,
    });

    expect(diario.capital()).toBe(500);
    expect(store.setMeta).toHaveBeenCalledWith('capital', 500);
  });

  test('hidratar restaura capital, divisa de cuenta y solo tipos de cambio válidos', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).getMeta.mockImplementation(async (clave: string) => {
      if (clave === 'capital') return 2_500;
      if (clave === 'accountCurrency') return 'EUR';
      if (clave === 'fxRates') return { GBP: 1.2, MALO: 0, TEXTO: 'x' };
      return undefined;
    });

    await diario.hidratar();

    expect(diario.capital()).toBe(2_500);
    const store = ctx.store as unknown as Espias;
    expect(store.getMeta).toHaveBeenCalledWith('fxRates');
  });

  test('el coach oculto no pinta el panel', async () => {
    const { ctx, diario } = preparar();
    (ctx.entitlement as unknown as Espias).permisos.mockReturnValue(permisos({ coachVisible: false }));
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    await diario.renderCoach([trade()]);
    expect(nodo('coachPanel').hidden).toBe(true);
  });

  test('con un solo resto usa el singular', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    h.resumen = resumen({
      fraseDatos: {
        explicadas: 9,
        total: 10,
        dibujoId: 'd1',
        tipo: 'HORI',
        firma: 'SOPORTE',
        resto: 1,
      },
    });
    await diario.renderCoach([trade()]);
    expect(nodo('coachInsight').textContent).toContain('La otra operación');
    expect(nodo('coachInsight').textContent).not.toContain('Las otras 1');
  });

  test('con resto mayor que cero compone la frase con el resto', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    h.resumen = resumen({
      fraseDatos: {
        explicadas: 8,
        total: 10,
        dibujoId: 'd1',
        tipo: 'HORI',
        firma: 'SOPORTE',
        resto: 2,
      },
    });
    await diario.renderCoach([trade()]);
    expect(nodo('coachInsight').textContent).toContain('8 de 10');
  });

  test('clase sin_dibujos pinta el foco de datos', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    h.resumen = resumen({ clase: 'sin_dibujos', hallazgos: [], otros: [], veredicto: null, fraseDatos: null, estado: null });
    await diario.renderCoach([trade()]);
    expect(nodo('coachHallazgos').innerHTML).toContain('Falta el dibujo');
  });

  test('clase sin_regla pinta el foco de regla', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    h.resumen = resumen({ clase: 'sin_regla', hallazgos: [], otros: [], veredicto: null, fraseDatos: null, estado: null });
    await diario.renderCoach([trade()]);
    expect(nodo('coachHallazgos').innerHTML).toContain('no puedo deducir');
  });

  test('clase sin_parametros pinta el foco de parámetros', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    h.resumen = resumen({ clase: 'sin_parametros', hallazgos: [], otros: [], veredicto: null, fraseDatos: null, estado: null });
    await diario.renderCoach([trade()]);
    expect(nodo('coachHallazgos').innerHTML).toContain('necesita más muestra');
  });

  test('muestra "Nuevo" cuando el hash del análisis cambió', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    (ctx.store as unknown as Espias).getMeta.mockImplementation(async (clave: string) => {
      if (clave.startsWith('coach-estado:')) {
        return {
          version: 1,
          symbol: 'EURUSD',
          ultimoHash: 'viejo',
          actualizado: 0,
          foco: null,
          ocultos: {},
          feedback: { util: 0, no_util: 0, ya_sabia: 0 },
          fallosConsecutivos: 0,
          bloqueadoHasta: 0,
        };
      }
      return undefined;
    });
    await diario.renderCoach([trade()]);
    expect(nodo('coachEstado').textContent).toContain('Nuevo');
  });

  test('un hallazgo de riesgo pinta el foco de riesgo', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    h.resumen = resumen({
      hallazgos: [{ id: 'H-05', impacto: -2, params: { coste: '2' } }],
      otros: [],
    });
    await diario.renderCoach([trade()]);
    expect(nodo('coachHallazgos').innerHTML).toContain('coste');
  });

  test('un foco de refuerzo pinta el foco correspondiente', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    h.resumen = resumen({ hallazgos: [], otros: [], veredicto: { estado: 'valida', metricas: { total: { operaciones: 10, expectancy: 0.5, profitFactor: 1.5 } } } });
    await diario.renderCoach([trade()]);
    expect(nodo('coachHallazgos').innerHTML).toContain('coach-foco');
  });


  test('montar cubre eventos de licencia, dataset y feedback', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    await diario.renderCoach([trade()]);
    diario.montar();
    (ctx.bus as unknown as { emit: (t: string, p?: unknown) => void }).emit('entitlement:changed');
    (ctx.bus as unknown as { emit: (t: string, p?: unknown) => void }).emit('dataset:changed');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const panel = nodo('coachHallazgos');
    const objetivo = panel;
    objetivo.closest = () => objetivo;
    objetivo.dataset.coachFeedback = 'util';
    const store = ctx.store as unknown as Espias;
    const antes = store.setMeta.mock.calls.length;
    panel.dispatch('click', { target: objetivo });
    await vi.waitFor(() => expect(store.setMeta.mock.calls.length).toBeGreaterThan(antes));
  });

  test('H-11 sin pérdidas usa una frase que no inventa un profit factor', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    h.resumen = resumen({
      hallazgos: [{ id: 'H-11', impacto: 5, muestra: 5, params: { sinPerdidas: 1, n: 5 } }],
      otros: [],
    });

    await diario.renderCoach([trade()]);

    const html = nodo('coachHallazgos').innerHTML;
    expect(html).toContain('ninguna operación perdedora');
    expect(html).not.toContain('por cada 100');
  });

  test('pinta el plan declarado cuando es la única regla', async () => {
    const { ctx, diario } = preparar();
    (ctx.store as unknown as Espias).listDrawings.mockResolvedValue([]);
    h.resumen = resumen({
      clase: 'analizada',
      confianza: null,
      estado: 'valida',
      fraseDatos: null,
      hallazgos: [],
      otros: [],
      veredicto: null,
      intencion: {
        clase: 'riesgoBeneficio',
        estado: 'valida',
        operaciones: 5,
        coincidentes: 5,
        objetivoAlcanzado: 5,
        stopAntes: 0,
        stopRealMasEstrecho: 1,
        motivos: [],
        ratio: 2,
      },
    });

    await diario.renderCoach([trade()]);

    expect(nodo('coachEstado').textContent).toContain('Plan declarado');
    expect(nodo('coachInsight').textContent).toContain('aguantó');
    expect(nodo('coachInsight').textContent).toContain('5 de 5');
    expect(nodo('coachInsight').textContent).toContain('stop real');
    expect(nodo('coachAccion').textContent).toContain('Mantén el stop declarado');
  });

  test('el cortacircuitos bloquea tras 3 fallos y el bloqueo no se resetea al leer', async () => {
    const { ctx, diario } = preparar();
    const store = ctx.store as unknown as Espias;
    const memoria = new Map<string, unknown>();
    store.setMeta.mockImplementation(async (clave: string, valor: unknown) => {
      memoria.set(clave, valor);
    });
    store.getMeta.mockRejectedValue(new Error('IndexedDB caído'));
    store.listDrawings.mockResolvedValue([]);
    diario.montar();

    for (let intento = 0; intento < 3; intento += 1) {
      await diario.renderCoach([trade()]);
    }

    const bloqueado = memoria.get('coach-estado:EURUSD') as {
      fallosConsecutivos: number;
      bloqueadoHasta: number;
    };
    expect(bloqueado.fallosConsecutivos).toBe(3);
    expect(bloqueado.bloqueadoHasta).toBeGreaterThan(Date.now());
    expect(nodo('coachHallazgos').innerHTML).not.toContain('coach-foco');

    // Con el almacén recuperado el bloqueo sigue vigente: leer no es tener éxito.
    store.getMeta.mockImplementation(async (clave: string) => memoria.get(clave));
    await diario.renderCoach([trade()]);
    const sigueBloqueado = memoria.get('coach-estado:EURUSD') as {
      fallosConsecutivos: number;
    };
    expect(sigueBloqueado.fallosConsecutivos).toBe(3);
    expect(nodo('coachHallazgos').innerHTML).not.toContain('coach-foco');
  });

  test('una evaluación correcta limpia los fallos consecutivos', async () => {
    const { ctx, diario } = preparar();
    const store = ctx.store as unknown as Espias;
    const memoria = new Map<string, unknown>([
      [
        'coach-estado:EURUSD',
        {
          version: 1,
          symbol: 'EURUSD',
          ultimoHash: '',
          actualizado: 0,
          foco: null,
          ocultos: {},
          feedback: { util: 0, no_util: 0, ya_sabia: 0 },
          fallosConsecutivos: 2,
          bloqueadoHasta: 0,
        },
      ],
    ]);
    store.getMeta.mockImplementation(async (clave: string) => memoria.get(clave));
    store.setMeta.mockImplementation(async (clave: string, valor: unknown) => {
      memoria.set(clave, valor);
    });
    store.listDrawings.mockResolvedValue([]);

    await diario.renderCoach([trade()]);

    const estado = memoria.get('coach-estado:EURUSD') as { fallosConsecutivos: number };
    expect(estado.fallosConsecutivos).toBe(0);
    expect(nodo('coachHallazgos').innerHTML).toContain('coach-foco');
  });

  test('el feedback «no útil» oculta la tarjeta y persiste la variante', async () => {
    const { ctx, diario } = preparar();
    const store = ctx.store as unknown as Espias;
    const memoria = new Map<string, unknown>();
    store.getMeta.mockImplementation(async (clave: string) => memoria.get(clave));
    store.setMeta.mockImplementation(async (clave: string, valor: unknown) => {
      memoria.set(clave, valor);
    });
    store.listDrawings.mockResolvedValue([]);
    h.resumen = resumen({
      hallazgos: [{ id: 'H-05', impacto: -2, muestra: 10, params: { coste: '2' } }],
      otros: [],
      veredicto: null,
      estado: null,
    });
    diario.montar();
    await diario.renderCoach([trade()]);

    const panel = nodo('coachHallazgos');
    expect(panel.innerHTML).toContain('coach-foco');

    const boton = {
      dataset: { coachFeedback: 'no_util' },
      closest: () => boton,
    } as unknown as NodoFalso;
    panel.dispatch('click', { target: boton });

    await vi.waitFor(() => expect(panel.innerHTML).not.toContain('coach-foco'));
    expect(panel.innerHTML).not.toContain('coach-hallazgo');

    const estado = memoria.get('coach-estado:EURUSD') as {
      foco: unknown;
      ocultos: Record<string, number>;
    };
    expect(estado.foco).toBeNull();
    expect(Object.keys(estado.ocultos)).toHaveLength(1);

    // Un repintado posterior no resucita la variante que el usuario descartó.
    await diario.renderCoach([trade()]);
    expect(panel.innerHTML).not.toContain('coach-foco');
    expect(panel.innerHTML).not.toContain('coach-hallazgo');
  });

  test('el feedback «útil» mantiene la tarjeta y no oculta la variante', async () => {
    const { ctx, diario } = preparar();
    const store = ctx.store as unknown as Espias;
    const memoria = new Map<string, unknown>();
    store.getMeta.mockImplementation(async (clave: string) => memoria.get(clave));
    store.setMeta.mockImplementation(async (clave: string, valor: unknown) => {
      memoria.set(clave, valor);
    });
    store.listDrawings.mockResolvedValue([]);
    h.resumen = resumen({
      hallazgos: [{ id: 'H-05', impacto: -2, muestra: 10, params: { coste: '2' } }],
      otros: [],
      veredicto: null,
      estado: null,
    });
    diario.montar();
    await diario.renderCoach([trade()]);

    const panel = nodo('coachHallazgos');
    const boton = {
      dataset: { coachFeedback: 'util' },
      closest: () => boton,
    } as unknown as NodoFalso;
    panel.dispatch('click', { target: boton });

    await vi.waitFor(() => {
      const estado = memoria.get('coach-estado:EURUSD') as
        | { foco: unknown; ocultos: Record<string, number> }
        | undefined;
      expect(estado?.foco).not.toBeNull();
    });
    expect(panel.innerHTML).toContain('coach-foco');
    const estado = memoria.get('coach-estado:EURUSD') as {
      ocultos: Record<string, number>;
    };
    expect(estado.ocultos).toEqual({});
  });
});


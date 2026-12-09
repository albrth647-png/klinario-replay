import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  ReglaPips,
  crearBarraPips,
  medirTramo,
  registrarReglaPips,
  textoMedida,
} from '../src/coach/pips';
import { crearEtiquetasPips, precioLinea } from '../src/coach/etiquetas';
import type { DrawingState, ViewportState } from '@tradecanvas/commons';

const EUR: { assetClass: string; tickSize: number; symbol: string } = {
  assetClass: 'forex',
  tickSize: 0.0001,
  symbol: 'EURUSD',
};
const ORO: { assetClass: string; tickSize: number; symbol: string } = {
  assetClass: 'commodity',
  tickSize: 0.01,
  symbol: 'XAUUSD',
};

describe('medirTramo', () => {
  test('EURUSD: 6,8 pips y porcentaje', () => {
    const medida = medirTramo(
      { time: 1, price: 1.0842 },
      { time: 2, price: 1.08352 },
      EUR,
    );
    expect(medida.texto).toBe('6.8 pips');
    expect(medida.porcentaje).toBeCloseTo(-0.0627, 3);
    expect(textoMedida(medida, (n) => `${n} velas`)).toContain('6.8 pips');
  });

  test('XAUUSD: dólares, nunca la palabra pips', () => {
    const medida = medirTramo(
      { time: 1, price: 2400 },
      { time: 2, price: 2402.48 },
      ORO,
    );
    expect(medida.texto).toBe('2.48 USD');
    expect(medida.texto.toLowerCase()).not.toContain('pip');
  });

  test('cuenta las velas entre los dos anclajes', () => {
    const medida = medirTramo(
      { time: 10, price: 1 },
      { time: 30, price: 1.001 },
      EUR,
      [{ time: 10 }, { time: 20 }, { time: 30 }, { time: 40 }],
    );
    expect(medida.velas).toBe(3);
  });
});

describe('precioLinea', () => {
  const estado = (tipo: string, anclas: DrawingState['anchors']): DrawingState =>
    ({
      id: 'd',
      type: tipo,
      anchors: anclas,
      style: { color: '#fff', lineWidth: 1, lineStyle: 'solid' },
      visible: true,
      locked: false,
    }) as DrawingState;

  test('horizontal usa su precio', () => {
    expect(precioLinea(estado('horizontalLine', [{ time: 1, price: 100 }]), 500)).toBe(100);
  });

  test('tendencia interpola y extrapola', () => {
    const linea = estado('trendLine', [
      { time: 10, price: 100 },
      { time: 20, price: 110 },
    ]);
    expect(precioLinea(linea, 15)).toBe(105);
    expect(precioLinea(linea, 25)).toBe(115);
  });

  test('sin anclas devuelve null; vertical sin segunda ancla devuelve null', () => {
    expect(precioLinea(estado('trendLine', []), 15)).toBeNull();
    expect(precioLinea(estado('trendLine', [{ time: 10, price: 100 }]), 15)).toBeNull();
  });

  test('anclas con el mismo tiempo devuelven el precio de la primera', () => {
    const linea = estado('trendLine', [
      { time: 10, price: 100 },
      { time: 10, price: 200 },
    ]);
    expect(precioLinea(linea, 10)).toBe(100);
  });
});

// ── ReglaPips (render / hitTest / priceAt) ───────────────────────────

function viewportFalso(datos?: ViewportState['data']): ViewportState {
  return {
    width: 400,
    height: 300,
    barWidth: 8,
    priceToY: (precio: number) => 300 - precio,
    timeToX: (tiempo: number) => tiempo,
    data: datos,
  } as unknown as ViewportState;
}

function estadoRegla(anclas: DrawingState['anchors']): DrawingState {
  return {
    id: 'regla-1',
    type: 'coachPipRuler',
    anchors: anclas,
    style: { color: '#f0f', lineWidth: 2, lineStyle: 'solid' },
    visible: true,
    locked: false,
  } as DrawingState;
}

function ctxCanvasFalso() {
  return {
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    fillText: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn(() => ({ width: 80 })),
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
  };
}

describe('ReglaPips', () => {
  function regla(): ReglaPips {
    const instancia = new ReglaPips(EUR, (n) => `${n} velas`);
    // DrawingBase.anchorToPixel necesita un viewport real de la librería;
    // aquí se sustituye por una proyección lineal determinista.
    (instancia as unknown as { anchorToPixel: unknown }).anchorToPixel = (
      ancla: { time: number; price: number },
    ) => ({ x: ancla.time * 10, y: ancla.price });
    (instancia as unknown as { renderAnchorHandles: unknown }).renderAnchorHandles = vi.fn();
    return instancia;
  }

  test('render dibuja la línea y la etiqueta con la medida', () => {
    const ctx = ctxCanvasFalso();
    const estado = estadoRegla([
      { time: 1, price: 100 },
      { time: 3, price: 101 },
    ]);
    regla().render(ctx as unknown as CanvasRenderingContext2D, estado, viewportFalso([{ time: 1 }, { time: 2 }, { time: 3 }]), false);
    expect(ctx.beginPath).toHaveBeenCalled();
    expect(ctx.moveTo).toHaveBeenCalledWith(10, 100);
    expect(ctx.lineTo).toHaveBeenCalledWith(30, 101);
    expect(ctx.stroke).toHaveBeenCalled();
    expect(ctx.fillText.mock.calls[0]?.[0]).toContain('·');
    expect(ctx.fillText.mock.calls[0]?.[0]).toContain('3 velas');
    expect(ctx.fillRect).toHaveBeenCalled();
    expect(ctx.strokeRect).toHaveBeenCalled();
  });

  test('render seleccionado pinta los tiradores; sin las dos anclas no pinta', () => {
    const ctx = ctxCanvasFalso();
    const instancia = regla();
    const estado = estadoRegla([
      { time: 1, price: 100 },
      { time: 2, price: 100 },
    ]);
    instancia.render(ctx as unknown as CanvasRenderingContext2D, estado, viewportFalso(), true);
    const handles = (instancia as unknown as { renderAnchorHandles: ReturnType<typeof vi.fn> }).renderAnchorHandles;
    expect(handles).toHaveBeenCalled();

    const ctx2 = ctxCanvasFalso();
    instancia.render(ctx2 as unknown as CanvasRenderingContext2D, estadoRegla([{ time: 1, price: 100 }]), viewportFalso(), false);
    expect(ctx2.beginPath).not.toHaveBeenCalled();
  });

  test('hitTest: sobre el segmento sí, lejos no; sin anclas no', () => {
    const instancia = regla();
    const viewport = viewportFalso();
    const estado = estadoRegla([
      { time: 0, price: 0 },
      { time: 10, price: 0 },
    ]);
    expect(instancia.hitTest({ x: 50, y: 2 }, estado, viewport, 5)).toBe(true);
    expect(instancia.hitTest({ x: 50, y: 40 }, estado, viewport, 5)).toBe(false);
    expect(instancia.hitTest({ x: 0, y: 0 }, estadoRegla([]), viewport, 5)).toBe(false);
  });

  test('hitTest con anclas coincidentes usa la distancia al punto', () => {
    const instancia = regla();
    const estado = estadoRegla([
      { time: 0, price: 0 },
      { time: 0, price: 0 },
    ]);
    expect(instancia.hitTest({ x: 3, y: 4 }, estado, viewportFalso(), 5)).toBe(true);
    expect(instancia.hitTest({ x: 30, y: 40 }, estado, viewportFalso(), 5)).toBe(false);
  });

  test('hitTestAnchor devuelve el índice más cercano dentro de la tolerancia o -1', () => {
    const instancia = regla();
    const viewport = viewportFalso();
    const estado = estadoRegla([
      { time: 0, price: 0 },
      { time: 10, price: 0 },
    ]);
    expect(instancia.hitTestAnchor({ x: 95, y: 0 }, estado, viewport, 20)).toBe(1);
    expect(instancia.hitTestAnchor({ x: 200, y: 0 }, estado, viewport, 20)).toBe(-1);
    expect(instancia.hitTestAnchor({ x: 0, y: 0 }, estadoRegla([]), viewport, 20)).toBe(-1);
  });

  test('priceAt devuelve los dos precios o null sin anclas', () => {
    const instancia = regla();
    expect(
      instancia.priceAt(
        estadoRegla([
          { time: 1, price: 100 },
          { time: 2, price: 101 },
        ]),
      ),
    ).toEqual([100, 101]);
    expect(instancia.priceAt(estadoRegla([{ time: 1, price: 100 }]))).toBeNull();
    expect(instancia.priceAt(estadoRegla([]))).toBeNull();
  });

  test('registrarReglaPips registra en el chart y respeta el nombre dado', () => {
    const chart = { registerDrawingTool: vi.fn() };
    const creada = registrarReglaPips(
      chart as unknown as Parameters<typeof registrarReglaPips>[0],
      EUR,
      (n) => `${n}`,
      'Mi regla',
    );
    expect(chart.registerDrawingTool).toHaveBeenCalledWith(creada);
    expect(creada.descriptor.name).toBe('Mi regla');
    expect(creada.descriptor.type).toBe('coachPipRuler');
  });
});

// ── crearBarraPips ───────────────────────────────────────────────────

function chartParaBarra(datos: Array<Record<string, number>>) {
  const escuchas = new Map<string, Set<() => void>>();
  return {
    escuchas,
    getData: vi.fn(() => datos),
    on: vi.fn((evento: string, fn: () => void) => {
      const conjunto = escuchas.get(evento) ?? new Set<() => void>();
      conjunto.add(fn);
      escuchas.set(evento, conjunto);
    }),
    off: vi.fn((evento: string, fn: () => void) => {
      escuchas.get(evento)?.delete(fn);
    }),
  };
}

describe('crearBarraPips', () => {
  test('sin item de barra devuelve null', () => {
    const widget = { addStatusBarItem: vi.fn(() => null) };
    const chart = chartParaBarra([]);
    expect(
      crearBarraPips(widget as never, chart as never, EUR),
    ).toBeNull();
  });

  test('sin datos pone «—»; con datos muestra rango y cambio; remove desuscribe', () => {
    const item = { setText: vi.fn(), remove: vi.fn() };
    const widget = { addStatusBarItem: vi.fn(() => item) };
    const chart = chartParaBarra([]);
    const barra = crearBarraPips(widget as never, chart as never, EUR);
    expect(barra).not.toBeNull();
    expect(item.setText).toHaveBeenCalledWith('—');
    expect(widget.addStatusBarItem).toHaveBeenCalledWith({
      id: 'coach-pips',
      text: '—',
      label: 'Regla de pips',
      side: 'right',
    });

    // La vela sube: rango 0.0010 (10 pips) y cambio +5 pips
    chart.getData.mockReturnValue([
      { time: 1, open: 1.1, high: 1.101, low: 1.1, close: 1.1005 },
    ]);
    chart.escuchas.get('dataUpdate')?.forEach((fn) => fn());
    expect(item.setText).toHaveBeenLastCalledWith('10.0 pips · +5.0 pips');

    // La vela baja: signo menos
    chart.getData.mockReturnValue([
      { time: 2, open: 1.1, high: 1.101, low: 1.1, close: 1.0995 },
    ]);
    chart.escuchas.get('replayStep')?.forEach((fn) => fn());
    expect(item.setText).toHaveBeenLastCalledWith('10.0 pips · −5.0 pips');

    barra?.remove();
    expect(chart.off).toHaveBeenCalledTimes(3);
    expect(item.remove).toHaveBeenCalledTimes(1);
  });
});

// ── crearEtiquetasPips ───────────────────────────────────────────────

function nodoFalso() {
  const clases = new Set<string>();
  const hijos: Array<{ remove: () => void }> = [];
  return {
    hijos,
    classList: {
      add: vi.fn((clase: string) => clases.add(clase)),
      remove: vi.fn((clase: string) => clases.delete(clase)),
      contains: (clase: string) => clases.has(clase),
    },
    className: '',
    textContent: '',
    style: {} as Record<string, string>,
    dataset: {} as Record<string, string>,
    remove: vi.fn(),
    append: vi.fn((hijo: { remove: () => void }) => {
      hijos.push(hijo);
    }),
    querySelectorAll: vi.fn(() => [...hijos]),
  };
}

function instalarDocumentoFalso() {
  const creados: Array<ReturnType<typeof nodoFalso>> = [];
  vi.stubGlobal('document', {
    createElement: vi.fn(() => {
      const nodo = nodoFalso();
      creados.push(nodo);
      return nodo;
    }),
  });
  return creados;
}

function chartParaEtiquetas(
  datos: Array<Record<string, number>>,
  dibujos: DrawingState[],
  rects: Record<string, { x: number; y: number; width: number; height: number } | null> = {},
) {
  const escuchas = new Map<string, Set<() => void>>();
  return {
    escuchas,
    getData: vi.fn(() => datos),
    getDrawings: vi.fn(() => dibujos),
    getDrawingRect: vi.fn((id: string) => rects[id] ?? null),
    on: vi.fn((evento: string, fn: () => void) => {
      const conjunto = escuchas.get(evento) ?? new Set<() => void>();
      conjunto.add(fn);
      escuchas.set(evento, conjunto);
    }),
    off: vi.fn((evento: string, fn: () => void) => {
      escuchas.get(evento)?.delete(fn);
    }),
  };
}

function estadoEtiqueta(
  id: string,
  tipo: string,
  anclas: DrawingState['anchors'],
  extra: Partial<DrawingState> = {},
): DrawingState {
  return {
    id,
    type: tipo,
    anchors: anclas,
    style: { color: '#fff', lineWidth: 1, lineStyle: 'solid' },
    visible: true,
    locked: false,
    ...extra,
  } as DrawingState;
}

describe('crearEtiquetasPips', () => {
  beforeEach(() => {
    instalarDocumentoFalso();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('sin slot de chart devuelve null', () => {
    const capa = null;
    const widget = { getSlot: vi.fn(() => capa) };
    const chart = chartParaEtiquetas([], []);
    expect(crearEtiquetasPips(widget as never, chart as never, EUR)).toBeNull();
  });

  test('sin velas no crea etiquetas pero sí se suscribe; remove limpia la capa', () => {
    const capa = nodoFalso();
    const widget = { getSlot: vi.fn(() => capa) };
    const chart = chartParaEtiquetas([], []);
    const etiquetas = crearEtiquetasPips(widget as never, chart as never, EUR);
    expect(etiquetas).not.toBeNull();
    expect(capa.classList.add).toHaveBeenCalledWith('coach-etiquetas');
    expect(capa.append).not.toHaveBeenCalled();

    etiquetas?.remove();
    expect(chart.off).toHaveBeenCalledTimes(6);
    expect(capa.classList.remove).toHaveBeenCalledWith('coach-etiquetas');
  });

  test('crea etiqueta para línea visible con rect; salta invisibles, otros tipos y sin rect', () => {
    const capa = nodoFalso();
    const widget = { getSlot: vi.fn(() => capa) };
    const dibujos = [
      estadoEtiqueta('t1', 'trendLine', [
        { time: 10, price: 100 },
        { time: 20, price: 110 },
      ]),
      estadoEtiqueta('h1', 'horizontalLine', [{ time: 10, price: 105 }], { visible: false }),
      estadoEtiqueta('v1', 'verticalLine', [{ time: 10, price: 100 }]),
      estadoEtiqueta('t2', 'trendLine', [
        { time: 10, price: 100 },
        { time: 20, price: 100 },
      ]),
    ];
    const chart = chartParaEtiquetas(
      [{ time: 15, open: 104, high: 106, low: 103, close: 105.001 }],
      dibujos,
      {
        t1: { x: 50, y: 40, width: 200, height: 20 },
        t2: null,
        h1: { x: 0, y: 0, width: 10, height: 10 },
      },
    );
    const etiquetas = crearEtiquetasPips(widget as never, chart as never, EUR);
    expect(etiquetas).not.toBeNull();
    expect(capa.append).toHaveBeenCalledTimes(1);
    const etiqueta = capa.hijos[0] as unknown as ReturnType<typeof nodoFalso>;
    expect(etiqueta.className).toBe('coach-etiqueta');
    expect(etiqueta.dataset.drawing).toBe('t1');
    expect(etiqueta.textContent).toContain('pips');
    expect(etiqueta.style.left).toBe('122px');
    expect(etiqueta.style.top).toBe('50px');
  });

  test('refresh() recrea las etiquetas tras un cambio de datos', () => {
    const capa = nodoFalso();
    const widget = { getSlot: vi.fn(() => capa) };
    const chart = chartParaEtiquetas([], []);
    const etiquetas = crearEtiquetasPips(widget as never, chart as never, EUR);
    expect(etiquetas).not.toBeNull();
    expect(capa.append).not.toHaveBeenCalled();

    chart.getData.mockReturnValue([
      { time: 20, open: 110, high: 111, low: 109, close: 110.001 },
    ]);
    chart.getDrawings.mockReturnValue([
      estadoEtiqueta('t1', 'trendLine', [
        { time: 10, price: 100 },
        { time: 20, price: 110 },
      ]),
    ]);
    chart.getDrawingRect.mockReturnValue({ x: 10, y: 10, width: 100, height: 10 });
    etiquetas?.refresh();
    expect(capa.append).toHaveBeenCalledTimes(1);
  });
});

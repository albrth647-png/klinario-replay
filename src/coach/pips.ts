/**
 * C4a · Regla de pips del gráfico.
 *
 * La misma `formatearUnidad()` del coach traduce el tramo a pips, puntos o
 * dólares. La regla no guarda dinero si no hay lote: no lo inventa.
 *
 * Se registra solo con `coachVisible`; el módulo se carga con `import()`.
 */

import type { Chart } from '@tradecanvas/chart';
import { DrawingBase } from '@tradecanvas/chart';
import type { ChartWidget as Widget } from '@tradecanvas/chart/widget';
import type { AnchorPoint, DrawingState, ViewportState } from '@tradecanvas/commons';
import { formatearUnidad, type FichaUnidad } from './unidades';

export type MedidaTramo = {
  /** Distancia absoluta en la unidad del activo, ya redondeada. */
  valor: number;
  texto: string;
  porcentaje: number;
  velas: number | null;
};

/** Mide el tramo entre dos anclas; no toca el DOM. */
export function medirTramo(
  desde: AnchorPoint,
  hasta: AnchorPoint,
  ficha: FichaUnidad,
  datos?: ReadonlyArray<{ time: number }>,
): MedidaTramo {
  const diferencia = hasta.price - desde.price;
  const texto = formatearUnidad(Math.abs(diferencia), ficha);
  const porcentaje = desde.price === 0 ? 0 : (diferencia / desde.price) * 100;
  let velas: number | null = null;
  if (datos && datos.length > 0) {
    const menor = Math.min(desde.time, hasta.time);
    const mayor = Math.max(desde.time, hasta.time);
    velas = datos.filter((barra) => barra.time >= menor && barra.time <= mayor).length;
  }
  return { valor: Math.abs(diferencia), texto, porcentaje, velas };
}

type Pixel = { x: number; y: number };

function distanciaSegmento(p: Pixel, a: Pixel, b: Pixel): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const largo = dx * dx + dy * dy;
  if (largo === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / largo));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function distancia(p: Pixel, q: Pixel): number {
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/** Etiqueta visible de un tramo: pips, porcentaje y velas cuando se saben. */
export function textoMedida(
  medida: MedidaTramo,
  etiquetaVelas: (n: number) => string,
): string {
  const partes = [medida.texto, `${medida.porcentaje.toFixed(2)} %`];
  if (medida.velas !== null) partes.push(etiquetaVelas(medida.velas));
  return partes.join(' · ');
}

export class ReglaPips extends DrawingBase {
  descriptor = {
    type: 'coachPipRuler',
    name: 'Regla de pips',
    requiredAnchors: 2,
    axisSpan: 'both' as const,
  };

  constructor(
    private readonly ficha: FichaUnidad,
    private readonly etiquetaVelas: (n: number) => string,
    nombre = 'Regla de pips',
  ) {
    super();
    this.descriptor.name = nombre;
  }

  render(
    ctx: CanvasRenderingContext2D,
    state: DrawingState,
    viewport: ViewportState,
    selected: boolean,
  ): void {
    const [a, b] = state.anchors;
    if (!a || !b) return;
    const p1 = this.anchorToPixel(a, viewport);
    const p2 = this.anchorToPixel(b, viewport);

    this.applyLineStyle(ctx, state.style);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    if (selected) this.renderAnchorHandles(ctx, state, viewport);

    const medida = medirTramo(a, b, this.ficha, viewport.data);
    const texto = textoMedida(medida, this.etiquetaVelas);
    ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
    const ancho = ctx.measureText(texto).width + 16;
    const x = (p1.x + p2.x) / 2 - ancho / 2;
    const y = (p1.y + p2.y) / 2 - 30;
    ctx.fillStyle = 'rgba(11, 14, 19, 0.92)';
    ctx.fillRect(x, y, ancho, 22);
    ctx.strokeStyle = state.style.color;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, ancho - 1, 21);
    ctx.fillStyle = '#e7ecf3';
    ctx.fillText(texto, x + 8, y + 15);
  }

  hitTest(
    point: Pixel,
    state: DrawingState,
    viewport: ViewportState,
    tolerance: number,
  ): boolean {
    const [a, b] = state.anchors;
    if (!a || !b) return false;
    return (
      distanciaSegmento(
        point,
        this.anchorToPixel(a, viewport),
        this.anchorToPixel(b, viewport),
      ) <= tolerance
    );
  }

  hitTestAnchor(
    point: Pixel,
    state: DrawingState,
    viewport: ViewportState,
    tolerance: number,
  ): number {
    const puntos = state.anchors.map((ancla) => this.anchorToPixel(ancla, viewport));
    let mejor = -1;
    let menor = tolerance;
    puntos.forEach((punto, indice) => {
      const d = distancia(point, punto);
      if (d <= menor) {
        menor = d;
        mejor = indice;
      }
    });
    return mejor;
  }

  priceAt(state: DrawingState): number[] | null {
    const [a, b] = state.anchors;
    return a && b ? [a.price, b.price] : null;
  }
}

/** Registra la regla en un chart; devuelve la instancia para poder retirarla. */
export function registrarReglaPips(
  chart: Chart,
  ficha: FichaUnidad,
  etiquetaVelas: (n: number) => string,
  nombre?: string,
): ReglaPips {
  const regla = new ReglaPips(ficha, etiquetaVelas, nombre);
  chart.registerDrawingTool(regla);
  return regla;
}

export type BarraPips = {
  remove(): void;
};

/** Item de la barra de estado: rango de la última vela y cambio desde apertura. */
export function crearBarraPips(
  widget: Widget,
  chart: Chart,
  ficha: FichaUnidad,
  nombre = 'Regla de pips',
): BarraPips | null {
  const item = widget.addStatusBarItem({
    id: 'coach-pips',
    text: '—',
    label: nombre,
    side: 'right',
  });
  if (!item) return null;

  const actualizar = (): void => {
    const datos = chart.getData();
    const ultima = datos[datos.length - 1];
    if (!ultima) {
      item.setText('—');
      return;
    }
    const rango = ultima.high - ultima.low;
    const desdeApertura = ultima.close - ultima.open;
    const signo = desdeApertura >= 0 ? '+' : '−';
    item.setText(
      `${formatearUnidad(rango, ficha)} · ${signo}${formatearUnidad(
        Math.abs(desdeApertura),
        ficha,
      )}`,
    );
  };

  actualizar();
  chart.on('dataUpdate', actualizar);
  chart.on('replayStep', actualizar);
  chart.on('visibleRangeChange', actualizar);
  return {
    remove() {
      chart.off('dataUpdate', actualizar);
      chart.off('replayStep', actualizar);
      chart.off('visibleRangeChange', actualizar);
      item.remove();
    },
  };
}

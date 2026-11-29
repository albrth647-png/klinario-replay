/**
 * C4a · Etiquetas de distancia de las líneas del coach.
 *
 * No modifica dibujos: añade una capa DOM sobre el chart y lee la geometría
 * que ya expone `getDrawingRect()`. La distancia se calcula con la misma
 * `formatearUnidad()` que el coach, así que los números coinciden.
 */

import type { Chart } from '@tradecanvas/chart';
import type { ChartWidget } from '@tradecanvas/chart/widget';
import type { AnchorPoint, DrawingState } from '@tradecanvas/commons';

import { formatearUnidad, type FichaUnidad } from './unidades';

export type EtiquetasPips = {
  /** Recalcula ahora; se usa cuando la captura termina de restaurar dibujos. */
  refresh(): void;
  remove(): void;
};

/** Precio de la línea en `time`, interpolando entre sus anclas. */
export function precioLinea(
  estado: DrawingState,
  time: number,
): number | null {
  const [a, b] = estado.anchors as [AnchorPoint?, AnchorPoint?];
  if (!a) return null;
  if (estado.type === 'horizontalLine') return a.price;
  if (!b) return null;
  if (b.time === a.time) return a.price;
  return a.price + ((b.price - a.price) * (time - a.time)) / (b.time - a.time);
}

/**
 * Crea la capa de etiquetas para trendLine/horizontalLine. Se actualiza con
 * datos, replay, zoom y cambios de dibujos.
 */
export function crearEtiquetasPips(
  widget: ChartWidget,
  chart: Chart,
  ficha: FichaUnidad,
): EtiquetasPips | null {
  const capa = widget.getSlot('chart');
  if (!capa) return null;
  capa.classList.add('coach-etiquetas');

  const limpiar = (): void => {
    for (const nodo of capa.querySelectorAll('.coach-etiqueta')) nodo.remove();
  };

  const actualizar = (): void => {
    limpiar();
    const datos = chart.getData();
    const ultima = datos[datos.length - 1];
    if (!ultima) return;

    for (const estado of chart.getDrawings()) {
      if (estado.type !== 'trendLine' && estado.type !== 'horizontalLine') continue;
      if (!estado.visible) continue;
      const precio = precioLinea(estado, ultima.time);
      if (precio === null) continue;
      const rect = chart.getDrawingRect(estado.id);
      if (!rect) continue;

      const etiqueta = document.createElement('span');
      etiqueta.className = 'coach-etiqueta';
      etiqueta.textContent = formatearUnidad(Math.abs(ultima.close - precio), ficha);
      etiqueta.style.left = `${Math.max(4, rect.x + rect.width - 128)}px`;
      etiqueta.style.top = `${rect.y + rect.height / 2}px`;
      etiqueta.dataset.drawing = estado.id;
      capa.append(etiqueta);
    }
  };

  actualizar();
  chart.on('dataUpdate', actualizar);
  chart.on('replayStep', actualizar);
  chart.on('visibleRangeChange', actualizar);
  chart.on('drawingCreate', actualizar);
  chart.on('drawingUpdate', actualizar);
  chart.on('drawingRemove', actualizar);

  return {
    refresh: actualizar,
    remove() {
      chart.off('dataUpdate', actualizar);
      chart.off('replayStep', actualizar);
      chart.off('visibleRangeChange', actualizar);
      chart.off('drawingCreate', actualizar);
      chart.off('drawingUpdate', actualizar);
      chart.off('drawingRemove', actualizar);
      limpiar();
      capa.classList.remove('coach-etiquetas');
    },
  };
}

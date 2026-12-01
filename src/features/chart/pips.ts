/**
 * Regla de pips del coach (C4a): se instala solo con derecho y se carga
 * dinámicamente para no descargar el módulo sin `coachVisible`.
 */

import type { ChartWidget } from '@tradecanvas/chart/widget';
import type { InstrumentSpec } from '../../data/instruments';

export type BarraPips = { remove(): void };
export type EtiquetasPips = { refresh(): void; remove(): void };

/**
 * Registra la regla de pips, crea la barra de estado y las etiquetas.
 * Devuelve los handles creados, o `null` si `sigueVivo()` es false (el
 * widget cambió o cayó el derecho mientras se descargaba el chunk).
 */
export async function instalarPips(
  actual: ChartWidget,
  spec: InstrumentSpec,
  etiquetaVelas: (n: number) => string,
  nombre: string,
  sigueVivo: () => boolean,
): Promise<{ barra: BarraPips; etiquetas: EtiquetasPips } | null> {
  // Guardas previas al import dinámico: si ya hay barra/etiquetas o no hay
  // derecho, no se descarga el chunk.
  if (!sigueVivo()) return null;

  try {
    const chart = actual.getChart();
    const [{ registrarReglaPips, crearBarraPips }, { crearEtiquetasPips }] = await Promise.all([
      import('../../coach/pips'),
      import('../../coach/etiquetas'),
    ]);

    if (!sigueVivo()) return null;

    registrarReglaPips(chart, spec, etiquetaVelas, nombre);
    const barra = crearBarraPips(actual, chart, spec, nombre) as BarraPips;
    const etiquetas = crearEtiquetasPips(actual, chart, spec) as EtiquetasPips;
    return { barra, etiquetas };
  } catch {
    // Una herramienta visual no puede impedir que el gráfico cargue.
    return null;
  }
}
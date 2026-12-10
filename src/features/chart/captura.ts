/**
 * Conexión de los dibujos del coach con el store `drawings` (C0).
 *
 * Extraído del orquestador para que el ciclo de vida del gráfico no cargue
 * el módulo de captura cuando no hay derecho (`coachVisible`).
 */

import type { Dep, AppCtx } from '../../app/ports';
import type { Captura, ChartDibujos, RegistroDibujo } from '../../coach/captura';
import type { OHLCBar } from '@tradecanvas/chart';
import * as store from '../../data/db';

export type CapturaState = {
  capturaDibujos: Captura | null;
  capturaChart: unknown;
};

export async function conectarCaptura(
  ctx: Dep,
  state: CapturaState,
  getWidget: () => { getChart(): unknown; getTimeframe(): unknown } | null,
  bars: OHLCBar[],
): Promise<void> {
  const dep: AppCtx = ctx();
  const { estado, entitlement, store: db } = dep;
  const widget = getWidget();
  const chart = widget?.getChart();
  const actual = estado.get().dataset;
  if (!chart || !actual || !entitlement.permisos().coachVisible) return;
  if (state.capturaChart === chart && state.capturaDibujos) return;

  state.capturaDibujos?.desconectar();
  const { conectarDibujos } = await import('../../coach/captura');
  const captura = await conectarDibujos({
    chart: chart as unknown as ChartDibujos,
    symbol: actual.symbol,
    timeframe: String(widget?.getTimeframe() ?? actual.timeframe),
    bars,
    almacen: {
      guardar: (registro) => db.saveDrawing(registro as unknown as store.DrawingRecord),
      listar: (symbol) => db.listDrawings(symbol) as Promise<RegistroDibujo[]>,
      borrar: (id) => db.deleteDrawing(id),
    },
    coachVisible: true,
  });

  // Si mientras cargaba cambió el chart o el derecho, no dejamos oyentes viejos.
  if (getWidget()?.getChart() !== chart || !entitlement.permisos().coachVisible) {
    captura.desconectar();
    return;
  }
  state.capturaChart = chart;
  state.capturaDibujos = captura;
}

export function desconectarCaptura(state: CapturaState): void {
  state.capturaDibujos?.desconectar();
  state.capturaDibujos = null;
  state.capturaChart = null;
}
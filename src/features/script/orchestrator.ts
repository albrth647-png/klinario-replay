/**
 * Script sobre el replay: valida, simula y dibuja las operaciones.
 *
 * El motor vive en `src/script/` (puro, probado); esta capa solo lee las velas
 * del chart, llama al motor y pinta el resultado. Nada de aquí toca el diario ni
 * la licencia: el script es una vista del gráfico, no una operación real.
 */

import type { Dep } from '../../app/ports';
import type { Bar } from '../../data/csv';
import { t } from '../../i18n/t.ts';
import { parsearScript, SCRIPT_EJEMPLO } from '../../script/contrato';
import { resumen as resumenTrades, simular } from '../../script/simular';
import type { Script, TradeScript } from '../../script/tipos';
import { crearVistaScript, type VistaScript } from './view';

export type ScriptFeature = {
  montar(): void;
  abrir(): void;
  cerrar(): void;
  aplicar(texto: string): void;
  ejemplo(): void;
  limpiar(): void;
};

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function crearScript(dep: Dep): ScriptFeature {
  let vista: VistaScript | null = null;

  // Fase 2: el script es de Arsenal. Sin el permiso firmado no se abre ni se
  // aplica nada (el panel puede seguir abierto si el derecho cae a mitad).
  function tieneScript(): boolean {
    return dep().entitlement.permisos().script;
  }

  function borrarDibujo(): void {
    const chart = dep().chart.chart();
    chart?.clearSignalMarkers();
    chart?.clearTradeZones();
  }

  /** Marca la entrada y la zona de cada operación, con la hora del chart. */
  function dibujar(bars: readonly Bar[], trades: readonly TradeScript[]): void {
    const chart = dep().chart.chart();
    if (!chart) return;

    for (const trade of trades) {
      const entrada = bars[trade.entradaBar];
      const salida = bars[trade.salidaBar];
      if (!entrada || !salida) continue;

      const id = `${trade.regla}-${trade.entradaBar}`;
      chart.addSignalMarker({
        id: `senal-${id}`,
        time: entrada.time,
        price: trade.entrada,
        direction: trade.direccion,
        confidence: 1,
        source: 'script',
        label: trade.regla,
      });
      chart.addTradeZone({
        id: `zona-${id}`,
        entryTime: entrada.time,
        entryPrice: trade.entrada,
        exitTime: salida.time,
        exitPrice: trade.salida,
        direction: trade.direccion,
        pnl: trade.r,
        label: trade.regla,
      });
    }
  }

  function aplicar(texto: string): void {
    if (!vista) return;
    if (!tieneScript()) {
      dep().shell.toast(t('lectura.script'));
      return;
    }

    const bars = dep().chart.barras();
    if (!bars.length) {
      vista.error(t('script.sinDatos'));
      return;
    }

    let script: Script | null = null;
    try {
      script = parsearScript(texto);
    } catch (error) {
      vista.error(mensajeDe(error));
      return;
    }
    if (!script) return;

    const { resultados, descartadas } = simular(bars, script);
    const trades = resultados.flatMap((resultado) => resultado.trades);

    borrarDibujo();
    dibujar(bars, trades);
    vista.pintar(resultados, descartadas, resumenTrades(trades), bars.length);
  }

  function ejemplo(): void {
    if (!vista) return;
    vista.escribir(JSON.stringify(SCRIPT_EJEMPLO, null, 2));
    aplicar(vista.texto());
  }

  function limpiar(): void {
    borrarDibujo();
    vista?.escribir('');
    vista?.limpiar();
  }

  return {
    montar() {
      vista = crearVistaScript(dep().dom, {
        alAplicar: aplicar,
        alEjemplo: ejemplo,
        alLimpiar: limpiar,
      });

      // El panel se abre desde la barra flotante, no al montar: la barra es
      // el único punto de entrada del script en la página del gráfico.

      // Al cambiar de activo, las operaciones dibujadas no son de estas velas.
      dep().bus.on('dataset:changed', () => {
        borrarDibujo();
        vista?.escribir('');
        vista?.limpiar();
      });
    },
    abrir() {
      if (!tieneScript()) {
        dep().shell.toast(t('lectura.script'));
        return;
      }
      dep().dom.scriptPanel.hidden = false;
      vista?.abrir();
    },
    cerrar() {
      vista?.cerrar();
      dep().dom.scriptPanel.hidden = true;
    },
    aplicar,
    ejemplo,
    limpiar,
  };
}

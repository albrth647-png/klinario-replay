/**
 * Orquestador de la barra flotante del gráfico.
 *
 * La barra es el único punto de entrada de Replay, Operar, Script, Captura,
 * Coach y Diario dentro de la página del gráfico. Las órdenes van a la cuenta
 * simulada que ya vive en `chart` y terminan en el diario.
 */

import type { Dep, DockApi, OrdenMercado, ResultadoOrden } from '../../app/ports';
import { t } from '../../i18n/t.ts';
import { crearVistaDock, type ContextoDock, type VistaDock } from './view';

function visible(dep: Dep): boolean {
  const { estado } = dep();
  return estado.get().vista === 'grafico' && Boolean(estado.get().dataset);
}

export function crearDock(dep: Dep): DockApi {
  let vista: VistaDock | null = null;

  function sincronizar(): void {
    vista?.setVisible(visible(dep));
  }

  function capturar(): void {
    const { chart, estado, shell } = dep();
    const handle = chart.chart();
    if (!handle) {
      shell.toast(t('trade.sinDatos'));
      return;
    }
    const symbol = estado.get().dataset?.symbol ?? 'klinario';
    const sello = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    handle.screenshot(`${symbol}-${sello}.png`);
    shell.toast(t('dock.capturaOk'));
  }

  function contexto(): ContextoDock {
    const { estado, chart, journal } = dep();
    return {
      symbol: estado.get().dataset?.symbol ?? '',
      price: chart.precioMarca(),
      spec: journal.ficha(),
      capital: journal.capital(),
    };
  }

  return {
    montar(): void {
      // El composition root se prueba sin DOM; la barra es chrome, no lógica.
      if (typeof document === 'undefined') return;
      vista = crearVistaDock({
        contexto,
        alReplay: () => dep().chart.replayDesdeVisible(),
        alScript: () => dep().script.abrir(),
        alCerrarScript: () => dep().script.cerrar(),
        alCaptura: capturar,
        alCoach: () => {
          const { shell, journal } = dep();
          shell.vista('diario');
          void journal.renderCoach();
        },
        alDiario: () => dep().journal.abrir(),
        alEnviar: (orden: OrdenMercado): Promise<ResultadoOrden> =>
          dep().chart.colocarOrden(orden),
        aviso: (mensaje: string) => dep().shell.toast(mensaje),
      });

      const { bus } = dep();
      bus.on('vista:changed', sincronizar);
      bus.on('dataset:changed', sincronizar);
      bus.on('precio:changed', ({ precio }) => vista?.actualizarPrecio(precio));
      sincronizar();
    },
  };
}

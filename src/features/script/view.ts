/**
 * Vista del panel del script en la página de replay.
 *
 * Pinta lo que el orquestador ya calculó: estado, resumen y operaciones. Todo lo
 * que viene del JSON (el id y el motivo de una regla descartada) se escapa; las
 * cadenas traducidas se consideran de confianza.
 */

import type { Nodos } from '../../app/dom';
import { num, t } from '../../i18n/t.ts';
import type { ResumenScript, DescartadaScript } from '../../script/simular';
import type { ResultadoScript, TradeScript } from '../../script/tipos';
import { escapeHtml } from '../../shared/html';

export type AccionesScript = {
  alAplicar(texto: string): void;
  alEjemplo(): void;
  alLimpiar(): void;
};

export type VistaScript = {
  texto(): string;
  escribir(texto: string): void;
  abrir(): void;
  cerrar(): void;
  /** Pinta el resultado de una simulación y abre el panel. */
  pintar(
    resultados: readonly ResultadoScript[],
    descartadas: readonly DescartadaScript[],
    resumen: ResumenScript,
    velas: number,
  ): void;
  error(mensaje: string): void;
  limpiar(): void;
};

export function crearVistaScript(dom: Nodos, acciones: AccionesScript): VistaScript {
  const {
    scriptPanel: panel,
    scriptEstado: estado,
    scriptToggle: toggle,
    scriptCuerpo: cuerpo,
    scriptJson: json,
    scriptResumen: resumenNodo,
    scriptLista: lista,
  } = dom;

  function abrir(): void {
    panel.dataset['abierto'] = 'true';
    cuerpo.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', t('script.cerrar'));
  }

  function cerrar(): void {
    panel.dataset['abierto'] = 'false';
    cuerpo.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', t('script.abrir'));
  }

  toggle.addEventListener('click', () => {
    if (cuerpo.hidden) abrir();
    else cerrar();
  });
  dom.scriptEjemplo.addEventListener('click', () => acciones.alEjemplo());
  dom.scriptAplicar.addEventListener('click', () => acciones.alAplicar(json.value));
  dom.scriptLimpiar.addEventListener('click', () => acciones.alLimpiar());

  function fila(trade: TradeScript, indice: number): string {
    return `<span>#${indice + 1} · ${num(trade.entrada)} → ${num(trade.salida)} · ${t(`script.trade.${trade.motivo}`)} · R ${num(trade.r)}</span>`;
  }

  return {
    texto() {
      return json.value;
    },
    escribir(texto) {
      json.value = texto;
    },
    abrir,
    cerrar,
    pintar(resultados, descartadas, resumen, velas) {
      const trades = resultados.flatMap((resultado) => resultado.trades);
      estado.textContent = t('script.aplicado', { n: velas });

      const pf = resumen.profitFactor === null ? '—' : num(resumen.profitFactor);
      resumenNodo.textContent = trades.length
        ? t('script.resumen', {
            n: resumen.operaciones,
            aciertos: resumen.aciertos,
            r: num(resumen.expectancy),
            pf,
          })
        : t('script.sinOperaciones');

      // Se listan las últimas 20: el panel es un resumen, no una tabla.
      const ultimos = trades.slice(-20);
      const primero = trades.length - ultimos.length;
      lista.innerHTML = [
        ...descartadas.map(
          (descartada) =>
            `<span class="script-descartada">${escapeHtml(
              t('script.descartada', { id: descartada.id, motivo: descartada.motivo }),
            )}</span>`,
        ),
        ...ultimos.map((trade, indice) => fila(trade, primero + indice)),
      ].join('');
      abrir();
    },
    error(mensaje) {
      estado.textContent = t('script.error', { detalle: mensaje });
      resumenNodo.textContent = '';
      lista.innerHTML = '';
      abrir();
    },
    limpiar() {
      estado.textContent = t('script.sinAplicar');
      resumenNodo.textContent = '';
      lista.innerHTML = '';
    },
  };
}

/**
 * Vista del marco: avisos, progreso, conmutación de vistas, inicio, buscador
 * rápido y selector de idioma.
 *
 * No calcula datos: recibe cifras ya formateadas y escribe en el DOM.
 */

import type { Nodos } from '../../app/dom';
import type { DatasetRecord } from '../../data/db';
import { NOMBRE_IDIOMA, type Idioma } from '../../i18n/claves.ts';
import { num, t, tn } from '../../i18n/t.ts';
import { escapeAttr, escapeHtml } from '../../shared/html';
import { tfLabel } from '../../shared/timeframe';
import { fechaCorta } from '../../i18n/t.ts';

let temporizadorToast: number | undefined;

export function toast(dom: Nodos, mensaje: string): void {
  dom.toast.textContent = mensaje;
  dom.toast.classList.add('on');
  window.clearTimeout(temporizadorToast);
  temporizadorToast = window.setTimeout(() => dom.toast.classList.remove('on'), 2600);
}

export function progreso(dom: Nodos, texto: string): void {
  dom.progressText.textContent = texto;
  dom.progress.hidden = false;
}

export function ocultarProgreso(dom: Nodos): void {
  dom.progress.hidden = true;
}

export const VISTAS = new Set([
  'inicio',
  'grafico',
  'diario',
  'biblioteca',
  'licencia',
  'ajustes',
]);

/** Conmuta las secciones del marcado y marca la pestaña activa. */
export function aplicarVista(dom: Nodos, nombre: string): void {
  if (!VISTAS.has(nombre)) nombre = 'inicio';
  document.querySelectorAll<HTMLElement>('.view').forEach((v) => {
    v.classList.toggle('active', v.id === `view-${nombre}`);
    v.hidden = v.id !== `view-${nombre}`;
  });
  document.querySelectorAll<HTMLButtonElement>('.bn-item[data-view]').forEach((b) => {
    b.setAttribute('aria-current', b.dataset.view === nombre ? 'page' : 'false');
  });
  if (dom.masMenu) dom.masMenu.hidden = true;
}

export type DatosHome = {
  chosen: DatasetRecord | null;
  datasets: number;
  trades: number;
  neto: string;
  licText: string;
  account: string;
};

export function pintarHome(datos: DatosHome): void {
  const container = document.getElementById('homeCards');
  const { chosen } = datos;

  const cards = [
    {
      title: t('card.grafico'),
      state: chosen
        ? t('sub.activo', {
            n: num(chosen.count),
            tf: tfLabel(chosen.timeframe),
            desde: fechaCorta(chosen.from),
            hasta: fechaCorta(chosen.to),
          })
        : t('card.sinActivo'),
      action: t('card.verGrafico'),
      view: 'grafico',
    },
    {
      title: t('card.diario'),
      state: datos.trades
        ? t('card.operaciones', { n: datos.trades, neto: datos.neto })
        : t('card.sinOperaciones'),
      action: t('card.verDiario'),
      view: 'diario',
    },
    {
      title: t('card.biblioteca'),
      state: tn('lib.uno', 'lib.varios', datos.datasets),
      action: t('biblio.abrir'),
      view: 'biblioteca',
    },
    {
      title: t('card.descargar'),
      state: t('card.fuentes', { n: 2 }),
      action: t('card.descargarBoton'),
      actionType: 'download',
    },
    {
      title: t('card.licencia'),
      state: datos.licText,
      action: t('card.verLicencia'),
      actionType: 'license',
    },
    {
      title: t('card.ajustes'),
      state: t('card.moneda', { moneda: datos.account }),
      action: t('card.abrirAjustes'),
      view: 'ajustes',
    },
  ];

  const heroStatus = document.getElementById('heroStatus');
  if (heroStatus) {
    heroStatus.textContent = chosen
      ? t('card.velasListas', { symbol: chosen.symbol, n: num(chosen.count) })
      : t('hero.sinActivo');
  }
  const heroCta = document.getElementById('heroCta');
  if (heroCta) {
    if (chosen) {
      heroCta.textContent = t('hero.abrir');
      heroCta.dataset.view = 'grafico';
      delete heroCta.dataset.action;
    } else {
      heroCta.textContent = t('hero.cargar');
      heroCta.dataset.action = 'pick';
      delete heroCta.dataset.view;
    }
  }
  if (container) {
    container.innerHTML = cards
      .map(
        (c, i) => `
      <article class="home-card">
        <span class="k">${String(i + 1).padStart(2, '0')}</span>
        <h2>${escapeHtml(c.title)}</h2>
        <div class="state">${escapeHtml(c.state)}</div>
        <div class="actions">
          <button type="button" ${c.view ? `data-view="${escapeAttr(c.view)}"` : ''} ${c.actionType ? `data-action="${escapeAttr(c.actionType)}"` : ''}>${escapeHtml(c.action)}</button>
        </div>
      </article>`,
      )
      .join('');
  }
}

export type ItemCmdk = { label: string; hint: string; run: () => void };

export function pintarCmdk(dom: Nodos, items: ItemCmdk[], activo: number): void {
  dom.cmdkList.innerHTML = items
    .map(
      (it, idx) =>
        `<button class="cmdk-item ${idx === activo ? 'active' : ''}" data-idx="${idx}">${escapeHtml(it.label)}<small>${escapeHtml(it.hint)}</small></button>`,
    )
    .join('');
}

/** Rellena el selector de Ajustes. Los nombres van en su propio idioma. */
export function pintarIdiomas(
  select: HTMLSelectElement,
  idiomas: readonly Idioma[],
  actual: Idioma,
): void {
  select.innerHTML = idiomas
    .map((codigo) => `<option value="${codigo}">${NOMBRE_IDIOMA[codigo]}</option>`)
    .join('');
  select.value = actual;
}

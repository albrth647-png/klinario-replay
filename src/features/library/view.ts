/**
 * Vista de la biblioteca: ajustes corporativos pendientes y lista de activos.
 *
 * Todo lo que viene del usuario o de un archivo (símbolo, fuente, zona,
 * licencia) se escapa; las cadenas traducidas se consideran de confianza.
 */

import type { Nodos } from '../../app/dom';
import type { CorporateAction, DatasetRecord } from '../../data/db';
import { assetClassLabel, inferInstrument } from '../../data/instruments';
import { num, t } from '../../i18n/t.ts';
import { escapeAttr, escapeHtml } from '../../shared/html';
import { qualityNote } from '../../shared/quality';
import { tfLabel } from '../../shared/timeframe';
import { formatDate } from '../journal';

function mb(bytes: number): string {
  return bytes >= 1048576
    ? `${(bytes / 1048576).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function corporateLabel(action: CorporateAction): string {
  const date = new Date(action.date).toISOString().slice(0, 10);
  if (action.type === 'split') return `${t('corp.split')} ${action.ratio}:1 · ${date}`;
  if (action.type === 'dividend') return `${t('corp.dividendo')} ${action.amount} · ${date}`;
  return `${t('corp.rollover')} ${action.adjustment > 0 ? '+' : ''}${action.adjustment} · ${date}`;
}

export function renderCorporate(dom: Nodos, pendientes: CorporateAction[]): void {
  dom.corporate.innerHTML = `<p class="open-note">${t('corp.titulo')}</p>
    <div class="corp-form">
      <select id="corpType" aria-label="Tipo de ajuste">
        <option value="split">Split</option>
        <option value="dividend">Dividendo</option>
        <option value="rollover">Rollover</option>
      </select>
      <input id="corpDate" type="date" aria-label="Fecha del ajuste">
      <input id="corpValue" inputmode="decimal" placeholder="ratio / importe / salto" aria-label="Valor del ajuste">
      <button id="corpAdd" type="button" class="ghost">Añadir</button>
    </div>
    <p class="spec-hint">Se aplican al próximo archivo que importes. Split: ratio (2 = 2:1). Dividendo: importe por acción. Rollover: salto de precio entre contratos.</p>
    ${
      pendientes.length > 0
        ? `<ul class="corp-list">${pendientes
            .map(
              (a) =>
                `<li><span>${corporateLabel(a)}</span><button type="button" data-corp-del="${escapeAttr(a.id)}" aria-label="Quitar ${escapeAttr(corporateLabel(a))}">×</button></li>`,
            )
            .join('')}</ul>`
        : ''
    }`;
}

export type DatosBiblioteca = {
  datasets: DatasetRecord[];
  activo: string | undefined;
  usados: string;
};

export function renderBiblioteca(dom: Nodos, datos: DatosBiblioteca): void {
  const { datasets, activo } = datos;
  if (datasets.length === 0) {
    dom.libList.innerHTML = '<p class="empty-note">Todavía no has importado ningún activo.</p>';
  } else {
    dom.libList.innerHTML = datasets
      .map((d) => {
        const active = d.symbol === activo ? ' active' : '';
        const cls = assetClassLabel(inferInstrument(d.symbol).assetClass);
        const issues = d.quality ? qualityNote(d.quality).replace(/^ · /, '') : '';
        const adj = d.adjustments?.length
          ? ` · ${d.adjustments.length} ajuste${d.adjustments.length === 1 ? '' : 's'}`
          : '';
        const atribucion = d.license?.attribution ? ` · ${escapeAttr(d.license.attribution)}` : '';
        const lic = d.license
          ? ` · <span class="lib-license" title="${escapeAttr(d.license.name)}${atribucion}">${d.license.commercialUse ? '© comercial OK' : '© no comercial'}${d.sourceId ? ' · ' + escapeHtml(d.sourceId) : ''}</span>`
          : '';
        return `<div class="lib-item${active}">
          <button class="lib-main" data-sym="${escapeAttr(d.symbol)}">
            <b>${escapeHtml(d.symbol)}</b>
            <span>${t('sub.activo', {
              n: num(d.count),
              tf: tfLabel(d.timeframe),
              desde: formatDate(d.from),
              hasta: formatDate(d.to),
            })} · ${cls}</span>
            <span>${escapeHtml(d.source ?? 'CSV')} · ${escapeHtml(d.timezone ?? 'UTC')}${adj}${issues ? ` · <em class="lib-warn">${issues}</em>` : ''}${lic}</span>
          </button>
          <button class="lib-del" data-del="${escapeAttr(d.symbol)}" aria-label="Borrar ${escapeAttr(d.symbol)}">
            <svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
          </button>
        </div>`;
      })
      .join('');
  }

  dom.libNote.textContent =
    datasets.length === 0
      ? ''
      : `${datasets.length} ${datasets.length === 1 ? 'activo' : 'activos'}${datos.usados ? ` · ${datos.usados}` : ''}`;
}

export function notaAlmacenamiento(estimate: { usage?: number } | undefined): string {
  return estimate?.usage ? `${mb(estimate.usage)} usados` : '';
}

/**
 * Descargas directas (Binance, FXAbsolute).
 *
 * El panel elige fuente, busca activos y descarga 30 días de M1. Todo respeta
 * el permiso de descarga del derecho vigente.
 */

import type { Dep } from '../../app/ports';
import {
  downloadDataset,
  getCatalog,
  IndexedDbM1Store,
  type MarketDataSource,
  type SourceId,
} from '../../data/sources';
import * as store from '../../data/db';
import { num, t } from '../../i18n/t.ts';
import { escapeAttr, escapeHtml } from '../../shared/html';

/** Fuentes con descarga directa; MT5 tiene su propio asistente. */
const DL_SOURCES: SourceId[] = ['binance', 'fxabsolute'];
/** Días de M1 por descarga: ~43.200 velas, unos 14 MB. */
const DL_DAYS = 30;

export function crearDescargas(ctx: Dep): {
  abrir(): void;
  montar(): void;
} {
  let dlSourceId: SourceId = 'binance';
  let dlBusy = false;

  function fuente(): MarketDataSource | null {
    return getCatalog().get(dlSourceId) ?? null;
  }

  /** Pinta los botones de fuente y el aviso de licencia de la elegida. */
  function renderSources(): void {
    const { dom, entitlement } = ctx();
    // Fase 2 cupo Esencial: solo Binance (sin descarga plena).
    const permisosDl = entitlement.permisos();
    const soloBinance = permisosDl.descargarUno && !permisosDl.descargar;
    if (soloBinance) dlSourceId = 'binance';
    const fuentesVisibles = soloBinance ? DL_SOURCES.filter((id) => id === 'binance') : DL_SOURCES;
    dom.dlSources.innerHTML = fuentesVisibles.map((id) => {
      const source = getCatalog().get(id);
      if (!source) return '';
      const activo = id === dlSourceId ? ' active' : '';
      return `<button class="dl-source${activo}" data-source="${id}">${escapeHtml(source.label)}</button>`;
    }).join('');

    const source = fuente();
    if (!source) {
      dom.dlLicense.textContent = t('dl.sinFuente');
      return;
    }
    const lic = source.license();
    const uso = t(lic.commercialUse ? 'dl.comercial' : 'dl.soloPersonal');
    dom.dlLicense.textContent = `${t('dl.fuente', { nombre: lic.name, uso })}. ${lic.attribution ?? ''}`.trim();
  }

  /** Lista los activos que ofrece la fuente para la búsqueda pedida. */
  async function renderResults(query: string): Promise<void> {
    const { dom } = ctx();
    const source = fuente();
    if (!source) return;

    dom.dlResults.innerHTML = `<p class="empty-note">${t('dl.buscando')}</p>`;
    try {
      const found = await source.searchInstruments(query);
      dom.dlResults.innerHTML = found.length
        ? found
            .map(
              (item) =>
                `<button class="dl-item" data-symbol="${escapeAttr(item.symbol)}"><b>${escapeHtml(item.symbol)}</b><span>${escapeHtml(item.label)}</span></button>`,
            )
            .join('')
        : `<p class="empty-note">${t('dl.sinResultados')}</p>`;
    } catch {
      dom.dlResults.innerHTML = `<p class="empty-note">${t('dl.errorFuente')}</p>`;
    }
  }

  /** Descarga 30 días de M1 y los guarda como dataset con su licencia. */
  async function start(symbol: string): Promise<void> {
    const { dom, entitlement, library, shell } = ctx();
    const permisosDl = entitlement.permisos();
    if (!permisosDl.descargar && !permisosDl.descargarUno) {
      shell.toast(t('dl.modoLectura'));
      return;
    }
    // Fase 2 cupo Esencial: solo Binance y 1 solo símbolo ya guardado de
    // Binance (mismo símbolo = refresco permitido; otro = hay que borrar).
    if (permisosDl.descargarUno && !permisosDl.descargar) {
      if (dlSourceId !== 'binance') {
        shell.toast(t('lectura.cupoBinanceFuente'));
        return;
      }
      const guardadosBinance = (await store.listDatasets()).filter(
        (record) => record.sourceId === 'binance',
      );
      if (guardadosBinance.length > 0 && !guardadosBinance.some((record) => record.symbol === symbol)) {
        shell.toast(t('lectura.cupoBinance'));
        return;
      }
    }
    const source = fuente();
    if (!source || dlBusy) return;

    dlBusy = true;
    dom.dlProgress.hidden = false;
    dom.dlBar.removeAttribute('value'); // indeterminada: no sabemos cuántas velas habrá
    dom.dlStatus.style.color = '';
    dom.dlStatus.textContent = t('dl.descargando', { symbol });

    try {
      const { record } = await downloadDataset({
        source,
        symbol,
        days: DL_DAYS,
        store: new IndexedDbM1Store(),
        onProgress: ({ bars }) => {
          dom.dlStatus.textContent = t('dl.velas', { symbol, n: num(bars) });
        },
      });

      await store.saveDataset(record);
      dom.dlStatus.textContent = t('dl.listo', {
        symbol,
        n: num(record.count),
        dias: DL_DAYS,
      });
      shell.toast(t('dl.guardado', { symbol }));
      await library.render();
    } catch (error) {
      dom.dlStatus.style.color = 'var(--down, #f44336)';
      dom.dlStatus.textContent = `❌ ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      dlBusy = false;
    }
  }

  function abrir(): void {
    const { dom, entitlement, shell } = ctx();
    const permisosDl = entitlement.permisos();
    if (!permisosDl.descargar && !permisosDl.descargarUno) {
      shell.toast(t('dl.modoLectura'));
      return;
    }
    renderSources();
    dom.dlQuery.value = '';
    dom.dlProgress.hidden = true;
    dom.dl.showModal();
    void renderResults('');
  }

  function montar(): void {
    const { dom } = ctx();
    dom.dlClose.addEventListener('click', () => dom.dl.close());
    dom.dlDone.addEventListener('click', () => dom.dl.close());
    dom.dlSources.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-source]');
      const id = btn?.dataset.source;
      if (id !== 'binance' && id !== 'fxabsolute') return;
      dlSourceId = id;
      renderSources();
      void renderResults(dom.dlQuery.value);
    });
    dom.dlResults.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-symbol]');
      const symbol = btn?.dataset.symbol;
      if (symbol) void start(symbol);
    });
    dom.dlForm.addEventListener('submit', (event) => {
      event.preventDefault();
      void renderResults(dom.dlQuery.value);
    });
  }

  return { abrir, montar };
}

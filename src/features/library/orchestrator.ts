/**
 * Orquestador de la biblioteca.
 *
 * Lista los activos guardados, gestiona los ajustes corporativos pendientes y
 * cambia el activo. No carga datos: el swap lo hace el gráfico cuando el
 * orquestador le pasa el dataset.
 */

import type { Dep, LibraryApi } from '../../app/ports';
import type { CorporateAction } from '../../data/db';
import { t } from '../../i18n/t.ts';
import {
  notaAlmacenamiento,
  renderBiblioteca,
  renderCorporate,
} from './view';

export function crearBiblioteca(ctx: Dep): LibraryApi {
  async function render(): Promise<void> {
    const { dom, estado, store } = ctx();
    renderCorporate(dom, estado.get().pendingCorporate);
    const list = await store.listDatasets();
    const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
    renderBiblioteca(dom, {
      datasets: list,
      activo: estado.get().dataset?.symbol,
      usados: notaAlmacenamiento(estimate),
    });
  }

  function abrir(): void {
    const { dom } = ctx();
    dom.lib.showModal();
    void render();
  }

  async function activar(symbol: string): Promise<void> {
    const { dom, chart, estado } = ctx();
    if (!symbol || symbol === estado.get().dataset?.symbol) {
      dom.lib.close();
      return;
    }
    if (!(await chart.activar(symbol))) return;
    dom.lib.close();
    await render();
  }

  async function borrar(symbol: string): Promise<void> {
    const { chart, estado, store } = ctx();
    if (!window.confirm(`¿Borrar ${symbol} del móvil? Se pueden volver a importar los archivos.`))
      return;
    const wasActive = symbol === estado.get().dataset?.symbol;
    await store.deleteDataset(symbol);
    const rest = await store.listDatasets();
    if (wasActive) {
      const next = rest[0];
      if (next) await chart.activar(next.symbol);
      else {
        await store.setMeta('active', '');
        chart.limpiar();
      }
    }
    await render();
  }

  async function borrarTodo(): Promise<void> {
    const { bus, chart, journal, store } = ctx();
    if (!window.confirm('¿Borrar todos los activos y el diario de este móvil?')) return;
    for (const item of await store.listDatasets()) await store.deleteDataset(item.symbol);
    await store.clearTrades();
    await store.setMeta('active', '');
    chart.limpiar();
    await journal.refreshBadge();
    await journal.render();
    await render();
    bus.emit('data:cleared', { motivo: 'biblioteca' });
  }

  function onCorporateClick(event: Event): void {
    const { estado, store } = ctx();
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const pendientes = estado.get().pendingCorporate;
    const removeId = target.dataset.corpDel;
    if (removeId) {
      const siguientes = pendientes.filter((a) => a.id !== removeId);
      estado.set({ pendingCorporate: siguientes });
      void store.setMeta('pendingCorporate', siguientes).then(() => render());
      return;
    }
    if (target.id !== 'corpAdd') return;

    const type = (document.getElementById('corpType') as HTMLSelectElement | null)?.value;
    const dateText = (document.getElementById('corpDate') as HTMLInputElement | null)?.value ?? '';
    const rawValue = (document.getElementById('corpValue') as HTMLInputElement | null)?.value ?? '';
    const value = Number.parseFloat(rawValue.replace(',', '.'));
    const date = Date.parse(`${dateText}T00:00:00Z`);
    if (!type || !Number.isFinite(date)) {
      ctx().shell.toast(t('corp.errFecha'));
      return;
    }
    if (!Number.isFinite(value)) {
      ctx().shell.toast(t('corp.errValor'));
      return;
    }
    if (type === 'split' && value <= 0) {
      ctx().shell.toast(t('corp.errRatio'));
      return;
    }
    if (type === 'dividend' && value < 0) {
      ctx().shell.toast(t('corp.errDividendo'));
      return;
    }
    if (type === 'rollover' && value === 0) {
      ctx().shell.toast(t('corp.errRollover'));
      return;
    }

    const id = `crp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const action: CorporateAction =
      type === 'split'
        ? { id, type: 'split', date, ratio: value }
        : type === 'dividend'
          ? { id, type: 'dividend', date, amount: value }
          : { id, type: 'rollover', date, adjustment: value };
    const siguientes = [...pendientes, action];
    estado.set({ pendingCorporate: siguientes });
    void store.setMeta('pendingCorporate', siguientes).then(() => render());
  }

  function montar(): void {
    const { dom, sources, entitlement } = ctx();
    dom.libBtn.addEventListener('click', () => abrir());
    dom.libClose.addEventListener('click', () => dom.lib.close());
    dom.corporate.addEventListener('click', onCorporateClick);
    dom.libImport.addEventListener('click', () => {
      dom.lib.close();
      dom.file.click();
    });
    dom.libDownload.addEventListener('click', async () => {
      try {
        await entitlement.refrescar();
      } catch {
        /* ignore */
      }
      const permisosLib = entitlement.permisos();
      if (!permisosLib.descargar && !permisosLib.descargarUno) {
        ctx().shell.toast(t('dl.modoLectura'));
        dom.lib.close();
        ctx().auth?.montar?.();
        return;
      }
      dom.lib.close();
      sources.abrirDescarga();
    });
    dom.libWipe.addEventListener('click', () => void borrarTodo());
    dom.libList.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const del = target.closest<HTMLButtonElement>('[data-del]');
      if (del?.dataset.del) {
        void borrar(del.dataset.del);
        return;
      }
      const sym = target.closest<HTMLButtonElement>('[data-sym]');
      if (sym?.dataset.sym) void activar(sym.dataset.sym);
    });
  }

  return { montar, abrir, render, activar, borrar };
}

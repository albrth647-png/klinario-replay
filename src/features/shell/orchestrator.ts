/**
 * Orquestador del marco.
 *
 * Dueño de la navegación, la home, el buscador rápido, los atajos, el idioma,
 * la PWA y el arranque de la vista inicial. No calcula datos: pide a cada
 * feature lo que muestra.
 */

import type { CorporateAction } from '../../data/db';
import type { Dep, ShellApi } from '../../app/ports';
import { iniciarHero3D } from '../../brand/hero3d';
import { registrarRecuperacionDeChunks, registrarServiceWorker } from '../../pwa/actualizacion';
import { cambiarIdioma, fecha, idioma, t } from '../../i18n/t.ts';
import { IDIOMAS, type Idioma } from '../../i18n/claves.ts';
import { computeStats, formatSigned } from '../journal';
import {
  aplicarVista,
  ocultarProgreso,
  pintarCmdk,
  pintarHome,
  pintarIdiomas,
  progreso,
  toast,
  VISTAS,
  type ItemCmdk,
} from './view';

export function crearShell(ctx: Dep): ShellApi {
  let cmdkItems: ItemCmdk[] = [];
  let cmdkFiltered: ItemCmdk[] = [];
  let cmdkActive = 0;

  function vistaActual(): string {
    return ctx().estado.get().vista;
  }

  function vistaDesdeHash(): string {
    const raw = window.location.hash.replace(/^#/, '').trim();
    return VISTAS.has(raw) ? raw : '';
  }

  function vista(nombre: string): void {
    const { dom, estado, store, journal, license } = ctx();
    if (!VISTAS.has(nombre)) nombre = 'inicio';
    estado.set({ vista: nombre });
    aplicarVista(dom, nombre);
    void store.setMeta('lastView', nombre).catch(() => undefined);
    if (window.location.hash !== `#${nombre}`) {
      window.location.hash = `#${nombre}`;
    }
    if (nombre === 'grafico') {
      // El gráfico se inicializó oculto; forzamos recálculo de tamaño.
      window.setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
    }
    if (nombre === 'inicio') void renderHome();
    if (nombre === 'licencia') void license.renderVista();
    if (nombre === 'diario') void journal.renderCoach();
  }

  async function renderHome(): Promise<void> {
    const { store, journal, license } = ctx();
    const datasets = await store.listDatasets();
    const activeMeta = await store.getMeta<string>('active');
    const chosen =
      (activeMeta ? datasets.find((d) => d.symbol === activeMeta) : undefined) ??
      datasets[0] ??
      null;
    const trades = await store.listTrades();
    const s = computeStats(trades, journal.capital());

    let licText = t('coach.sinDatos');
    try {
      const e = await license.estado();
      if (e.estado === 'prueba') licText = t('coach.prueba', { n: e.diasRestantes });
      else if (e.estado === 'licencia')
        licText = t('coach.licenciaHasta', { fecha: fecha(e.expiresAt) });
      else licText = t('coach.modoLectura');
    } catch {
      licText = t('coach.sinDatos');
    }

    const storedAccount = await store.getMeta<string>('accountCurrency');
    pintarHome({
      chosen,
      datasets: datasets.length,
      trades: trades.length,
      neto: formatSigned(s.net),
      licText,
      account: storedAccount || 'USD',
    });
  }

  async function populateCmdk(): Promise<void> {
    const { store, license, library } = ctx();
    const datasets = await store.listDatasets();
    const sections: ItemCmdk[] = [
      { label: t('nav.inicio'), hint: t('cmdk.inicioHint'), run: () => vista('inicio') },
      { label: t('nav.grafico'), hint: t('cmdk.graficoHint'), run: () => vista('grafico') },
      { label: t('nav.diario'), hint: t('cmdk.diarioHint'), run: () => vista('diario') },
      { label: t('nav.biblioteca'), hint: t('cmdk.bibliotecaHint'), run: () => vista('biblioteca') },
      { label: t('card.licencia'), hint: t('cmdk.licenciaHint'), run: () => void license.abrir() },
      { label: t('nav.mas'), hint: t('cmdk.ajustesHint'), run: () => vista('ajustes') },
    ];
    const assets: ItemCmdk[] = datasets.map((d) => ({
      label: d.symbol,
      hint: t('cmdk.activo'),
      run: () => void library.activar(d.symbol),
    }));
    cmdkItems = [...sections, ...assets];
  }

  function renderCmdkList(filter: string): void {
    const { dom } = ctx();
    const q = filter.trim().toLowerCase();
    cmdkFiltered = cmdkItems.filter(
      (i) => !q || i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q),
    );
    if (cmdkActive >= cmdkFiltered.length) cmdkActive = Math.max(0, cmdkFiltered.length - 1);
    pintarCmdk(dom, cmdkFiltered, cmdkActive);
  }

  function closeCmdk(): void {
    ctx().dom.cmdk.hidden = true;
  }

  async function openCmdk(): Promise<void> {
    const { dom } = ctx();
    dom.cmdk.hidden = false;
    dom.cmdkInput.value = '';
    dom.cmdkInput.focus();
    cmdkActive = 0;
    await populateCmdk();
    renderCmdkList('');
  }

  function selectCmdkItem(idx: number): void {
    const item = cmdkFiltered[idx];
    if (!item) return;
    closeCmdk();
    item.run();
  }

  function montarSelectorIdioma(): void {
    const select = document.getElementById('selectorIdioma') as HTMLSelectElement | null;
    if (!select) return;
    pintarIdiomas(select, IDIOMAS, idioma());
    select.addEventListener('change', () => {
      cambiarIdioma(select.value as Idioma);
    });
    // Cambiar de idioma repinta el HTML estático y, aquí, lo que se genera por
    // código: tarjetas de inicio, buscador rápido, diario, licencia y gráfico.
    document.addEventListener('idioma', () => {
      const { chart, journal, license, estado } = ctx();
      pintarIdiomas(select, IDIOMAS, idioma());
      void renderHome();
      void populateCmdk();
      void journal.render();
      void license.renderVista();
      const subtitulo = estado.get().dataset;
      if (subtitulo) chart.actualizarSubtitulo(subtitulo);
    });
  }

  async function setupNativeShell(): Promise<void> {
    const capacitor = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
      .Capacitor;
    if (!capacitor?.isNativePlatform?.()) return;
    document.body.classList.add('native');
    try {
      const { StatusBar, Style } = await import('@capacitor/status-bar');
      await StatusBar.setOverlaysWebView({ overlay: false });
      await StatusBar.setBackgroundColor({ color: '#0b0e13' });
      await StatusBar.setStyle({ style: Style.Dark });
    } catch {
      // Sin plugin: el CSS ya reserva el hueco de la barra de estado.
    }
  }

  function montar(): void {
    const { dom, journal, license, library, sources } = ctx();

    document.querySelectorAll<HTMLButtonElement>('.bn-item[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.view;
        if (view) vista(view);
      });
    });
    dom.btnMas.addEventListener('click', () => {
      dom.masMenu.hidden = !dom.masMenu.hidden;
    });
    dom.masMenu.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        if (action === 'license') {
          dom.masMenu.hidden = true;
          void license.abrir();
          return;
        }
        const view = btn.dataset.view;
        if (view) vista(view);
      });
    });
    dom.licenseBtn.addEventListener('click', () => void license.abrir());
    dom.btnOpenBiblioteca.addEventListener('click', () => library.abrir());
    dom.btnOpenLicencia.addEventListener('click', () => void license.abrir());
    dom.btnOpenDiario.addEventListener('click', () => journal.abrir());

    window.addEventListener('hashchange', () => {
      const fromHash = vistaDesdeHash();
      if (fromHash) vista(fromHash);
    });

    document.getElementById('homeHero')?.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>(
        'button[data-view], button[data-action]',
      );
      if (!btn) return;
      const view = btn.dataset.view;
      if (view) {
        vista(view);
        return;
      }
      if (btn.dataset.action === 'pick') dom.file.click();
    });

    document.getElementById('homeCards')?.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>(
        'button[data-view], button[data-action]',
      );
      if (!btn) return;
      const view = btn.dataset.view;
      if (view) {
        vista(view);
        return;
      }
      const action = btn.dataset.action;
      if (action === 'download') {
        dom.lib.close();
        sources.abrirDescarga();
      } else if (action === 'license') {
        void license.abrir();
      }
    });

    // Búsqueda rápida ⌘K / Ctrl+K. En captura y con stopPropagation para que
    // el widget no abra su propia paleta encima (su backdrop tapaba la cabecera).
    document.addEventListener('keydown', (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        event.stopPropagation();
        if (dom.cmdk.hidden) void openCmdk();
        else closeCmdk();
        return;
      }
      if (dom.cmdk.hidden) return;
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        closeCmdk();
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        cmdkActive = Math.min(cmdkActive + 1, cmdkFiltered.length - 1);
        renderCmdkList(dom.cmdkInput.value);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        cmdkActive = Math.max(cmdkActive - 1, 0);
        renderCmdkList(dom.cmdkInput.value);
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        selectCmdkItem(cmdkActive);
        return;
      }
    }, true);
    dom.cmdkInput.addEventListener('input', () => renderCmdkList(dom.cmdkInput.value));
    dom.cmdkList.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('.cmdk-item');
      if (!btn) return;
      selectCmdkItem(Number(btn.dataset.idx));
    });
    dom.cmdk.addEventListener('click', (event) => {
      if (event.target === dom.cmdk) closeCmdk();
    });
  }

  async function iniciar(): Promise<void> {
    const { dom, estado, store, chart, journal, license } = ctx();
    registrarRecuperacionDeChunks();
    void setupNativeShell();

    await journal.hidratar();
    await journal.refreshBadge();

    const storedPending = await store.getMeta<CorporateAction[]>('pendingCorporate');
    if (Array.isArray(storedPending)) estado.set({ pendingCorporate: storedPending });

    const active = await store.getMeta<string>('active');
    const datasets = await store.listDatasets();
    const chosen = (active && datasets.find((d) => d.symbol === active)) ?? datasets[0];
    if (chosen) await chart.cargar(chosen);
    else dom.empty.hidden = false;

    // Gating por derecho de uso: fail-closed. Si el registro no se puede leer,
    // la app sigue abierta pero sin replay, descarga, exportación ni coach.
    await license.refrescar();

    // Vista inicial: hash > última vista guardada > inicio.
    const storedLastView = await store.getMeta<string>('lastView');
    const initialFromHash = vistaDesdeHash();
    const initialView =
      initialFromHash ||
      (typeof storedLastView === 'string' && storedLastView ? storedLastView : 'inicio');
    vista(initialView);
    montarSelectorIdioma();
    iniciarHero3D();

    if (import.meta.env.PROD) {
      const solicitarActualizacion = registrarServiceWorker({
        mostrar: () => {
          dom.pwaUpdate.hidden = false;
        },
        ocupado: () => {
          dom.pwaUpdateBtn.disabled = true;
          dom.pwaUpdateBtn.textContent = t('pwa.actualizando');
        },
      });
      dom.pwaUpdateBtn.addEventListener('click', () => solicitarActualizacion?.());
    }
  }

  return {
    montar,
    iniciar,
    vista,
    vistaActual,
    toast: (mensaje) => toast(ctx().dom, mensaje),
    progreso: (texto) => progreso(ctx().dom, texto),
    ocultarProgreso: () => ocultarProgreso(ctx().dom),
  };
}

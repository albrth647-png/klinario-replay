/**
 * Barra flotante de herramientas del gráfico.
 *
 * Es el único punto para Replay, Operar, Script, Captura, Coach y Diario.
 * La barra se arrastra y se pega a cualquier borde del gráfico; el panel de
 * operaciones se abre pegado a ella y calcula lotaje/riesgo en el cliente.
 */

import type { InstrumentSpec } from '../../data/instruments';
import type { OrdenMercado, ResultadoOrden } from '../../app/ports';
import { locale, t } from '../../i18n/t.ts';
import {
  contratoPorLote,
  lotesDesdeRiesgo,
  redondearLotes,
  riesgoDesdeLotes,
} from './riesgo';

export type ContextoDock = {
  symbol: string;
  price: number;
  spec: InstrumentSpec | null;
  capital: number;
};

export type AccionesDock = {
  alReplay(): void;
  alScript(): void;
  alCerrarScript(): void;
  alCaptura(): void;
  alCoach(): void;
  alDiario(): void;
  alEnviar(orden: OrdenMercado): Promise<ResultadoOrden>;
  contexto(): ContextoDock;
  aviso(mensaje: string): void;
};

export type VistaDock = {
  setVisible(visible: boolean): void;
  toggleOperacion(): void;
  abrirOperacion(): void;
  cerrarOperacion(): void;
  actualizarPrecio(precio: number): void;
  reposicionar(): void;
};

type Borde = 'top' | 'bottom' | 'left' | 'right';

type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };

const CLAVE_POS = 'klinario:dock:pos';
const CLAVE_CAPITAL = 'klinario:trade:capital';
/** Deja libre la barra interna del gráfico y su leyenda. */
const MARGEN_SUPERIOR = 82;

const ICONO_REPLAY = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>`;
const ICONO_OPERAR = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17V9m0 0L4 12m3-3l3 3"/><path d="M17 7v8m0 0l3-3m-3 3l-3-3"/></svg>`;
const ICONO_SCRIPT = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h2M16 4h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-2M10 9l-2 3 2 3M14 9l2 3-2 3"/></svg>`;
const ICONO_CAPTURA = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13.5" r="3.2"/></svg>`;
const ICONO_COACH = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.7 4.3L18 9l-4.3 1.7L12 15l-1.7-4.3L6 9l4.3-1.7z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>`;
const ICONO_DIARIO = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z"/><path d="M5 18h14M9 8h6M9 12h6"/></svg>`;
const ICONO_GRIP = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></svg>`;

function clamp(valor: number, min: number, max: number): number {
  return Math.min(Math.max(valor, min), max);
}

function leerCapital(): number {
  try {
    const crudo = Number(localStorage.getItem(CLAVE_CAPITAL));
    return Number.isFinite(crudo) && crudo > 0 ? crudo : 0;
  } catch {
    return 0;
  }
}

function guardarCapital(valor: number): void {
  try {
    localStorage.setItem(CLAVE_CAPITAL, String(valor));
  } catch {
    // Sin almacenamiento: el capital vive solo en esta sesión.
  }
}

function leerPosicion(): { edge: Borde; ratio: number } {
  try {
    const crudo = JSON.parse(localStorage.getItem(CLAVE_POS) ?? '') as {
      edge?: unknown;
      ratio?: unknown;
    };
    const edge =
      crudo.edge === 'top' || crudo.edge === 'bottom' || crudo.edge === 'left' || crudo.edge === 'right'
        ? crudo.edge
        : 'top';
    const ratio =
      typeof crudo.ratio === 'number' && Number.isFinite(crudo.ratio)
        ? clamp(crudo.ratio, 0, 1)
        : 0.5;
    return { edge, ratio };
  } catch {
    return { edge: 'top', ratio: 0.5 };
  }
}

function guardarPosicion(edge: Borde, ratio: number): void {
  try {
    localStorage.setItem(CLAVE_POS, JSON.stringify({ edge, ratio }));
  } catch {
    // La posición se pierde al recargar, pero la barra sigue funcionando.
  }
}

export function crearVistaDock(acciones: AccionesDock): VistaDock {
  const posicion = leerPosicion();
  let edge: Borde = posicion.edge;
  let ratio = posicion.ratio;

  const root = document.createElement('aside');
  root.id = 'chartDock';
  root.className = 'chart-dock';
  root.hidden = true;
  root.dataset.edge = edge;
  root.setAttribute('aria-label', t('dock.aria'));
  root.innerHTML = `
    <button type="button" class="dock-grip" id="dockGrip" aria-label="${t('dock.mover')}" title="${t('dock.mover')}">${ICONO_GRIP}</button>
    <div class="dock-tools" role="toolbar" aria-label="${t('dock.aria')}">
      <button type="button" class="dock-btn" data-dock="replay" aria-label="${t('dock.replay')}" title="${t('dock.replay')}">${ICONO_REPLAY}<span>${t('dock.replay')}</span></button>
      <button type="button" class="dock-btn" data-dock="trade" aria-label="${t('dock.operar')}" title="${t('dock.operar')}" aria-controls="tradePanel" aria-expanded="false">${ICONO_OPERAR}<span>${t('dock.operar')}</span></button>
      <button type="button" class="dock-btn" data-dock="script" aria-label="${t('dock.script')}" title="${t('dock.script')}">${ICONO_SCRIPT}<span>${t('dock.script')}</span></button>
      <button type="button" class="dock-btn" data-dock="capture" aria-label="${t('dock.captura')}" title="${t('dock.captura')}">${ICONO_CAPTURA}<span>${t('dock.captura')}</span></button>
      <button type="button" class="dock-btn" data-dock="coach" aria-label="${t('dock.coach')}" title="${t('dock.coach')}">${ICONO_COACH}<span>${t('dock.coach')}</span></button>
      <button type="button" class="dock-btn" data-dock="diario" aria-label="${t('dock.diario')}" title="${t('dock.diario')}">${ICONO_DIARIO}<span>${t('dock.diario')}</span></button>
    </div>`;
  document.body.append(root);

  const panel = document.createElement('section');
  panel.id = 'tradePanel';
  panel.className = 'trade-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', t('trade.titulo'));
  panel.innerHTML = `
    <header class="trade-head">
      <div class="trade-title">
        <strong id="dpSymbol">—</strong>
        <span id="dpEntry" class="trade-entry">—</span>
      </div>
      <button type="button" class="icon trade-close" id="dpClose" aria-label="${t('lib.cerrar')}">
        <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      </button>
    </header>
    <div class="trade-side" role="group" aria-label="${t('trade.titulo')}">
      <button type="button" data-side="sell" id="dpSell">${t('trade.vender')}</button>
      <button type="button" data-side="buy" id="dpBuy">${t('trade.comprar')}</button>
    </div>
    <div class="trade-grid">
      <label>${t('trade.capital')}
        <input id="dpCapital" type="number" inputmode="decimal" min="1" step="1" />
      </label>
      <label>${t('trade.riesgo')}
        <span class="trade-risk-row">
          <input id="dpRisk" type="number" inputmode="decimal" min="0" step="0.01" />
          <select id="dpRiskUnit" aria-label="${t('trade.riesgo')}">
            <option value="pct">%</option>
            <option value="usd">$</option>
          </select>
        </span>
      </label>
    </div>
    <div class="trade-grid">
      <label>${t('trade.stop')}
        <input id="dpSl" type="number" inputmode="decimal" />
        <small id="dpSlInfo"></small>
      </label>
      <label>${t('trade.target')}
        <input id="dpTp" type="number" inputmode="decimal" />
        <small id="dpTpInfo"></small>
      </label>
    </div>
    <div class="trade-lot-row">
      <label>${t('trade.lotaje')}
        <input id="dpLots" type="number" inputmode="decimal" min="0.01" step="0.01" />
      </label>
      <button type="button" class="ghost trade-auto" id="dpAuto" hidden>${t('trade.auto')}</button>
    </div>
    <div class="trade-quick" id="dpQuick">
      <button type="button" data-lot="0.01">0.01</button>
      <button type="button" data-lot="0.05">0.05</button>
      <button type="button" data-lot="0.1">0.10</button>
      <button type="button" data-lot="0.5">0.50</button>
      <button type="button" data-lot="1">1.00</button>
    </div>
    <div class="trade-summary">
      <span>${t('trade.riesgo')} <b id="dpRiskOut">$0.00</b></span>
      <span>${t('trade.beneficio')} <b id="dpRewardOut">$0.00</b></span>
      <span>R:R <b id="dpRr">—</b></span>
    </div>
    <p class="trade-error" id="dpError" role="status" aria-live="polite"></p>
    <button type="button" class="trade-submit" id="dpSubmit">${t('trade.comprar')}</button>
    <p class="trade-note">${t('trade.simulada')}</p>`;
  document.body.append(panel);

  function nodo<T extends HTMLElement>(selector: string): T {
    const el = panel.querySelector<T>(selector);
    if (!el) throw new Error(`Falta ${selector} en el panel de operaciones`);
    return el;
  }

  const dpSymbol = nodo<HTMLElement>('#dpSymbol');
  const dpEntry = nodo<HTMLElement>('#dpEntry');
  const dpClose = nodo<HTMLButtonElement>('#dpClose');
  const dpSell = nodo<HTMLButtonElement>('#dpSell');
  const dpBuy = nodo<HTMLButtonElement>('#dpBuy');
  const dpCapital = nodo<HTMLInputElement>('#dpCapital');
  const dpRisk = nodo<HTMLInputElement>('#dpRisk');
  const dpRiskUnit = nodo<HTMLSelectElement>('#dpRiskUnit');
  const dpSl = nodo<HTMLInputElement>('#dpSl');
  const dpTp = nodo<HTMLInputElement>('#dpTp');
  const dpSlInfo = nodo<HTMLElement>('#dpSlInfo');
  const dpTpInfo = nodo<HTMLElement>('#dpTpInfo');
  const dpLots = nodo<HTMLInputElement>('#dpLots');
  const dpAuto = nodo<HTMLButtonElement>('#dpAuto');
  const dpQuick = nodo<HTMLElement>('#dpQuick');
  const dpRiskOut = nodo<HTMLElement>('#dpRiskOut');
  const dpRewardOut = nodo<HTMLElement>('#dpRewardOut');
  const dpRr = nodo<HTMLElement>('#dpRr');
  const dpError = nodo<HTMLElement>('#dpError');
  const dpSubmit = nodo<HTMLButtonElement>('#dpSubmit');

  const botonTrade = root.querySelector<HTMLButtonElement>('[data-dock="trade"]');
  const grip = root.querySelector<HTMLButtonElement>('#dockGrip');

  let abierto = false;
  let side: 'buy' | 'sell' = 'buy';
  let simbolo = '';
  let spec: InstrumentSpec | null = null;
  let entry = 0;
  let sl = 0;
  let tp = 0;
  let lots = 0.1;
  let capital = leerCapital();
  let capitalTocado = capital > 0;
  let riesgoValor = 1;
  let riesgoUnidad: 'pct' | 'usd' = 'pct';
  let lotesManuales = false;
  let preciosTocados = false;
  let enviando = false;

  const fmt = new Intl.NumberFormat(locale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  function dinero(valor: number): string {
    return `$${fmt.format(Number.isFinite(valor) ? valor : 0)}`;
  }

  function decimalesPrecio(): number {
    const paso = spec?.tickSize ?? 0.01;
    return clamp(Math.ceil(-Math.log10(paso)), 0, 8);
  }

  function precio(valor: number): string {
    return Number.isFinite(valor) ? valor.toFixed(decimalesPrecio()) : '—';
  }

  function esForex(): boolean {
    return spec?.assetClass === 'forex';
  }

  function contrato(): number {
    return contratoPorLote(spec?.assetClass);
  }

  function conversion(): number {
    if (!spec) return 1;
    if (spec.currency === 'USD') return 1;
    if (entry > 0 && spec.symbol.toUpperCase().startsWith('USD')) return 1 / entry;
    return 1;
  }

  function pip(): number {
    return spec?.tickSize ?? 0.0001;
  }

  function etiquetaDistancia(): string {
    return esForex() ? t('trade.pips') : t('trade.puntos');
  }

  function setValor(input: HTMLInputElement, valor: string): void {
    if (document.activeElement !== input) input.value = valor;
  }

  function limpiarError(): void {
    dpError.textContent = '';
    dpError.classList.remove('on');
  }

  function mostrarError(mensaje: string): void {
    dpError.textContent = mensaje;
    dpError.classList.add('on');
  }

  function datosRiesgo() {
    return {
      entry,
      stop: sl,
      contractSize: contrato(),
      conversion: conversion(),
    };
  }

  function motivoInvalido(): string | null {
    if (!spec) return t('trade.sinDatos');
    if (!(entry > 0)) return t('trade.sinPrecio');
    if (!(lots > 0)) return t('trade.errorCantidad');
    if (!(sl > 0) || !(tp > 0)) return t('trade.errorNiveles');
    if (side === 'buy' && !(sl < entry && tp > entry)) return t('trade.errorNivelesCompra');
    if (side === 'sell' && !(sl > entry && tp < entry)) return t('trade.errorNivelesVenta');
    return null;
  }

  function render(): void {
    if (!spec) return;

    dpSymbol.textContent = simbolo || spec.symbol;
    dpEntry.textContent = precio(entry);
    dpSell.classList.toggle('active', side === 'sell');
    dpBuy.classList.toggle('active', side === 'buy');
    dpSell.setAttribute('aria-pressed', String(side === 'sell'));
    dpBuy.setAttribute('aria-pressed', String(side === 'buy'));
    dpSubmit.dataset.side = side;

    setValor(dpCapital, capital > 0 ? String(Math.round(capital * 100) / 100) : '');
    setValor(dpRisk, riesgoValor > 0 ? riesgoValor.toFixed(2) : '');
    dpRiskUnit.value = riesgoUnidad;

    if (!lotesManuales) {
      const objetivo = riesgoUnidad === 'pct' ? (capital * riesgoValor) / 100 : riesgoValor;
      lots = redondearLotes(lotesDesdeRiesgo(objetivo, datosRiesgo()));
    } else {
      const riesgo = riesgoDesdeLotes(lots, datosRiesgo());
      riesgoValor =
        riesgoUnidad === 'pct' ? (capital > 0 ? (riesgo / capital) * 100 : 0) : riesgo;
      setValor(dpRisk, riesgoValor > 0 ? riesgoValor.toFixed(2) : '');
    }

    setValor(dpLots, lots > 0 ? lots.toFixed(2) : '');
    setValor(dpSl, sl > 0 ? precio(sl) : '');
    setValor(dpTp, tp > 0 ? precio(tp) : '');
    dpSl.step = String(pip());
    dpTp.step = String(pip());

    const distSl = Math.abs(entry - sl) / pip();
    const distTp = Math.abs(tp - entry) / pip();
    dpSlInfo.textContent = `${precio(sl)} · ${distSl.toFixed(1)} ${etiquetaDistancia()}`;
    dpTpInfo.textContent = `${precio(tp)} · ${distTp.toFixed(1)} ${etiquetaDistancia()}`;

    const riesgo = riesgoDesdeLotes(lots, datosRiesgo());
    const beneficio = lots * Math.abs(tp - entry) * contrato() * conversion();
    dpRiskOut.textContent = dinero(riesgo);
    dpRewardOut.textContent = dinero(beneficio);
    dpRr.textContent = riesgo > 0 ? `1:${(beneficio / riesgo).toFixed(2)}` : '—';

    const cantidad = esForex()
      ? `${lots.toFixed(2)} ${t('trade.lotes')}`
      : `${lots.toFixed(2)} ${t('trade.unidades')}`;
    dpSubmit.textContent =
      side === 'buy'
        ? t('trade.enviarCompra', { cantidad, symbol: simbolo || spec.symbol })
        : t('trade.enviarVenta', { cantidad, symbol: simbolo || spec.symbol });

    const motivo = motivoInvalido();
    dpSubmit.disabled = Boolean(motivo) || enviando;
    if (motivo) mostrarError(motivo);
    else if (!dpError.classList.contains('on')) dpError.textContent = '';

    dpAuto.hidden = !lotesManuales;
    dpQuick.querySelectorAll<HTMLButtonElement>('[data-lot]').forEach((btn) => {
      const valor = Number(btn.dataset.lot);
      btn.classList.toggle('active', Math.abs(valor - lots) < 0.0005 && lotesManuales);
    });
  }

  function rectGrafico(): Rect {
    const chart = document.getElementById('chart');
    const r = chart?.getBoundingClientRect();
    if (r && r.width > 0 && r.height > 0) {
      // La barra inferior no forma parte del área útil: el dock y su panel
      // se quedan por encima para no taparla.
      const nav = document.getElementById('bottomNav')?.getBoundingClientRect();
      const bottom = nav && nav.top > r.top ? Math.min(r.bottom, nav.top) : r.bottom;
      return {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom,
        width: r.width,
        height: Math.max(0, bottom - r.top),
      };
    }
    return {
      left: 8,
      top: 8,
      right: window.innerWidth - 8,
      bottom: window.innerHeight - 8,
      width: window.innerWidth - 16,
      height: window.innerHeight - 16,
    };
  }

  function aplicarPosicion(): void {
    if (root.hidden) return;
    const r = rectGrafico();
    root.dataset.edge = edge;
    const w = root.offsetWidth;
    const h = root.offsetHeight;

    if (edge === 'top' || edge === 'bottom') {
      const minLeft = r.left + 8;
      const maxLeft = Math.max(minLeft, r.right - w - 8);
      root.style.left = `${minLeft + (maxLeft - minLeft) * ratio}px`;
      root.style.top =
        edge === 'top'
          ? `${Math.min(Math.max(r.top + MARGEN_SUPERIOR, r.top + 8), Math.max(r.top + 8, r.bottom - h - 8))}px`
          : `${Math.max(r.top + 8, r.bottom - h - 12)}px`;
    } else {
      const minTop = r.top + MARGEN_SUPERIOR;
      const maxTop = Math.max(minTop, r.bottom - h - 12);
      root.style.top = `${minTop + (maxTop - minTop) * ratio}px`;
      root.style.left =
        edge === 'left'
          ? `${r.left + 8}px`
          : `${Math.max(r.left + 8, r.right - w - 8)}px`;
    }

    if (abierto) posicionarPanel();
  }

  function posicionarPanel(): void {
    if (panel.hidden) return;
    const r = rectGrafico();
    const d = root.getBoundingClientRect();
    const anchoMax = Math.min(360, r.width - 16);
    let left = 0;
    let top = 0;

    if (edge === 'left' || edge === 'right') {
      const disponible =
        edge === 'left' ? r.right - (d.right + 8) - 8 : d.left - 8 - (r.left + 8);
      if (disponible >= 260) {
        // Cabe al lado de la barra: no la tapa.
        panel.style.width = `${Math.min(360, disponible)}px`;
        const pw = panel.offsetWidth;
        const ph = panel.offsetHeight;
        left = edge === 'left' ? d.right + 8 : d.left - pw - 8;
        top = d.top;
        if (edge === 'right' && left < r.left + 8) left = d.right + 8;
        left = clamp(left, r.left + 8, Math.max(r.left + 8, r.right - pw - 8));
        top = clamp(top, r.top + 8, Math.max(r.top + 8, r.bottom - ph - 8));
      } else {
        // Móvil estrecho: hoja inferior, como el Trade sheet de LuxAlgo.
        panel.style.width = `${anchoMax}px`;
        const ph = panel.offsetHeight;
        left = r.left + 8;
        top = Math.max(r.top + 8, r.bottom - ph - 8);
      }
    } else {
      panel.style.width = `${anchoMax}px`;
      const pw = panel.offsetWidth;
      const ph = panel.offsetHeight;
      if (edge === 'top') {
        top = d.bottom + 8;
        left = d.left + d.width / 2 - pw / 2;
        if (top + ph > r.bottom - 8) top = d.top - ph - 8;
      } else {
        top = d.top - ph - 8;
        left = d.left + d.width / 2 - pw / 2;
        if (top < r.top + 8) top = d.bottom + 8;
      }
      left = clamp(left, r.left + 8, Math.max(r.left + 8, r.right - pw - 8));
      top = clamp(top, r.top + 8, Math.max(r.top + 8, r.bottom - ph - 8));
    }

    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.style.maxHeight = `${Math.max(240, r.height - 24)}px`;
  }

  function fijarPreciosPorDefecto(): void {
    const paso = pip();
    const dir = side === 'buy' ? 1 : -1;
    sl = entry - dir * 20 * paso;
    tp = entry + dir * 40 * paso;
    preciosTocados = false;
  }

  function abrirOperacion(): void {
    const contexto = acciones.contexto();
    if (!contexto.spec || !(contexto.price > 0)) {
      acciones.aviso(t('trade.sinDatos'));
      return;
    }

    const cambioSimbolo = contexto.symbol !== simbolo;
    simbolo = contexto.symbol;
    spec = contexto.spec;
    entry = contexto.price;
    if (!capitalTocado && contexto.capital > 0) capital = contexto.capital;
    if (!(capital > 0)) capital = 1000;

    if (cambioSimbolo || !abierto) {
      lots = 0.1;
      lotesManuales = false;
      riesgoValor = 1;
      riesgoUnidad = 'pct';
      fijarPreciosPorDefecto();
    }

    abierto = true;
    panel.hidden = false;
    botonTrade?.classList.add('active');
    botonTrade?.setAttribute('aria-pressed', 'true');
    botonTrade?.setAttribute('aria-expanded', 'true');
    limpiarError();
    render();
    posicionarPanel();
  }

  function cerrarOperacion(): void {
    abierto = false;
    panel.hidden = true;
    botonTrade?.classList.remove('active');
    botonTrade?.setAttribute('aria-pressed', 'false');
    botonTrade?.setAttribute('aria-expanded', 'false');
    limpiarError();
  }

  function toggleOperacion(): void {
    if (abierto) cerrarOperacion();
    else abrirOperacion();
  }

  function actualizarPrecio(nuevo: number): void {
    if (!abierto || !Number.isFinite(nuevo) || nuevo <= 0) return;
    const delta = nuevo - entry;
    if (Math.abs(delta) < 1e-12) return;
    entry = nuevo;
    if (!preciosTocados) {
      sl += delta;
      tp += delta;
    }
    render();
  }

  function setVisible(visible: boolean): void {
    root.hidden = !visible;
    document.body.classList.toggle('dock-visible', visible);
    if (!visible) {
      cerrarOperacion();
      return;
    }
    requestAnimationFrame(aplicarPosicion);
  }

  // ── Interacciones de la barra ──────────────────────────────────────
  root.querySelectorAll<HTMLButtonElement>('[data-dock]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const accion = btn.dataset.dock;
      if (accion === 'replay') {
        cerrarOperacion();
        acciones.alCerrarScript();
        acciones.alReplay();
      } else if (accion === 'trade') {
        acciones.alCerrarScript();
        toggleOperacion();
      } else if (accion === 'script') {
        cerrarOperacion();
        acciones.alScript();
      } else if (accion === 'capture') {
        cerrarOperacion();
        acciones.alCerrarScript();
        acciones.alCaptura();
      } else if (accion === 'coach') {
        cerrarOperacion();
        acciones.alCerrarScript();
        acciones.alCoach();
      } else if (accion === 'diario') {
        cerrarOperacion();
        acciones.alCerrarScript();
        acciones.alDiario();
      }
    });
  });

  // ── Arrastre de la barra ──────────────────────────────────────────
  let arrastre: { id: number; x: number; y: number; left: number; top: number } | null = null;

  grip?.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    const r = root.getBoundingClientRect();
    arrastre = { id: event.pointerId, x: event.clientX, y: event.clientY, left: r.left, top: r.top };
    try {
      grip.setPointerCapture(event.pointerId);
    } catch {
      // Sin captura, el arrastre sigue mientras el puntero esté encima.
    }
    root.classList.add('dragging');
    cerrarOperacion();
  });

  grip?.addEventListener('pointermove', (event) => {
    if (!arrastre || event.pointerId !== arrastre.id) return;
    const r = rectGrafico();
    const w = root.offsetWidth;
    const h = root.offsetHeight;
    const left = clamp(arrastre.left + event.clientX - arrastre.x, r.left + 8, Math.max(r.left + 8, r.right - w - 8));
    const top = clamp(arrastre.top + event.clientY - arrastre.y, r.top + 8, Math.max(r.top + 8, r.bottom - h - 8));
    root.style.left = `${left}px`;
    root.style.top = `${top}px`;
  });

  function terminarArrastre(event: PointerEvent): void {
    if (!arrastre || event.pointerId !== arrastre.id) return;
    arrastre = null;
    root.classList.remove('dragging');
    try {
      grip?.releasePointerCapture(event.pointerId);
    } catch {
      // Ya no tenía la captura.
    }

    const r = rectGrafico();
    // Se elige el borde más cercano al punto donde se suelta, no al centro
    // de la barra: así soltar cerca del pie pega abajo aunque la barra sea
    // alta y su centro quede lejos.
    const distancias: Array<{ borde: Borde; d: number }> = [
      { borde: 'top', d: Math.abs(event.clientY - r.top) },
      { borde: 'bottom', d: Math.abs(r.bottom - event.clientY) },
      { borde: 'left', d: Math.abs(event.clientX - r.left) },
      { borde: 'right', d: Math.abs(r.right - event.clientX) },
    ];
    distancias.sort((a, b) => a.d - b.d);
    edge = distancias[0]?.borde ?? 'top';

    // La orientación cambia el ancho y el alto: se mide después de fijarla.
    root.dataset.edge = edge;
    const d = root.getBoundingClientRect();
    if (edge === 'top' || edge === 'bottom') {
      const min = r.left + 8;
      const max = Math.max(min, r.right - d.width - 8);
      ratio = clamp((d.left + d.width / 2 - min) / Math.max(1, max - min), 0, 1);
    } else {
      const min = r.top + MARGEN_SUPERIOR;
      const max = Math.max(min, r.bottom - d.height - 12);
      ratio = clamp((d.top + d.height / 2 - min) / Math.max(1, max - min), 0, 1);
    }
    guardarPosicion(edge, ratio);
    aplicarPosicion();
  }

  grip?.addEventListener('pointerup', terminarArrastre);
  grip?.addEventListener('pointercancel', terminarArrastre);
  grip?.addEventListener('lostpointercapture', () => {
    if (!arrastre) return;
    arrastre = null;
    root.classList.remove('dragging');
    aplicarPosicion();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !abierto) return;
    event.preventDefault();
    cerrarOperacion();
  });

  // ── Interacciones del panel ───────────────────────────────────────
  dpClose.addEventListener('click', cerrarOperacion);

  dpSell.addEventListener('click', () => {
    if (side === 'sell') return;
    side = 'sell';
    fijarPreciosPorDefecto();
    limpiarError();
    render();
  });
  dpBuy.addEventListener('click', () => {
    if (side === 'buy') return;
    side = 'buy';
    fijarPreciosPorDefecto();
    limpiarError();
    render();
  });

  dpCapital.addEventListener('input', () => {
    const valor = Number(dpCapital.value);
    capital = Number.isFinite(valor) && valor > 0 ? valor : 0;
    capitalTocado = true;
    guardarCapital(capital);
    limpiarError();
    render();
  });

  dpRiskUnit.addEventListener('change', () => {
    const anterior = riesgoUnidad === 'pct' ? (capital * riesgoValor) / 100 : riesgoValor;
    riesgoUnidad = dpRiskUnit.value === 'usd' ? 'usd' : 'pct';
    riesgoValor =
      riesgoUnidad === 'pct' ? (capital > 0 ? (anterior / capital) * 100 : 0) : anterior;
    lotesManuales = false;
    limpiarError();
    render();
  });

  dpRisk.addEventListener('input', () => {
    const valor = Number(dpRisk.value);
    riesgoValor = Number.isFinite(valor) && valor > 0 ? valor : 0;
    lotesManuales = false;
    limpiarError();
    render();
  });

  dpSl.addEventListener('input', () => {
    const valor = Number(dpSl.value);
    if (Number.isFinite(valor) && valor > 0) sl = valor;
    preciosTocados = true;
    limpiarError();
    render();
  });
  dpTp.addEventListener('input', () => {
    const valor = Number(dpTp.value);
    if (Number.isFinite(valor) && valor > 0) tp = valor;
    preciosTocados = true;
    limpiarError();
    render();
  });

  dpLots.addEventListener('input', () => {
    const valor = Number(dpLots.value);
    lots = Number.isFinite(valor) && valor > 0 ? valor : 0;
    lotesManuales = true;
    limpiarError();
    render();
  });

  dpQuick.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-lot]');
    if (!btn) return;
    const valor = Number(btn.dataset.lot);
    if (!Number.isFinite(valor) || valor <= 0) return;
    lots = valor;
    lotesManuales = true;
    limpiarError();
    render();
  });

  dpAuto.addEventListener('click', () => {
    lotesManuales = false;
    limpiarError();
    render();
  });

  dpSubmit.addEventListener('click', async () => {
    if (enviando) return;
    const motivo = motivoInvalido();
    if (motivo) {
      mostrarError(motivo);
      return;
    }
    enviando = true;
    render();
    try {
      const resultado = await acciones.alEnviar({
        side,
        quantity: esForex() ? lots * contrato() : lots,
        stopLoss: sl,
        takeProfit: tp,
      });
      if (resultado.ok) {
        acciones.aviso(t('trade.ok'));
        cerrarOperacion();
      } else {
        mostrarError(t('trade.error', { detalle: resultado.motivo }));
      }
    } catch (error) {
      mostrarError(
        t('trade.error', {
          detalle: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      enviando = false;
      render();
    }
  });

  window.addEventListener('resize', () => {
    aplicarPosicion();
    if (abierto) posicionarPanel();
  });

  return {
    setVisible,
    toggleOperacion,
    abrirOperacion,
    cerrarOperacion,
    actualizarPrecio,
    reposicionar: () => {
      aplicarPosicion();
      if (abierto) posicionarPanel();
    },
  };
}

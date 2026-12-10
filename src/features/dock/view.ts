/**
 * Barra flotante de herramientas del gráfico.
 *
 * Es el único punto para Replay, Operar, Script, Captura, Coach y Diario.
 * La barra se arrastra y se pega a cualquier borde del gráfico; el panel de
 * operaciones se abre pegado a ella y calcula lotaje/riesgo en el cliente.
 */

import type { AccountSummary } from '@tradecanvas/chart';

import type { InstrumentSpec } from '../../data/instruments';
import type { Intencion, OrdenMercado, ResultadoOrden, TipoOrden } from '../../app/ports';
import { locale, t } from '../../i18n/t.ts';
import {
  contratoPorLote,
  excesoPorMinimo,
  lotesDesdeRiesgo,
  previewPorNiveles,
  resumenCuenta,
  redondearLotes,
  riesgoDesdeLotes,
  avisoMargen,
  trailingDesdeTicks,
} from './riesgo';
import { LEVERAGE_PAPEL } from '../../shared/timeframe';

export type ContextoDock = {
  symbol: string;
  price: number;
  spec: InstrumentSpec | null;
  capital: number;
  cuenta: AccountSummary | null;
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
  /** Fija el capital en el diario (fuente única); devuelve el aplicado. */
  alFijarCapital(capital: number): Promise<number>;
};

export type VistaDock = {
  setVisible(visible: boolean): void;
  toggleOperacion(): void;
  abrirOperacion(): void;
  cerrarOperacion(): void;
  actualizarPrecio(precio: number): void;
  actualizarCuenta(cuenta: AccountSummary | null): void;
  sincronizarCapital(capital: number): void;
  reposicionar(): void;
};

type Borde = 'top' | 'bottom' | 'left' | 'right';

type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };

const CLAVE_POS = 'klinario:dock:pos';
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
      <label>${t('trade.tipo')}
        <select id="dpType" aria-label="${t('trade.tipo')}">
          <option value="market">${t('trade.tipoMercado')}</option>
          <option value="limit">${t('trade.tipoLimite')}</option>
          <option value="stop">${t('trade.tipoStop')}</option>
          <option value="stopLimit">${t('trade.tipoStopLimite')}</option>
        </select>
      </label>
      <label>${t('trade.precioObjetivo')}
        <input id="dpPrice" type="number" inputmode="decimal" min="0" />
        <small id="dpPriceInfo"></small>
      </label>
    </div>
    <div class="trade-grid" id="dpStopPriceRow" hidden>
      <label>${t('trade.precioStop')}
        <input id="dpStopPrice" type="number" inputmode="decimal" min="0" />
      </label>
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
      <label>${t('trade.trailing')}
        <input id="dpTrailTicks" type="number" inputmode="numeric" min="0" step="1" placeholder="0" />
        <small id="dpTrailInfo"></small>
      </label>
      <label>${t('trade.lotaje')}
        <input id="dpLots" type="number" inputmode="decimal" min="0.01" step="0.01" />
        <small id="dpLotInfo" class="trade-lot-info" role="status"></small>
      </label>
      <button type="button" class="ghost trade-auto" id="dpAuto" hidden>${t('trade.auto')}</button>
    </div>
    <div class="trade-quick" id="dpQuick">
      <button type="button" data-lot="0.01">0.01</button>
      <button type="button" data-lot="0.05">0.05</button>
      <button type="button" data-lot="0.1">0.10</button>
      <button type="button" data-lot="0.5">0.50</button>
      <button type="button" data-lot="1">1.00</button>
      <button type="button" data-lot="2">2.00</button>
      <button type="button" data-lot="5">5.00</button>
    </div>
    <div class="trade-summary">
      <span>${t('trade.riesgo')} <b id="dpRiskOut">$0.00</b></span>
      <span>${t('trade.beneficio')} <b id="dpRewardOut">$0.00</b></span>
      <span>R:R <b id="dpRr">—</b></span>
    </div>
    <section class="trade-intencion" aria-label="${t('trade.intencion')}">
      <h3>${t('trade.intencion')}</h3>
      <div class="trade-grid">
        <label>${t('trade.setup')}
          <input id="dpSetup" type="text" maxlength="120" autocomplete="off" />
        </label>
        <label>${t('trade.invalidacion')}
          <input id="dpInvalidacion" type="text" maxlength="120" autocomplete="off" />
        </label>
      </div>
      <label>${t('trade.nota')}
        <textarea id="dpNota" rows="2" maxlength="500" autocomplete="off"></textarea>
      </label>
    </section>
    <section class="trade-account" aria-label="${t('trade.cuenta')}">
      <h3>${t('trade.cuenta')}</h3>
      <div class="trade-account-grid">
        <span>${t('trade.cuentaSaldo')} <b id="dpAccBalance">$0.00</b></span>
        <span>${t('trade.cuentaEquity')} <b id="dpAccEquity">$0.00</b></span>
        <span>${t('trade.cuentaPnl')} <b id="dpAccPnl">$0.00</b></span>
        <span>${t('trade.cuentaMargenUsado')} <b id="dpAccMargin">$0.00</b></span>
        <span>${t('trade.cuentaMargenLibre')} <b id="dpAccFree">$0.00</b></span>
        <span>${t('trade.cuentaNivel')} <b id="dpAccLevel">—</b></span>
      </div>
    </section>
    <p class="trade-error" id="dpError" role="status" aria-live="polite"></p>
    <button type="button" class="trade-submit" id="dpSubmit">${t('trade.comprar')}</button>
    <p class="trade-note">${t('trade.simulada')}</p>`;
  document.body.append(panel);

  function nodo<T extends HTMLElement>(selector: string): T {
    const el = panel.querySelector<T>(selector);
    if (!el) throw new Error(`Falta ${selector} en el panel de operaciones`);
    return el;
  }

  const dpType = nodo<HTMLSelectElement>('#dpType');
  const dpPrice = nodo<HTMLInputElement>('#dpPrice');
  const dpPriceInfo = nodo<HTMLElement>('#dpPriceInfo');
  const dpStopPrice = nodo<HTMLInputElement>('#dpStopPrice');
  const dpStopPriceRow = nodo<HTMLElement>('#dpStopPriceRow');
  const dpTrailTicks = nodo<HTMLInputElement>('#dpTrailTicks');
  const dpTrailInfo = nodo<HTMLElement>('#dpTrailInfo');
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
  const dpLotInfo = nodo<HTMLElement>('#dpLotInfo');
  const dpAuto = nodo<HTMLButtonElement>('#dpAuto');
  const dpQuick = nodo<HTMLElement>('#dpQuick');
  const dpRiskOut = nodo<HTMLElement>('#dpRiskOut');
  const dpRewardOut = nodo<HTMLElement>('#dpRewardOut');
  const dpRr = nodo<HTMLElement>('#dpRr');
  const dpSetup = nodo<HTMLInputElement>('#dpSetup');
  const dpInvalidacion = nodo<HTMLInputElement>('#dpInvalidacion');
  const dpNota = nodo<HTMLTextAreaElement>('#dpNota');
  const dpAccBalance = nodo<HTMLElement>('#dpAccBalance');
  const dpAccEquity = nodo<HTMLElement>('#dpAccEquity');
  const dpAccPnl = nodo<HTMLElement>('#dpAccPnl');
  const dpAccMargin = nodo<HTMLElement>('#dpAccMargin');
  const dpAccFree = nodo<HTMLElement>('#dpAccFree');
  const dpAccLevel = nodo<HTMLElement>('#dpAccLevel');
  const dpError = nodo<HTMLElement>('#dpError');
  const dpSubmit = nodo<HTMLButtonElement>('#dpSubmit');

  const botonTrade = root.querySelector<HTMLButtonElement>('[data-dock="trade"]');
  const grip = root.querySelector<HTMLButtonElement>('#dockGrip');

  let abierto = false;
  let side: 'buy' | 'sell' = 'buy';
  let tipoOrden: TipoOrden = 'market';
  let precioObjetivo = 0;
  let precioStop = 0;
  let trailTicks = 0;
  let simbolo = '';
  let spec: InstrumentSpec | null = null;
  let entry = 0;
  let sl = 0;
  let tp = 0;
  let lots = 0.1;
  // El capital vive SOLO en el diario (fuente única). Este ticket no guarda
  // copia propia: lee el del diario en cada apertura y, al editarlo, llama
  // a `acciones.alFijarCapital`, que fija el mismo número en el diario.
  let capital = 1_000;
  let riesgoValor = 1;
  let riesgoUnidad: 'pct' | 'usd' = 'pct';
  let lotesManuales = false;
  let preciosTocados = false;
  let enviando = false;
  // Bloqueo por margen del último render: si ni el lote mínimo cabe en el
  // margen libre, el envío se corta aquí con el aviso ya pintado, en vez de
  // dejar que el papel responda «Not enough free margin».
  let cuentaNativa: AccountSummary | null = null;

  const fmt = new Intl.NumberFormat(locale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  /** Paso 5: intención leída del ticket. Vacía = sin campo (no bloquea operar). */
  function intencionActual(): Intencion | undefined {
    const setup = dpSetup.value.trim();
    const invalidacion = dpInvalidacion.value.trim();
    const nota = dpNota.value.trim();
    if (!setup && !invalidacion && !nota) return undefined;
    return {
      ...(setup ? { setup } : {}),
      ...(invalidacion ? { invalidacion } : {}),
      ...(nota ? { nota } : {}),
    };
  }

  function limpiarIntencion(): void {
    dpSetup.value = '';
    dpInvalidacion.value = '';
    dpNota.value = '';
  }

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
    // El error cambia el alto del panel: reposicionar para que quepa entero
    // en el viewport sin scroll interno al aparecer el mensaje.
    if (!panel.hidden) posicionarPanel();
  }

  function datosRiesgo() {
    return {
      entry,
      stop: sl,
      contractSize: contrato(),
      conversion: conversion(),
    };
  }

  /** Precio de referencia de la orden: objetivo si hay tipo, marca si es a mercado. */
  function precioReferencia(): number {
    return tipoOrden === 'market' ? entry : precioObjetivo;
  }

  function motivoInvalido(): string | null {
    if (!spec) return t('trade.sinDatos');
    if (!(entry > 0)) return t('trade.sinPrecio');
    if (!(lots > 0)) return t('trade.errorCantidad');
    if (tipoOrden !== 'market') {
      if (!(precioObjetivo > 0)) return t('trade.errorPrecioObjetivo');
      if (side === 'buy' && tipoOrden === 'limit' && !(precioObjetivo < entry)) return t('trade.errorLimiteCompra');
      if (side === 'sell' && tipoOrden === 'limit' && !(precioObjetivo > entry)) return t('trade.errorLimiteVenta');
      if (side === 'buy' && tipoOrden === 'stop' && !(precioObjetivo > entry)) return t('trade.errorStopCompra');
      if (side === 'sell' && tipoOrden === 'stop' && !(precioObjetivo < entry)) return t('trade.errorStopVenta');
      if (tipoOrden === 'stopLimit') {
        if (!(precioStop > 0)) return t('trade.errorPrecioStop');
        if (side === 'buy' && !(precioStop > entry && precioObjetivo >= precioStop)) return t('trade.errorStopLimiteCompra');
        if (side === 'sell' && !(precioStop < entry && precioObjetivo <= precioStop)) return t('trade.errorStopLimiteVenta');
      }
    }
    // SL/TP son opcionales y manuales (decisión 2026-12-10): se pueden
    // deixar vacíos y operar sin ellos; el usuario los configura en la
    // gráfica sobre la posición (líneas arrastrables del motor). Solo se
    // valida el lado cuando están puestos.
    const referencia = precioReferencia();
    if (sl > 0 && side === 'buy' && !(sl < referencia)) return t('trade.errorNivelesCompra');
    if (sl > 0 && side === 'sell' && !(sl > referencia)) return t('trade.errorNivelesVenta');
    if (tp > 0 && side === 'buy' && !(tp > referencia)) return t('trade.errorNivelesCompra');
    if (tp > 0 && side === 'sell' && !(tp < referencia)) return t('trade.errorNivelesVenta');
    return null;
  }

  function pintarCuenta(): void {
    const resumen = resumenCuenta(cuentaNativa, capital);
    dpAccBalance.textContent = dinero(resumen.saldo);
    dpAccEquity.textContent = dinero(resumen.equity);
    dpAccPnl.textContent = dinero(resumen.pnlAbierto);
    dpAccPnl.className =
      resumen.pnlAbierto > 0 ? 'is-up' : resumen.pnlAbierto < 0 ? 'is-down' : '';
    dpAccMargin.textContent = dinero(resumen.margenUsado);
    dpAccFree.textContent = dinero(resumen.margenLibre);
    dpAccLevel.textContent =
      resumen.nivelMargen === null ? '—' : `${resumen.nivelMargen.toFixed(0)}%`;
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

    let excesoMinimo = 0;
    let objetivoRiesgo = 0;
    if (!lotesManuales) {
      const objetivo = riesgoUnidad === 'pct' ? (capital * riesgoValor) / 100 : riesgoValor;
      objetivoRiesgo = objetivo;
      excesoMinimo = excesoPorMinimo(objetivo, datosRiesgo());
      lots = redondearLotes(lotesDesdeRiesgo(objetivo, datosRiesgo()));
    } else {
      const riesgo = riesgoDesdeLotes(lots, datosRiesgo());
      riesgoValor =
        riesgoUnidad === 'pct' ? (capital > 0 ? (riesgo / capital) * 100 : 0) : riesgo;
      setValor(dpRisk, riesgoValor > 0 ? riesgoValor.toFixed(2) : '');
    }

    // El lotaje del usuario MANDA (decisión 2026-12-10): nada se recorta ni
    // se bloquea por margen. Si el pedido no cabe en el margen libre, el
    // ticket avisa cuánto necesita y cuánto hay; al enviar, el papel
    // rechaza con su mensaje, como en un bróker real.
    const libre = resumenCuenta(cuentaNativa, capital).margenLibre;
    const aviso = avisoMargen(lots, {
      price: precioReferencia(),
      multiplier: spec.multiplier,
      leverage: LEVERAGE_PAPEL,
      freeMargin: libre,
      contractSize: contrato(),
      minimo: spec.minQuantity > 0 ? spec.minQuantity : 0.01,
    });
    if (!aviso.cabe) {
      dpLotInfo.textContent = `⚠ ${t('trade.sinMargen', {
        necesita: dinero(aviso.necesario),
        libre: dinero(libre),
      })}`;
    } else if (!lotesManuales && excesoMinimo > 0) {
      // B6-A: avisar sin bloquear cuando el lote mínimo fuerza más riesgo del buscado.
      dpLotInfo.textContent = `⚠ ${t('trade.riesgoRealMayor', { buscado: dinero(objetivoRiesgo), real: dinero(objetivoRiesgo + excesoMinimo) })}`;
    } else {
      dpLotInfo.textContent = '';
    }
    dpLotInfo.hidden = dpLotInfo.textContent === '';
    setValor(dpLots, lots > 0 ? lots.toFixed(2) : '');
    setValor(dpSl, sl > 0 ? precio(sl) : '');
    setValor(dpTp, tp > 0 ? precio(tp) : '');
    dpSl.step = String(pip());
    dpTp.step = String(pip());
    // Paso 2: steppers reales de la ficha y tipo/precio/trailing del ticket.
    dpPrice.step = String(pip());
    dpStopPrice.step = String(pip());
    dpLots.step = String(spec.minQuantity > 0 ? spec.minQuantity : 0.01);
    dpType.value = tipoOrden;
    dpStopPriceRow.hidden = tipoOrden !== 'stopLimit';
    dpPrice.disabled = tipoOrden === 'market';
    setValor(dpPrice, tipoOrden === 'market' ? precio(entry) : precioObjetivo > 0 ? precio(precioObjetivo) : '');
    setValor(dpStopPrice, precioStop > 0 ? precio(precioStop) : '');
    setValor(dpTrailTicks, trailTicks > 0 ? String(Math.round(trailTicks)) : '');
    dpTrailInfo.textContent =
      trailTicks > 0 ? `${precio(trailingDesdeTicks(trailTicks, pip()))} · ${t('trade.ticks')}` : '';
    dpPriceInfo.textContent =
      tipoOrden === 'market' ? `${precio(entry)} · ${t('trade.tipoMercado')}` : '';

    const distSl = Math.abs(precioReferencia() - sl) / pip();
    const distTp = Math.abs(tp - precioReferencia()) / pip();
    dpSlInfo.textContent = sl > 0 ? `${precio(sl)} · ${distSl.toFixed(1)} ${etiquetaDistancia()}` : '';
    dpTpInfo.textContent = tp > 0 ? `${precio(tp)} · ${distTp.toFixed(1)} ${etiquetaDistancia()}` : '';

    // Preview neto por nivel (una sola fuente de costes: la del diario).
    const preview = previewPorNiveles({
      side,
      entry: precioReferencia(),
      stopLoss: sl,
      takeProfit: tp,
      quantity: esForex() ? lots * contrato() : lots,
      spec,
    });
    const riesgo = preview.riesgoNeto * conversion();
    const beneficio = preview.beneficioNeto * conversion();
    dpRiskOut.textContent = dinero(riesgo);
    dpRewardOut.textContent = dinero(beneficio);
    dpRr.textContent = preview.rrNeto > 0 ? `1:${preview.rrNeto.toFixed(2)}` : '—';
    pintarCuenta();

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
    const altoViewport = typeof window !== 'undefined' ? window.innerHeight : r.height;
    // Medir el alto natural sin el tope anterior: el contenido manda.
    panel.style.maxHeight = 'none';
    let left = 0;
    let top = 0;
    let ph = 0;

    if (edge === 'left' || edge === 'right') {
      const disponible =
        edge === 'left' ? r.right - (d.right + 8) - 8 : d.left - 8 - (r.left + 8);
      if (disponible >= 260) {
        // Cabe al lado de la barra: no la tapa.
        panel.style.width = `${Math.min(360, disponible)}px`;
        const pw = panel.offsetWidth;
        ph = panel.offsetHeight;
        left = edge === 'left' ? d.right + 8 : d.left - pw - 8;
        top = d.top;
        if (edge === 'right' && left < r.left + 8) left = d.right + 8;
        left = clamp(left, r.left + 8, Math.max(r.left + 8, r.right - pw - 8));
        top = clamp(top, r.top + 8, Math.max(r.top + 8, r.bottom - ph - 8));
      } else {
        // Móvil estrecho: hoja inferior, como el Trade sheet de LuxAlgo.
        panel.style.width = `${anchoMax}px`;
        ph = panel.offsetHeight;
        left = r.left + 8;
        top = Math.max(r.top + 8, r.bottom - ph - 8);
      }
    } else {
      panel.style.width = `${anchoMax}px`;
      const pw = panel.offsetWidth;
      ph = panel.offsetHeight;
      // En pantallas bajas el alto natural manda sobre el gráfico: el
      // objetivo es que todo el panel quepa en el viewport sin scroll.
      const altoViewport2 = typeof window !== 'undefined' ? window.innerHeight : r.height;
      if (edge === 'top') {
        top = d.bottom + 8;
        left = d.left + d.width / 2 - pw / 2;
        if (top + ph > altoViewport2 - 8) top = altoViewport2 - ph - 8;
      } else {
        top = d.top - ph - 8;
        left = d.left + d.width / 2 - pw / 2;
        if (top < 8) top = 8;
      }
      left = clamp(left, r.left + 8, Math.max(r.left + 8, r.right - pw - 8));
      top = clamp(top, 8, Math.max(8, altoViewport2 - ph - 8));
    }

    // El tope es el viewport, no solo el gráfico: en pantallas bajas el
    // panel completo (con cuenta y botón) debe verse sin scroll interno.
    // `ph` ya es el alto natural medido sin tope: se respeta entero si cabe
    // en el viewport (con 8px de aire por lado); solo se recorta si no cabe.
    const altoMax = Math.max(240, Math.min(ph, altoViewport - 16));
    panel.style.maxHeight = `${altoMax}px`;
    const phReal = panel.offsetHeight;
    top = clamp(top, 8, Math.max(8, altoViewport - phReal - 8));
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  /**
   * SL/TP nacen VACÍOS en manual (decisión del usuario, 2026-12-10): nada de
   * 20/40 ticks impuestos — de ahí salía el R:R fijo 1:2.00. El usuario
   * pone los suyos (y en la gráfica mueve las líneas sobre la posición);
   * el R:R se calcula solo cuando ambos existen. Al cambiar de lado se
   * conservan los que hubiera escritos, sin inventar niveles nuevos.
   */
  function fijarPreciosPorDefecto(): void {
    preciosTocados = false;
  }

  /** Precio objetivo por defecto según tipo/lado (10 ticks a favor/en contra de la marca). */
  function fijarPrecioObjetivoPorDefecto(): void {
    const paso = pip();
    if (tipoOrden === 'limit') precioObjetivo = side === 'buy' ? entry - 10 * paso : entry + 10 * paso;
    else if (tipoOrden === 'stop') precioObjetivo = side === 'buy' ? entry + 10 * paso : entry - 10 * paso;
    else if (tipoOrden === 'stopLimit') {
      precioStop = side === 'buy' ? entry + 10 * paso : entry - 10 * paso;
      precioObjetivo = side === 'buy' ? precioStop + 5 * paso : precioStop - 5 * paso;
    }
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
    cuentaNativa = contexto.cuenta;
    capital = contexto.capital > 0 ? contexto.capital : 1_000;

    if (cambioSimbolo || !abierto) {
      lots = 0.1;
      lotesManuales = false;
      riesgoValor = 1;
      riesgoUnidad = 'pct';
      tipoOrden = 'market';
      precioObjetivo = 0;
      precioStop = 0;
      trailTicks = 0;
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

  function actualizarCuenta(cuenta: AccountSummary | null): void {
    cuentaNativa = cuenta;
    // Re-render completo (no solo pintar la cuenta): si el margen libre
    // cambió, el lote debe re-toparse en caliente antes del próximo envío.
    if (abierto) render();
  }

  function sincronizarCapital(nuevo: number): void {
    if (!Number.isFinite(nuevo) || nuevo <= 0) return;
    capital = nuevo;
    if (abierto) render();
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

  // Fuente única: el campo no guarda copia local. Al confirmar el valor
  // («change», no por tecla) lo fija en el diario vía `alFijarCapital`; el
  // diario emite `capital:changed` y el papel ajusta su saldo con el delta.
  dpCapital.addEventListener('change', () => {
    const valor = Number(dpCapital.value);
    if (!Number.isFinite(valor) || valor <= 0) {
      render();
      return;
    }
    void acciones
      .alFijarCapital(valor)
      .then((aplicado) => {
        capital = aplicado;
        limpiarError();
        render();
      })
      .catch(() => render());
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

  dpType.addEventListener('change', () => {
    const valor = dpType.value;
    tipoOrden = valor === 'limit' || valor === 'stop' || valor === 'stopLimit' ? valor : 'market';
    if (tipoOrden !== 'market' && !(precioObjetivo > 0)) fijarPrecioObjetivoPorDefecto();
    if (tipoOrden === 'stopLimit' && !(precioStop > 0)) fijarPrecioObjetivoPorDefecto();
    limpiarError();
    render();
    posicionarPanel();
  });

  dpPrice.addEventListener('input', () => {
    const valor = Number(dpPrice.value);
    precioObjetivo = Number.isFinite(valor) && valor > 0 ? valor : 0;
    limpiarError();
    render();
  });
  dpStopPrice.addEventListener('input', () => {
    const valor = Number(dpStopPrice.value);
    precioStop = Number.isFinite(valor) && valor > 0 ? valor : 0;
    limpiarError();
    render();
  });
  dpTrailTicks.addEventListener('input', () => {
    const valor = Number(dpTrailTicks.value);
    trailTicks = Number.isFinite(valor) && valor > 0 ? Math.round(valor) : 0;
    limpiarError();
    render();
  });

  dpSl.addEventListener('input', () => {
    const valor = Number(dpSl.value);
    // Vacío = sin stop loss (operar sin SL es válido): no se arrastra el valor anterior.
    sl = Number.isFinite(valor) && valor > 0 ? valor : 0;
    preciosTocados = true;
    limpiarError();
    render();
  });
  dpTp.addEventListener('input', () => {
    const valor = Number(dpTp.value);
    tp = Number.isFinite(valor) && valor > 0 ? valor : 0;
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
      const trailingStop = trailingDesdeTicks(trailTicks, pip());
      const resultado = await acciones.alEnviar({
        side,
        quantity: esForex() ? lots * contrato() : lots,
        type: tipoOrden,
        ...(tipoOrden !== 'market' ? { price: precioObjetivo } : {}),
        ...(tipoOrden === 'stopLimit' ? { stopPrice: precioStop } : {}),
        ...(sl > 0 ? { stopLoss: sl } : {}),
        ...(tp > 0 ? { takeProfit: tp } : {}),
        ...(trailingStop > 0 ? { trailingStop } : {}),
        ...((intencionActual()) ? { intencion: intencionActual() } : {}),
      });
      if (resultado.ok) {
        acciones.aviso(t('trade.ok'));
        limpiarIntencion();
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
    actualizarCuenta,
    sincronizarCapital,
    reposicionar: () => {
      aplicarPosicion();
      if (abierto) posicionarPanel();
    },
  };
}

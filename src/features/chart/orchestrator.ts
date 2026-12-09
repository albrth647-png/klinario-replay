/**
 * Orquestador del gráfico.
 *
 * Dueño del ciclo de vida del widget de `@tradecanvas/chart`, del precio de
 * marca y de la captura de dibujos del coach. Los fills y el replay se los
 * cuenta al diario; el cambio de activo lo pide la biblioteca.
 */

import { PaperExecutionAdapter } from '@tradecanvas/chart';
import type {
  FillEvent,
  OHLCBar,
  SymbolInfo,
  TimeFrame,
  TradingPosition,
} from '@tradecanvas/chart';
import {
  de as locDe,
  en as locEn,
  es as locEs,
  fr as locFr,
  ja as locJa,
  ko as locKo,
  pt as locPt,
  zh as locZh,
} from '@tradecanvas/chart/widget/locales';
import { ChartWidget } from '@tradecanvas/chart/widget';

import type { ChartApi, Dep, OrdenMercado, ResultadoOrden } from '../../app/ports';
import type { Captura } from '../../coach/captura';
import * as store from '../../data/db';
import { toBars } from '../../data/csv';
import { DataFeed, getCatalog, IndexedDbM1Store } from '../../data/sources';
import { inferInstrument } from '../../data/instruments';
import { CHART_CODIGO, type Idioma } from '../../i18n/claves.ts';
import { fechaCorta, idioma, num, t, tn } from '../../i18n/t.ts';
import { ALL_TIMEFRAMES, TF_MINUTES, tfLabel } from '../../shared/timeframe';
import { instalarPips as instalarPipsMod } from './pips';
import { conectarCaptura as conectarCapturaMod, desconectarCaptura as desconectarCapturaMod } from './captura';

/** Estado de vista que sobrevive a recargar: temporalidad y rango visible. */
type EstadoGrafico = {
  timeframe?: string;
  from?: number;
  to?: number;
};

function claveEstadoGrafico(symbol: string): string {
  return `chart:${symbol}`;
}

/** Locale del gráfico: los 8 publicados, elegidos por idioma activo. */
const LOCALES_GRAFICO: Record<Idioma, typeof locEs> = {
  es: locEs,
  en: locEn,
  pt: locPt,
  zh: locZh,
  ja: locJa,
  ko: locKo,
  de: locDe,
  fr: locFr,
};

export function crearChart(ctx: Dep): ChartApi {
  let widget: ChartWidget | null = null;
  let paper: PaperExecutionAdapter | null = null;
  let feed: DataFeed | null = null;
  let bars: OHLCBar[] = [];
  let visibleFrom = 0;
  let markPrice = 0;
  const capturaState = { capturaDibujos: null as Captura | null, capturaChart: null as unknown };
  let barraPips: { remove(): void } | null = null;
  let etiquetasPips: { refresh(): void; remove(): void } | null = null;
  /** El chart se rehizo sin pips al caer el derecho: hay que rehacerlo al volver. */
  let rehacerPorLicencia = false;

  /**
   * Carga un dataset. Devuelve `false` sin tocar el chart si la preparación
   * falla: primero se resuelven velas y ficha (lo falible) y solo después se
   * desmonta el widget anterior.
   */
  async function cargar(record: store.DatasetRecord): Promise<boolean> {
    const { journal, entitlement } = ctx();
    const nuevas = toBars(record.columns);
    if (nuevas.length === 0) return false;

    // Ficha del activo: primero la guardada; si no hay, se infiere y se persiste.
    const inferred = inferInstrument(record.symbol);
    const saved = await store.loadInstrument(record.symbol);
    const spec = saved ?? inferred;
    if (!saved) await store.saveInstrument(inferred);
    // Vista anterior del mismo símbolo: temporalidad y zoom/scroll.
    const vistaGuardada = await store.getMeta<EstadoGrafico>(claveEstadoGrafico(record.symbol));

    // A partir de aquí ya no hay nada falible: desmontar y crear es síncrono.
    desmontar();
    bars = nuevas;
    journal.usarFicha(spec);
    const { dom, estado, bus } = ctx();
    estado.set({ dataset: record });

    const info: SymbolInfo = {
      symbol: record.symbol,
      description: record.symbol,
      type: 'forex',
      pricePrecision: 2,
      currency: spec.currency || 'USD',
      timeZone: spec.timezone,
      sessions: spec.sessions as SymbolInfo['sessions'],
    };

    dom.sym.textContent = record.symbol;
    actualizarSubtitulo(record);
    dom.empty.hidden = true;

    // La base es la temporalidad real del archivo; arriba de ella se remuestrea.
    const baseTf = (TF_MINUTES[record.timeframe] ? record.timeframe : '1m') as TimeFrame;
    const baseMinutes = TF_MINUTES[baseTf];
    const timeframes = ALL_TIMEFRAMES.filter((tf) => TF_MINUTES[tf] >= baseMinutes);

    widget = new ChartWidget(dom.chart, {
      symbol: record.symbol,
      timeframe: baseTf,
      theme: 'dark',
      locale: CHART_CODIGO[idioma()],
      messages: LOCALES_GRAFICO[idioma()],
      trading: true,
      resampleTimeframes: true,
      customTimeframes: false,
      timeframes: [...timeframes],
      symbols: [info],
      features: {
        // Nada automático: sin fibs automáticos, sin niveles, sin indicadores añadidos solos.
        autoFib: false,
        symbolSearch: false,
        'toolbar.symbol': false,
        // Las operaciones viven en la barra flotante (`features/dock`): el
        // widget conserva las líneas y posiciones, pero no sus entradas
        // duplicadas (Trade, ticket, bracket, menú contextual y cuenta).
        'toolbar.replay': false,
        'toolbar.trade': false,
        'toolbar.bracketOrders': false,
        'toolbar.accountPanel': false,
        'toolbar.depthLadder': false,
        'toolbar.screenshot': false,
        orderTicket: false,
        accountPanel: false,
        bracketOrders: false,
        'menu.chart.order': false,
        'menu.chart.orderTicket': false,
        'menu.drawing.order': false,
      },
    });

    widget.setData(bars);
    widget.getChart().setSymbolInfo(info);

    // La temporalidad elegida por el usuario se restaura si sigue siendo válida.
    const tfGuardada = vistaGuardada?.timeframe;
    // Se restaura cualquier temporalidad conocida, aunque la barra de
    // herramientas no la ofrezca: el widget decide si puede remuestrearla.
    if (tfGuardada && tfGuardada !== baseTf && tfGuardada in TF_MINUTES) {
      try {
        await widget.setTimeframe(tfGuardada as TimeFrame);
      } catch {
        // Si el widget no puede cambiarla, se queda en la base del archivo.
      }
    }

    // C4a: la regla de pips, sus etiquetas y la barra de estado comparten
    // `formatearUnidad()` con el coach. El módulo se carga solo con derecho.
    if (entitlement.permisos().coachVisible && widget) {
      const actual = widget;
      const sigueVivo = (): boolean =>
        widget === actual && ctx().entitlement.permisos().coachVisible && !barraPips && !etiquetasPips;
      const resultado = await instalarPipsMod(actual, spec, (n) => tn('coach.velasUno', 'coach.velas', n), t('coach.reglaPips'), sigueVivo);
      if (resultado) {
        barraPips = resultado.barra;
        etiquetasPips = resultado.etiquetas;
      }
    }

    // F8.0: conectar el motor de auto-descarga con la fuente de datos.
    // Sin fuente para la clase de activo no se instala cargador: el gráfico se
    // queda con los datos importados. Nunca se recurre a datos sintéticos.
    const fuente = getCatalog().forAssetClass(spec.assetClass);
    if (fuente) {
      // Bloques en IndexedDB: lo descargado sobrevive a recargar la app.
      feed = new DataFeed(fuente, new IndexedDbM1Store());
      const historyLoader = feed.createHistoryLoader(record.symbol, {
        // El gráfico espera velas en la temporalidad visible, no en M1.
        timeframe: () => widget?.getTimeframe() ?? baseTf,
        // Antes del primer dato importado no hay historia que servir.
        since: () => bars[0]?.time,
      });
      widget.getChart().setHistoryLoader(historyLoader, { pageSize: 1500 });
    }

    const last = bars[bars.length - 1];
    const stepMs = baseMinutes * 60_000;
    const rangoGuardado =
      vistaGuardada &&
      Number.isFinite(vistaGuardada.from) &&
      Number.isFinite(vistaGuardada.to) &&
      vistaGuardada.from! >= bars[0].time &&
      vistaGuardada.to! > vistaGuardada.from! &&
      vistaGuardada.to! <= last.time + stepMs * 2
        ? { from: vistaGuardada.from!, to: vistaGuardada.to! }
        : null;
    const from = rangoGuardado?.from ?? bars[Math.max(0, bars.length - 460)].time;
    const to = rangoGuardado?.to ?? last.time + stepMs;
    let listoParaGuardar = false;
    requestAnimationFrame(() => {
      const chart = widget?.getChart();
      if (!chart) return;
      chart.setVisibleRange(from, to);
      // Hasta aquí los eventos son de la restauración, no del usuario.
      listoParaGuardar = true;
    });

    markPrice = last.close;
    bus.emit('precio:changed', { precio: markPrice });
    paper = new PaperExecutionAdapter({ markPrice: last.close });
    widget.getChart().connectExecution(paper, { brackets: 'place' });
    paper.setMarkPrice(last.close, last.time);

    paper.on<FillEvent>('fill', (event) => {
      void journal.registrarFill(event.data).catch(() => undefined);
    });
    paper.on<TradingPosition[]>('positions', (event) => {
      journal.sincronizarPosiciones(event.data);
      if (dom.sheet.open) void journal.render();
    });

    const chart = widget.getChart();
    // Un clic accidental sobre una vela no debe desplazar el punto del replay:
    // el backtesting solo avanza con Play/Pausa o con el botón Replay.
    try {
      const c = chart as {
        isReplayActive?: () => boolean;
        replaySeekToBar?: (i: number) => void;
        replaySeek?: (i: number) => void;
        __origReplaySeekToBar?: (i: number) => void;
        __origReplaySeek?: (i: number) => void;
      };
      if (c) {
        if (!c.__origReplaySeekToBar && typeof c.replaySeekToBar === 'function') {
          c.__origReplaySeekToBar = c.replaySeekToBar.bind(c);
        }
        if (!c.__origReplaySeek && typeof c.replaySeek === 'function') {
          c.__origReplaySeek = c.replaySeek.bind(c);
        }
        // Solo se bloquea el seek por selección de barra (p. ej. clic sobre
        // una vela durante el replay): el seek manual del scrubber del replay
        // usa `replaySeek` y debe seguir funcionando para mover la posición.
        c.replaySeekToBar = (i: number) => {
          if (c.isReplayActive?.()) return;
          c.__origReplaySeekToBar?.(i);
        };
      }
    } catch {
      // Si el chart no expone esos métodos, se conserva el comportamiento nativo.
    }
    // La vista se guarda por símbolo con un pequeño retardo: panear y hacer zoom
    // dispara muchos eventos y no hace falta escribir en IndexedDB en cada uno.
    let estadoVista: EstadoGrafico = { ...(vistaGuardada ?? {}) };
    let guardadoPendiente: ReturnType<typeof setTimeout> | null = null;
    const guardarVista = (cambios: EstadoGrafico): void => {
      estadoVista = { ...estadoVista, ...cambios };
      if (guardadoPendiente) clearTimeout(guardadoPendiente);
      guardadoPendiente = setTimeout(() => {
        void store.setMeta(claveEstadoGrafico(record.symbol), estadoVista).catch(() => undefined);
      }, 350);
    };
    chart.on('timeframeChange', (payload: unknown) => {
      if (!listoParaGuardar) return;
      const sobre = (payload as { payload?: { timeframe?: unknown }; timeframe?: unknown });
      const tf = sobre.payload?.timeframe ?? sobre.timeframe;
      if (typeof tf === 'string' && tf) guardarVista({ timeframe: tf });
    });
    chart.on('visibleRangeChange', (payload: unknown) => {
      const sobre = (payload as {
        payload?: { from?: number; to?: number; fromTime?: number };
        from?: number;
        to?: number;
        fromTime?: number;
      });
      const p = sobre.payload ?? sobre;
      // El evento entrega índices de barra de la serie visible; se guardan como tiempo.
      const serie = chart.getData();
      const tiempo = (valor: number | undefined): number | undefined => {
        if (typeof valor !== 'number' || !Number.isFinite(valor)) return undefined;
        if (valor >= 0 && valor < serie.length) return serie[Math.floor(valor)]?.time;
        return valor;
      };
      const desde = tiempo(p.from ?? p.fromTime);
      const hasta = tiempo(p.to);
      // Mientras el replay está activo no se actualiza el ancla: así el botón
      // de replay vuelve siempre al mismo punto y las velas no "saltan".
      const enReplay = widget?.getChart()?.isReplayActive?.() === true;
      if (!enReplay && desde !== undefined) visibleFrom = desde;
      if (listoParaGuardar && desde !== undefined && hasta !== undefined && hasta > desde) {
        guardarVista({ from: desde, to: hasta });
      }
    });

    // El precio que marca el replay: lo usan la P&L de las abiertas y el equity del diario.
    chart.on('replayStep', (payload: unknown) => {
      const p = payload as { barIndex?: number };
      const data = chart.getData();
      const bar = typeof p?.barIndex === 'number' ? data[p.barIndex] : data[data.length - 1];
      if (bar) {
        markPrice = bar.close;
        bus.emit('precio:changed', { precio: markPrice });
      }
      // Excursiones máximas (MFE/MAE) por posición abierta.
      if (bar) journal.actualizarExcursiones(bar);
      journal.renderLimitado();
    });

    // C0: los dibujos del chart se guardan y se restauran por símbolo. Al
    // terminar, C4a repinta las etiquetas de los dibujos restaurados. La
    // conexión no bloquea la carga: si el chart cambia, se descarta sola.
    void conectarCaptura()
      .then(() => etiquetasPips?.refresh())
      .catch(() => undefined);
    bus.emit('dataset:changed', { dataset: record, motivo: 'carga' });
    return true;
  }

  /** Delegan a `captura.ts` (C0); se mantienen en la API pública del chart. */
  async function conectarCaptura(): Promise<void> {
    await conectarCapturaMod(ctx, capturaState, () => widget, bars);
  }
  function desconectarCaptura(): void {
    desconectarCapturaMod(capturaState);
  }

  /** Limpieza idempotente: captura → ejecución → widget. */
  function desmontar(): void {
    const chart = widget?.getChart();
    barraPips?.remove();
    etiquetasPips?.remove();
    barraPips = null;
    etiquetasPips = null;
    desconectarCaptura();
    try {
      chart?.disconnectExecution();
    } catch {
      // El adaptador de ejecución pudo no llegar a conectarse.
    }
    try {
      widget?.destroy();
    } catch {
      // Un widget ya destruido no debe impedir cargar el siguiente.
    }
    feed?.setSource(null);
    feed = null;
    widget = null;
    paper = null;
    bars = [];
    markPrice = 0;
    visibleFrom = 0;
  }

  /** Vacía el gráfico: estado vacío real, sin recargar la página. */
  function limpiar(): void {
    const { dom, estado, bus } = ctx();
    desmontar();
    estado.set({ dataset: null });
    dom.sym.textContent = 'KLINARIO';
    dom.sub.textContent = t('head.sub');
    dom.empty.hidden = false;
    bus.emit('dataset:changed', { dataset: null, motivo: 'borrado' });
  }

  /** Comando de activación: carga, fija el activo y emite los hechos. */
  async function activar(symbol: string): Promise<boolean> {
    const { store: db, bus, shell } = ctx();
    const record = await db.loadDataset(symbol);
    if (!record) {
      shell.toast(t('lectura.cargaActivo'));
      return false;
    }
    if (!(await cargar(record))) {
      shell.toast(t('lectura.cargaActivo'));
      return false;
    }
    await db.setMeta('active', symbol);
    bus.emit('active:changed', { symbol });
    return true;
  }

  /** Rehace el chart del dataset actual (p. ej. al cambiar la sesión). */
  async function recargar(): Promise<void> {
    const actual = ctx().estado.get().dataset;
    if (!actual) return;
    await cargar(actual);
  }

  function actualizarSubtitulo(record: store.DatasetRecord): void {
    const { dom } = ctx();
    dom.sub.textContent = t('sub.activo', {
      n: num(record.count),
      tf: tfLabel(record.timeframe),
      desde: fechaCorta(record.from),
      hasta: fechaCorta(record.to),
    });
  }

  function indiceDesde(time: number): number {
    let lo = 0;
    let hi = bars.length - 1;
    let found = bars.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].time >= time) {
        found = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    return found;
  }

  async function colocarOrden(orden: OrdenMercado): Promise<ResultadoOrden> {
    if (!paper) return { ok: false, motivo: 'no_dataset' };
    if (!Number.isFinite(orden.quantity) || orden.quantity <= 0) {
      return { ok: false, motivo: 'invalid_quantity' };
    }
    if (!Number.isFinite(markPrice) || markPrice <= 0) {
      return { ok: false, motivo: 'no_price' };
    }
    try {
      await paper.placeOrder({
        side: orden.side,
        type: 'market',
        price: markPrice,
        quantity: orden.quantity,
        ...(typeof orden.stopLoss === 'number' ? { stopLoss: orden.stopLoss } : {}),
        ...(typeof orden.takeProfit === 'number' ? { takeProfit: orden.takeProfit } : {}),
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, motivo: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Busca el índice de la primera barra cuyo tiempo >= `time` en la serie visible. */
  function indiceEnSerie(time: number): number {
    const chart = widget?.getChart();
    const serie = (chart?.getData?.() ?? []) as OHLCBar[];
    if (!serie.length) return 0;
    const objetivo = Number.isFinite(time) && time > 0 ? time : serie[Math.max(0, serie.length - 460)].time;
    let lo = 0;
    let hi = serie.length - 1;
    let found = serie.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (serie[mid].time >= objetivo) {
        found = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    return Math.max(0, Math.min(found, serie.length - 1));
  }

  function replayDesdeVisible(): void {
    const { shell, entitlement } = ctx();
    if (!entitlement.permisos().replay) {
      shell.toast(t('lectura.replay'));
      ctx().auth?.montar?.();
      return;
    }
    if (!widget) {
      shell.toast(t('lectura.cargaActivo'));
      return;
    }
    const chart = widget.getChart();
    // Si el replay ya está activo, el botón sale del replay (no da play a
    // las velas): el play/pausa lo gestiona la barra del replay. Así pulsar
    // el botón de nuevo no reinicia el backtesting ni avanza las velas.
    if (chart?.isReplayActive?.()) {
      (widget as { toggleReplay?: () => void } | null)?.toggleReplay?.();
      return;
    }
    const ancla = visibleFrom > 0 ? visibleFrom : (chart?.getVisibleTimeRange?.()?.from ?? 0);
    const start = indiceEnSerie(ancla);
    widget.replayFrom(start, false);
  }

  function montar(): void {
    const { dom, bus, entitlement } = ctx();
    // El replay y la captura dependen del derecho: se repintan al cambiar.
    bus.on('entitlement:changed', () => {
      if (!entitlement.permisos().coachVisible) {
        // Solo hay que rehacer el chart si de verdad había un plugin registrado
        // que no se puede retirar; sin pips, basta con cortar la captura.
        rehacerPorLicencia = Boolean(barraPips || etiquetasPips);
        barraPips?.remove();
        etiquetasPips?.remove();
        barraPips = null;
        etiquetasPips = null;
        desconectarCaptura();
        if (rehacerPorLicencia) void recargar().catch(() => undefined);
        return;
      }
      void conectarCaptura().catch(() => undefined);
      // Un desbloqueo en caliente entra por aquí: se rehace el chart con C4a.
      if (rehacerPorLicencia) {
        rehacerPorLicencia = false;
        void recargar().catch(() => undefined);
      }
    });
    // La ficha cambió (sesión, zona horaria): se rehace el widget con el spec
    // nuevo. El diario solo emite el hecho; no conoce al gráfico.
    bus.on('instrument:changed', () => {
      void recargar().catch(() => undefined);
    });
    dom.replay.addEventListener('click', async () => {
      const { entitlement } = ctx();
      try {
        await entitlement.refrescar();
      } catch {
        /* ignore */
      }
      replayDesdeVisible();
    });
  }

  return {
    montar,
    cargar,
    widget: () => widget,
    chart: () => widget?.getChart() ?? null,
    paper: () => paper,
    barras: () => bars,
    precioMarca: () => markPrice,
    indiceDesde,
    replayDesdeVisible,
    colocarOrden,
    conectarCaptura,
    desconectarCaptura,
    actualizarSubtitulo,
    activar,
    limpiar,
    recargar,
  };
}

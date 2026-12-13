/**
 * Orquestador del diario.
 *
 * Dueño de la ficha del instrumento, del capital, de la divisa de la cuenta y
 * de los tipos de cambio; y del alta de operaciones cerradas. El gráfico le
 * avisa de cada fill; el resto de departamentos solo lee su API.
 */

import type { FillEvent, TradingPosition } from '@tradecanvas/chart';

import { porId } from '../../app/dom';
import type { Dep, Intencion, JournalApi } from '../../app/ports';
import type { TradeRecord } from '../../data/db';
import {
  applyCosts,
  costeDeOperacion,
  hasCosts,
  normalizeSpec,
  type InstrumentSpec,
} from '../../data/instruments';
import type { AnalisisDibujos } from '../../coach/agregador';
import type { OperacionCerrada } from '../../coach/coach';
import type { ReporteVisible } from '../../coach/exportar';
import type { Hallazgo, HallazgoId } from '../../coach/hallazgos';
import type { OperacionInferida } from '../../coach/inferir';
import type { ResumenIntencion, ResumenPanel } from '../../coach/panel';
import type { CoachEstado, FocoCoach } from '../../coach/estado';
import type { DibujoEntrada, TipoFirma } from '../../coach/tipos';
import type { Bar } from '../../data/csv';
import { fechaCorta, num, t, tn, type Clave } from '../../i18n/t.ts';
import { escapeHtml } from '../../shared/html';
import { computeTradePnl } from '../../shared/pnl';
import { renderDiario, SESSION_PRESETS } from './view';

const TEXTO_HALLAZGO: Record<HallazgoId, { titulo: Clave; texto: Clave }> = {
  'H-01': { titulo: 'hallazgo.H-01.titulo', texto: 'hallazgo.H-01.texto' },
  'H-02': { titulo: 'hallazgo.H-02.titulo', texto: 'hallazgo.H-02.texto' },
  'H-03': { titulo: 'hallazgo.H-03.titulo', texto: 'hallazgo.H-03.texto' },
  'H-04': { titulo: 'hallazgo.H-04.titulo', texto: 'hallazgo.H-04.texto' },
  'H-05': { titulo: 'hallazgo.H-05.titulo', texto: 'hallazgo.H-05.texto' },
  'H-06': { titulo: 'hallazgo.H-06.titulo', texto: 'hallazgo.H-06.texto' },
  'H-07': { titulo: 'hallazgo.H-07.titulo', texto: 'hallazgo.H-07.texto' },
  'H-08': { titulo: 'hallazgo.H-08.titulo', texto: 'hallazgo.H-08.texto' },
  'H-09': { titulo: 'hallazgo.H-09.titulo', texto: 'hallazgo.H-09.texto' },
  'H-10': { titulo: 'hallazgo.H-10.titulo', texto: 'hallazgo.H-10.texto' },
  'H-11': { titulo: 'hallazgo.H-11.titulo', texto: 'hallazgo.H-11.texto' },
  'H-12': { titulo: 'hallazgo.H-12.titulo', texto: 'hallazgo.H-12.texto' },
};

/** Hallazgos con variante singular; H-08 la elige por el total, no por las huérfanas. */
const TEXTO_HALLAZGO_UNO: Partial<Record<HallazgoId, Clave>> = {
  'H-01': 'hallazgo.H-01.textoUno',
  'H-08': 'hallazgo.H-08.textoUno',
  'H-11': 'hallazgo.H-11.textoUno',
  'H-12': 'hallazgo.H-12.textoUno',
};

function textoHallazgo(hallazgo: Hallazgo): string {
  // Sin pérdidas no hay profit factor: la frase de «por cada 100» mentiría.
  if (hallazgo.id === 'H-11' && hallazgo.params.sinPerdidas === 1) {
    return t('hallazgo.H-11.textoSinPerdidas');
  }
  const claves = TEXTO_HALLAZGO[hallazgo.id];
  const singular =
    hallazgo.id === 'H-08' ? hallazgo.params.total === 1 : hallazgo.params.n === 1;
  return t(singular ? (TEXTO_HALLAZGO_UNO[hallazgo.id] ?? claves.texto) : claves.texto, hallazgo.params);
}

function tarjetaHallazgo(hallazgo: Hallazgo): string {
  const claves = TEXTO_HALLAZGO[hallazgo.id];
  return `<article class="coach-hallazgo"><strong>${escapeHtml(
    t(claves.titulo),
  )}</strong><p>${escapeHtml(textoHallazgo(hallazgo))}</p></article>`;
}

const TEXTO_ESTADO_COACH = {
  valida: 'coach.estadoValida',
  fragil: 'coach.estadoFragil',
  orientativo: 'coach.estadoOrientativo',
  no_concluyente: 'coach.estadoNoConcluyente',
  descartada: 'coach.estadoDescartada',
} as const;

/** Etiquetas de confianza; el motor puro devuelve el código, no el idioma. */
const TEXTO_CONFIANZA = {
  orientativa: 'coach.confianzaOrientativa',
  provisional: 'coach.confianzaProvisional',
  razonable: 'coach.confianzaRazonable',
  consolidada: 'coach.confianzaConsolidada',
} as const satisfies Record<NonNullable<ResumenPanel['confianza']>, Clave>;

/** Nombre visible del tipo de dibujo; la firma técnica no sale del anexo. */
const TIPO_DIBUJO: Record<TipoFirma, Clave> = {
  TEND: 'coach.dibujoTend',
  CANA: 'coach.dibujoCana',
  HORI: 'coach.dibujoHori',
  RANG: 'coach.dibujoRang',
  ABAN: 'coach.dibujoAban',
};

function fraseInferencia(datos: NonNullable<ResumenPanel['fraseDatos']>): string {
  const params = {
    explicadas: datos.explicadas,
    total: datos.total,
    dibujo: t(TIPO_DIBUJO[datos.tipo]),
    resto: datos.resto,
  };
  if (datos.resto === 0) return t('coach.fraseInferidaTodas', params);
  return datos.resto === 1
    ? t('coach.fraseInferidaRestoUno', params)
    : t('coach.fraseInferidaResto', params);
}

function accionClaveFoco(foco: FocoCoach): Clave {
  if (foco.criterio === 'datos') return 'coach.focoAccionDatos';
  if (foco.criterio === 'riesgo') return 'coach.focoAccionRiesgo';
  if (foco.criterio === 'refuerzo') return 'coach.focoAccionRefuerzo';
  return 'coach.focoAccionRevisar';
}

/** Plan declarado en palabras llanas; sin jerga de motor (§7.6). */
function textoIntencion(intencion: ResumenIntencion): string {
  if (intencion.estado === 'no_concluyente') {
    return t('coach.intencionCorta', { n: intencion.coincidentes });
  }
  if (intencion.clase === 'flecha') {
    return t('coach.intencionFlecha', { n: intencion.coincidentes });
  }
  const base =
    intencion.estado === 'valida'
      ? t('coach.intencionValida', {
          ok: intencion.objetivoAlcanzado,
          n: intencion.coincidentes,
        })
      : t('coach.intencionDescartada', {
          stop: intencion.stopAntes,
          ok: intencion.objetivoAlcanzado,
          n: intencion.coincidentes,
        });
  return intencion.stopRealMasEstrecho > 0
    ? `${base} ${t('coach.intencionStop', { n: intencion.stopRealMasEstrecho })}`
    : base;
}

function tarjetaFoco(foco: FocoCoach, _resumen: ResumenPanel): string {
  const claves = foco.hallazgoId ? TEXTO_HALLAZGO[foco.hallazgoId] : null;
  const titulo =
    foco.tipo === 'sin_dibujos'
      ? t('coach.focoSinDibujosTitulo')
      : foco.tipo === 'sin_regla'
        ? t('coach.focoSinReglaTitulo')
        : foco.tipo === 'sin_parametros'
          ? t('coach.focoSinParametrosTitulo')
          : foco.tipo === 'refuerzo' && !foco.hallazgoId
            ? t('coach.focoRefuerzoTitulo')
            : claves
              ? t(claves.titulo)
              : t('coach.focoRefuerzoTitulo');
  const hallazgo = foco.hallazgoId
    ? ({ id: foco.hallazgoId, impacto: 0, muestra: foco.muestra, params: foco.params } as Hallazgo)
    : null;
  const texto =
    foco.tipo === 'sin_dibujos'
      ? t('coach.sinDibujos')
      : foco.tipo === 'sin_regla'
        ? t('coach.sinRegla')
        : foco.tipo === 'sin_parametros'
          ? t('coach.sinParametros')
          : foco.tipo === 'refuerzo' && !foco.hallazgoId
            ? t('coach.focoRefuerzoTexto')
            : hallazgo
              ? textoHallazgo(hallazgo)
              : t('coach.sinVeredicto');
  const accion = t(accionClaveFoco(foco));
  return `<article class="coach-hallazgo coach-foco" data-foco="${escapeHtml(foco.clave)}"><strong>${escapeHtml(titulo)}</strong><p>${escapeHtml(texto)}</p><p class="empty-note">${escapeHtml(accion)}</p><div class="coach-foco-acciones"><button type="button" class="ghost" data-coach-feedback="util">${escapeHtml(t('coach.feedbackUtil'))}</button><button type="button" class="ghost" data-coach-feedback="no_util">${escapeHtml(t('coach.feedbackNoUtil'))}</button><button type="button" class="ghost" data-coach-feedback="ya_sabia">${escapeHtml(t('coach.feedbackYaSabia'))}</button></div></article>`;
}

type OpenPosition = {
  id: string;
  entry: number;
  sl?: number;
  tp?: number;
  quantity: number;
  side: 'buy' | 'sell';
  openedAt: number;
  mfe: number;
  mae: number;
  /** Intención escrita en el ticket al abrir (Paso 5); sale al cerrar. */
  setup?: string;
  invalidacion?: string;
  nota?: string;
};

export function crearDiario(ctx: Dep): JournalApi {
  // T4-6: el coach lee la hora de un único sitio inyectable; sin inyección
  // es el reloj real (comportamiento idéntico al anterior).
  const ahora = (): number => ctx().ahora?.() ?? Date.now();
  let ficha: InstrumentSpec | null = null;
  let capital = 1_000;
  let accountCurrency = 'USD';
  const fxRates: Record<string, number> = {};
  /** Posiciones vivas por id: el gráfico puede tener más de una abierta a la vez. */
  const openPositions = new Map<string, OpenPosition>();
  /** Ids ya anotados, para no duplicar si llega un segundo fill del mismo cierre. */
  const loggedPositions = new Set<string>();
  /**
   * Generación de la ficha vigente. Guardar una operación lleva lecturas
   * intermedias (el tope de Esencial), así que el cierre de un símbolo puede
   * terminar de guardarse cuando ya se cambió al otro: solo se tocan los
   * mapas si la generación sigue siendo la del fill que empezó el guardado.
   * Sin esto, el cierre viejo llega tarde, marca el id como anotado y el
   * diario descarta el cierre nuevo con el mismo id.
   */
  let generacion = 0;
  /**
   * Paso 5: intenciones del ticket esperando su apertura, en orden de envío.
   * El papel no conserva `clientOrderId` ni `meta` en la orden creada (verificado
   * en `take()` de 3.13.0), así que sin correlación por id la intención se
   * consume FIFO en el primer fill de apertura. Tope 50: una orden rechazada
   * o nunca ejecutada no puede acumular basura (descarta las más viejas).
   */
  const intencionesPendientes: Intencion[] = [];
  function anotarIntencion(intencion: Intencion): void {
    const limpia: Intencion = {
      ...(intencion.setup?.trim() ? { setup: intencion.setup.trim() } : {}),
      ...(intencion.invalidacion?.trim() ? { invalidacion: intencion.invalidacion.trim() } : {}),
      ...(intencion.nota?.trim() ? { nota: intencion.nota.trim() } : {}),
    };
    // Sin ningún campo con texto no hay nada que anotar.
    if (!limpia.setup && !limpia.invalidacion && !limpia.nota) return;
    intencionesPendientes.push(limpia);
    if (intencionesPendientes.length > 50) intencionesPendientes.shift();
  }
  let lastJournalPaint = 0;
  /**
   * R7-2: ultimo lote leido de IndexedDB para el repintado del replay
   * (cada 400 ms). render()/refreshBadge() siempre leen fresco y refrescan
   * la cache; solo addTrade/clearTrades la invalidan.
   */
  let cacheTrades: TradeRecord[] | null = null;
  let ultimoResumenCoach: ResumenPanel | null = null;
  let ultimoAnalisisCoach: AnalisisDibujos | null = null;
  let ultimasBarsCoach: Bar[] = [];
  let ultimoSimboloCoach = '';
  let ultimoFocoCoach: FocoCoach | null = null;
  let ultimoAnalisisNuevoCoach = false;
  let ultimaTemporalidadCoach = '';
  let ultimaClaveCoach = '';
  /** Listas ya filtradas por lo que el usuario descartó. */
  let hallazgosVisiblesCoach: Hallazgo[] = [];
  let otrosVisiblesCoach: Hallazgo[] = [];
  /** Estado v2 en memoria: alimenta el cortacircuitos si el store no responde. */
  let ultimoEstadoCoach: CoachEstado | null = null;
  /** La última evaluación del estado falló: hay que reintentarla, no cachearla. */
  let estadoFallidoCoach = false;

  /**
   * Tipo de cambio a la moneda de la cuenta. Devuelve `undefined` cuando falta: la
   * operación se guarda sin tasa y el diario avisa, en vez de sumarla como si
   * fuera 1:1 sin decirlo.
   */
  function tipoCambio(moneda?: string): number | undefined {
    if (!moneda || moneda === accountCurrency) return 1;
    const rate = fxRates[moneda];
    return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : undefined;
  }

  async function render(tradesEnMemoria?: TradeRecord[]): Promise<void> {
    const { dom, chart, entitlement, store } = ctx();
    const trades = tradesEnMemoria ?? (await store.listTrades());
    if (!tradesEnMemoria) cacheTrades = trades;
    renderDiario(dom, {
      trades,
      capital,
      ficha,
      accountCurrency,
      fxRates,
      posiciones: chart.chart()?.getPositions() ?? [],
      markPrice: chart.precioMarca(),
      tipoCambio,
      // Fase 2: MFE/MAE viajan con el coach (Precisión en adelante).
      mostrarExcursiones: entitlement.permisos().coachVisible,
    });
    // El panel del coach se repinta con el mismo lote de operaciones: sin otra
    // lectura de IndexedDB y sin quedarse oculto al abrir el diario.
    await renderCoach(trades);
  }

  function renderLimitado(): void {
    const { dom } = ctx();
    if (!dom.sheet.open) return;
    const now = performance.now();
    if (now - lastJournalPaint < 400) return;
    lastJournalPaint = now;
    // R7-2: el resumen del diario durante el replay se pinta desde el lote en
    // memoria; sin cache todavia se hace una lectura (y queda cacheada).
    if (cacheTrades) void render(cacheTrades);
    else void render();
  }

  async function refreshBadge(): Promise<void> {
    const { dom, store } = ctx();
    const trades = await store.listTrades();
    cacheTrades = trades;
    dom.opsBadge.textContent = String(trades.length);
    dom.opsBadge.hidden = trades.length === 0;
  }

  async function registrarFill(event: FillEvent): Promise<void> {
    const gen = generacion;
    const { dom, estado, store, bus, entitlement, shell } = ctx();
    const key = event.positionId ?? event.orderId;
    const known = openPositions.get(key);

    // Se abre cuando no hay posición previa con ese id; se cierra cuando la hay y el
    // fill va al lado contrario (o el motivo lo dice). Así no dependemos de que el
    // adaptador rellene `pnl`, que es lo que dejaba cierres sin anotar.
    const closing = known
      ? known.side !== event.side
      : event.reason === 'close' ||
        event.reason === 'stopLoss' ||
        event.reason === 'takeProfit' ||
        event.reason === 'reverse' ||
        // 3.x: el stop-out del papel cierra la posición como liquidación.
        event.reason === 'liquidation';

    if (!closing) {
      const intencion = intencionesPendientes.shift();
      openPositions.set(key, {
        id: key,
        entry: event.price,
        quantity: event.quantity,
        side: event.side === 'sell' ? 'sell' : 'buy',
        openedAt: event.time,
        mfe: 0,
        mae: 0,
        ...(intencion?.setup ? { setup: intencion.setup } : {}),
        ...(intencion?.invalidacion ? { invalidacion: intencion.invalidacion } : {}),
        ...(intencion?.nota ? { nota: intencion.nota } : {}),
      });
      if (dom.sheet.open) await render();
      return;
    }

    if (loggedPositions.has(key)) return;

    const position: OpenPosition =
      known ?? {
        id: key,
        entry: event.price,
        quantity: event.quantity,
        side: event.side === 'sell' ? 'buy' : 'sell',
        openedAt: event.time,
        mfe: 0,
        mae: 0,
      };
    const quantity = position.quantity || event.quantity || 1;
    const spec = ficha;
    const multiplier = spec?.multiplier ?? 1;
    const fallback =
      (event.price - position.entry) * quantity * (position.side === 'buy' ? 1 : -1);
    const enginePnl =
      typeof event.pnl === 'number' && Number.isFinite(event.pnl) ? event.pnl : fallback;

    // A coste cero se conserva la fórmula de siempre: el resultado solo cambia cuando
    // la ficha tiene spread, deslizamiento o comisiones configurados.
    const costs =
      spec && hasCosts(spec)
        ? applyCosts({
            side: position.side,
            entry: position.entry,
            exit: event.price,
            quantity,
            spec,
            fxRate: tipoCambio(spec.currency),
          })
        : null;
    const entryNet = costs?.entry ?? position.entry;
    const exitNet = costs?.exit ?? event.price;
    const pnl = costs?.pnl ?? enginePnl * multiplier;
    const risk =
      position.sl !== undefined ? Math.abs(entryNet - position.sl) * quantity * multiplier : 0;
    // El diario guarda en divisa del instrumento; el R y lo que se pinta se
    // calculan en divisa de cuenta con un único conversor.
    const cuenta = computeTradePnl({
      pnl,
      fees: costs?.fees,
      risk,
      fxRate: tipoCambio(spec?.currency),
    });
    const trade: TradeRecord = {
      // El símbolo de la ficha sirve de respaldo: una operación sin símbolo no
      // la vuelve a ver ni el diario ni el coach, que filtran por dataset.
      symbol: estado.get().dataset?.symbol ?? ficha?.symbol ?? '',
      side: position.side,
      entry: entryNet,
      exit: exitNet,
      stopLoss: position.sl,
      takeProfit: position.tp,
      quantity,
      pnl,
      grossPnl: costs?.gross,
      fees: costs?.fees,
      risk,
      r: cuenta.r,
      mfe: position.mfe,
      mae: position.mae,
      currency: spec?.currency,
      fxRate: tipoCambio(spec?.currency),
      ...(position.setup ? { setup: position.setup } : {}),
      ...(position.invalidacion ? { invalidacion: position.invalidacion } : {}),
      ...(position.nota ? { nota: position.nota } : {}),
      openedAt: position.openedAt,
      closedAt: event.time,
      reason: event.reason ?? 'close',
    };
    // Fase 0: en Esencial (sin `exportar`, como en los cupos de Fase 2) el
    // diario guarda hasta 10 operaciones creadas. El tope solo bloquea la
    // creación de la operación nueva: las existentes se siguen viendo,
    // editando y borrando. No se marca como anotada, para que el aviso no
    // trague el cierre en silencio.
    if (!entitlement.permisos().exportar) {
      const existentes = cacheTrades ?? (await store.listTrades());
      if (existentes.length >= 10) {
        shell.toast(t('lectura.cupoDiario'));
        return;
      }
    }
    try {
      await store.addTrade(trade);
      // R7-2: el lote en memoria ya no refleja el diario.
      cacheTrades = null;
    } catch (error) {
      // Sin la escritura la operación se perdería en silencio. No se marca como
      // anotada y la posición sigue viva: un segundo fill del mismo cierre puede
      // reintentarlo y el usuario ve el aviso.
      console.warn('No se pudo anotar la operación en el diario:', error);
      return;
    }
    if (gen === generacion) {
      openPositions.delete(key);
      loggedPositions.add(key);
    }
    await refreshBadge();
    if (dom.sheet.open) await render();
    bus.emit('journal:changed', { total: (await store.listTrades()).length });
  }

  async function renderCoach(lote?: readonly TradeRecord[]): Promise<void> {
    const { entitlement, store, estado, chart } = ctx();
    const panel = porId('coachPanel');
    const estadoEl = porId('coachEstado');
    const insightEl = porId('coachInsight');
    const accionEl = porId('coachAccion');
    const hallazgosEl = porId('coachHallazgos');
    const exportBtn = porId<HTMLButtonElement>('coachExportar');
    if (!panel || !estadoEl || !insightEl || !accionEl) return;

    if (!entitlement.permisos().coachVisible) {
      panel.hidden = true;
      return;
    }

    const trades = lote ?? (await store.listTrades());
    const dataset = estado.get().dataset;
    const bars: Bar[] = dataset
      ? chart.barras().map((bar) => ({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          // El coach no usa volumen; se rellena para cumplir `Bar`.
          volume: 0,
        }))
      : [];

    // Sin serie no se puede validar; se conserva el resumen del diario que ya
    // existía. Con serie, el panel pasa a usar el dibujo y las puertas de C3.
    if (!dataset || bars.length < 3) {
      const { analizarCoach } = await import('../../coach/coach');
      const operaciones: OperacionCerrada[] = trades.map((trade) => ({
        resultado:
          trade.pnl > 0 ? 'ganada' : trade.pnl < 0 ? 'perdida' : 'breakeven',
        pnl: trade.pnl,
      }));
      const analisis = analizarCoach(operaciones);

      panel.hidden = false;
      const confianza = analisis.confianza ? t(TEXTO_CONFIANZA[analisis.confianza]) : '';
      estadoEl.textContent =
        analisis.confianza === null
          ? t('coach.muestraCorta')
          : tn('coach.resumenUno', 'coach.resumen', analisis.operaciones, {
              n: num(analisis.operaciones),
              confianza,
            });
      insightEl.textContent =
        analisis.lectura === 'sin_muestra'
          ? t('coach.sinVeredicto')
          : analisis.operaciones === 1
            ? t('coach.lecturaGanadasUna', { ganadas: analisis.ganadas })
            : analisis.lectura === 'empatadas'
              ? t('coach.lecturaEmpatadas', {
                  ganadas: analisis.ganadas,
                  total: analisis.operaciones,
                })
              : t('coach.lecturaGanadas', {
                  ganadas: analisis.ganadas,
                  total: analisis.operaciones,
                });
      accionEl.textContent =
        analisis.lectura === 'sin_muestra'
          ? analisis.operaciones === 0
            ? t('coach.accionPrimera')
            : t('coach.accionFaltan', { n: analisis.minimo - analisis.operaciones })
          : analisis.lectura === 'ganadas'
            ? t('coach.accionMantener')
            : analisis.lectura === 'perdidas'
              ? t('coach.accionRevisar')
              : t('coach.accionMasMuestra');
      if (hallazgosEl) hallazgosEl.innerHTML = '';
      if (exportBtn) exportBtn.disabled = true;
      ultimoAnalisisCoach = null;
      ultimoResumenCoach = null;
      ultimasBarsCoach = [];
      ultimaClaveCoach = '';
      ultimoFocoCoach = null;
      ultimoAnalisisNuevoCoach = false;
      hallazgosVisiblesCoach = [];
      otrosVisiblesCoach = [];
      return;
    }

    const delSimbolo = trades.filter((trade) => trade.symbol === dataset.symbol);
    const dibujosGuardados = await store.listDrawings(dataset.symbol);
    const dibujos: DibujoEntrada[] = dibujosGuardados.map((registro) => ({
      id: registro.state.id,
      type: registro.state.type,
      anchors: registro.state.anchors,
    }));
    const costes = ficha ? costeDeOperacion(ficha) : null;
    const ultimaBarra = bars[bars.length - 1]!;
    const ultimaOperacion = delSimbolo[delSimbolo.length - 1];
    const clave = [
      dataset.symbol,
      dataset.timeframe,
      bars.length,
      ultimaBarra.time,
      delSimbolo.length,
      ultimaOperacion?.closedAt ?? 0,
      ultimaOperacion?.id ?? '',
      dibujosGuardados.map((registro) => `${registro.id}:${registro.updatedAt}`).join(','),
      costes ?? 'null',
      ficha?.spread ?? 0,
      ficha?.commission ?? 0,
      ficha?.commissionPerUnit ?? 0,
      ficha?.slippageTicks ?? 0,
      ficha?.assetClass ?? '',
      ficha?.tickSize ?? 0,
      ficha?.multiplier ?? 0,
    ].join('|');

    // El replay repinta cada 400 ms; sin esta caché se repetiría la rejilla y
    // los 1.000 remuestreos de C3 en cada paso.
    const analisisNuevo = clave !== ultimaClaveCoach || !ultimoResumenCoach;
    if (analisisNuevo) {
      // Import dinámico: el chunk del coach no viaja a quien no tiene derecho.
      const [{ analizarDibujos }, { resumirPanel }] = await Promise.all([
        import('../../coach/agregador'),
        import('../../coach/panel'),
      ]);
      const operaciones: OperacionInferida[] = delSimbolo.map((trade) => ({
        entrada: trade.openedAt,
        direccion: trade.side === 'buy' ? 'larga' : 'corta',
        pnl: trade.pnl,
        entradaPrecio: trade.entry,
        stop: trade.stopLoss,
        mfe: trade.mfe,
        riesgo: trade.risk,
        r: trade.r,
      }));
      ultimoAnalisisCoach = analizarDibujos({
          operaciones,
          dibujos,
          bars,
          costes,
          ficha: ficha
            ? {
                assetClass: ficha.assetClass,
                tickSize: ficha.tickSize,
                symbol: ficha.symbol,
                currency: ficha.currency,
              }
            : null,
          motor: 1,
          simbolo: dataset.symbol,
          temporalidad: dataset.timeframe,
        });
      ultimoResumenCoach = resumirPanel(ultimoAnalisisCoach);
      ultimasBarsCoach = bars;
      ultimoSimboloCoach = dataset.symbol;
      ultimaTemporalidadCoach = dataset.timeframe;
      ultimaClaveCoach = clave;
    }

    // El estado v2 se evalúa una vez por análisis. Si falló, se reintenta en
    // los repintados: si no, el cortacircuitos nunca llegaría a contar.
    if (analisisNuevo || estadoFallidoCoach) {
      await evaluarEstadoCoach(dataset.symbol);
    }

    pintarPanelCoach();
  }

  /**
   * Lee el estado, elige el foco y lo persiste. Un fallo no cambia el análisis:
   * silencia la tarjeta y suma uno al cortacircuitos.
   */
  async function evaluarEstadoCoach(symbol: string): Promise<void> {
    const { store } = ctx();
    const resumen = ultimoResumenCoach;
    if (!resumen) return;

    try {
      const estadoModulo = await import('../../coach/estado');
      const claveEstado = estadoModulo.claveEstadoCoach(symbol);
      const estado = estadoModulo.normalizarEstado(
        await store.getMeta<unknown>(claveEstado),
        symbol,
      );
      const ahoraMs = ahora();

      if (!estadoModulo.puedeEvaluar(estado, ahoraMs)) {
        // Bloqueado: se lee para no perder el bloqueo, pero no se evalúa ni se
        // resetea el contador; un análisis leído no es un análisis con éxito.
        ultimoEstadoCoach = estado;
        ultimoFocoCoach = null;
        ultimoAnalisisNuevoCoach = false;
        actualizarVisiblesCoach(resumen, estado, estadoModulo);
        estadoFallidoCoach = false;
        return;
      }

      const hash = estadoModulo.hashResumen(resumen);
      ultimoAnalisisNuevoCoach = estadoModulo.esAnalisisNuevo(estado, hash);
      const foco = estadoModulo.elegirFoco(resumen, estado, ahoraMs);
      const registro = estadoModulo.registrarAnalisis(estado, hash, foco, ahoraMs);
      const final = estadoModulo.registrarExito(registro.estado);
      if (registro.cambio || final !== registro.estado) {
        await store.setMeta(claveEstado, final);
      }
      ultimoEstadoCoach = final;
      ultimoFocoCoach = foco;
      actualizarVisiblesCoach(resumen, final, estadoModulo);
      estadoFallidoCoach = false;
    } catch (error) {
      console.warn('No se pudo evaluar el estado del coach:', error);
      ultimoFocoCoach = null;
      ultimoAnalisisNuevoCoach = false;
      // Sin estado no se puede filtrar: se muestra todo lo que hay.
      hallazgosVisiblesCoach = [...resumen.hallazgos];
      otrosVisiblesCoach = [...resumen.otros];
      estadoFallidoCoach = true;
      await registrarFalloCoach(symbol);
    }
  }

  /** Suma un fallo al cortacircuitos; la persistencia es best-effort. */
  async function registrarFalloCoach(symbol: string): Promise<void> {
    try {
      const estadoModulo = await import('../../coach/estado');
      const claveEstado = estadoModulo.claveEstadoCoach(symbol);
      let actual = ultimoEstadoCoach;
      if (!actual) {
        try {
          actual = estadoModulo.normalizarEstado(
            await ctx().store.getMeta<unknown>(claveEstado),
            symbol,
          );
        } catch {
          actual = estadoModulo.crearEstadoInicial(symbol);
        }
      }
      const siguiente = estadoModulo.registrarFallo(actual, ahora());
      ultimoEstadoCoach = siguiente;
      try {
        await ctx().store.setMeta(claveEstado, siguiente);
      } catch {
        // El contador sigue en memoria: bloquea esta sesión aunque no persista.
      }
    } catch {
      // Sin el módulo no hay contador; el panel ya está en silencio.
    }
  }

  /**
   * Separa las variantes que el usuario descartó para que el pintado no las
   * vuelva a mostrar mientras siga el ocultamiento de 30 días.
   */
  function actualizarVisiblesCoach(
    resumen: ResumenPanel,
    estado: CoachEstado,
    modulo: Pick<typeof import('../../coach/estado'), 'estaOculto' | 'claveVariante'>,
  ): void {
    const ahoraMs = ahora();
    const visibles = (lista: Hallazgo[]): Hallazgo[] =>
      lista.filter(
        (hallazgo) =>
          !modulo.estaOculto(estado, modulo.claveVariante(estado.symbol, hallazgo), ahoraMs),
      );
    hallazgosVisiblesCoach = visibles(resumen.hallazgos);
    otrosVisiblesCoach = visibles(resumen.otros);
  }

  /**
   * Pinta el panel con el estado en memoria. Es síncrono a propósito: el
   * feedback del usuario no puede volver a ejecutar la rejilla de C3.
   */
  function pintarPanelCoach(): void {
    const panel = porId('coachPanel');
    const estadoEl = porId('coachEstado');
    const insightEl = porId('coachInsight');
    const accionEl = porId('coachAccion');
    const hallazgosEl = porId('coachHallazgos');
    const exportBtn = porId<HTMLButtonElement>('coachExportar');
    if (!panel || !estadoEl || !insightEl || !accionEl) return;

    const resumen = ultimoResumenCoach;
    if (!resumen) return;
    const foco = ultimoFocoCoach;
    const esNuevo = ultimoAnalisisNuevoCoach;
    // Con regla inferida manda la inferencia; el plan declarado se pinta cuando
    // es la única regla que el usuario dio.
    const declarada = resumen.fraseDatos === null ? resumen.intencion : null;
    panel.hidden = false;
    if (exportBtn) exportBtn.disabled = !resumen.veredicto;
    estadoEl.textContent = declarada
      ? declarada.ratio !== null
        ? t('coach.intencionEstado', { r: declarada.ratio, n: num(resumen.operaciones) })
        : t('coach.intencionEstadoFlecha', { n: num(resumen.operaciones) })
      : resumen.clase === 'sin_dibujos'
        ? t('coach.sinDibujosEstado')
        : resumen.clase === 'sin_regla'
          ? t('coach.sinRegla')
          : resumen.clase === 'sin_parametros'
            ? t('coach.sinParametros')
            : resumen.confianza
              ? tn('coach.resumenUno', 'coach.resumen', resumen.operaciones, {
                  n: num(resumen.operaciones),
                  confianza: t(TEXTO_CONFIANZA[resumen.confianza]),
                })
              : t('coach.muestraCorta', { n: resumen.operaciones });
    if (esNuevo) {
      estadoEl.textContent = `${t('coach.nuevo')} · ${estadoEl.textContent ?? ''}`;
    }
    insightEl.textContent = declarada
      ? textoIntencion(declarada)
      : resumen.fraseDatos
        ? fraseInferencia(resumen.fraseDatos)
        : t('coach.sinVeredicto');
    // La tarjeta de foco ya lleva la acción: repetirla arriba es ruido.
    accionEl.textContent = foco
      ? ''
      : declarada
        ? t(
            declarada.estado === 'valida'
              ? 'coach.intencionAccion'
              : 'coach.intencionAccionRevisar',
          )
        : resumen.estado
          ? t(TEXTO_ESTADO_COACH[resumen.estado])
          : resumen.clase === 'sin_dibujos'
            ? t('coach.sinDibujos')
            : '';
    if (hallazgosEl) {
      if (foco) {
        hallazgosEl.innerHTML = tarjetaFoco(foco, resumen);
      } else {
        const otros = otrosVisiblesCoach.length
          ? `<details class="coach-otros"><summary>${escapeHtml(
              t('coach.otros'),
            )}</summary>${otrosVisiblesCoach.map(tarjetaHallazgo).join('')}</details>`
          : '';
        hallazgosEl.innerHTML = `${hallazgosVisiblesCoach.map(tarjetaHallazgo).join('')}${otros}`;
      }
    }
  }

  /**
   * Cada carga de dataset estrena un `PaperExecutionAdapter` nuevo, y sus ids de
   * posición vuelven a empezar en `pos1`. Lo que quedara abierto pertenecía al
   * adaptador anterior, que se descarta: sin limpiar, el cierre del nuevo `pos1`
   * se tomaría por el de la operación vieja y no se anotaría nada.
   */
  function cambiarFicha(spec: InstrumentSpec | null): void {
    generacion += 1;
    openPositions.clear();
    loggedPositions.clear();
    ficha = spec;
  }

  /** Excursiones máximas (MFE/MAE): se miden con el máximo y el mínimo de la vela. */
  function actualizarExcursiones(bar: { high: number; low: number }): void {
    const multiplier = ficha?.multiplier ?? 1;
    for (const pos of openPositions.values()) {
      const qty = pos.quantity || 1;
      const favorable =
        (pos.side === 'buy' ? bar.high - pos.entry : pos.entry - bar.low) * qty * multiplier;
      const adverse =
        (pos.side === 'buy' ? pos.entry - bar.low : bar.high - pos.entry) * qty * multiplier;
      if (favorable > pos.mfe) pos.mfe = favorable;
      if (adverse > pos.mae) pos.mae = adverse;
    }
  }

  /** Mantiene el SL/TP anotados al día cuando el gráfico los mueve. */
  function sincronizarPosiciones(posiciones: readonly TradingPosition[]): void {
    for (const live of posiciones) {
      const tracked = openPositions.get(live.id);
      if (!tracked) continue;
      tracked.sl = live.stopLoss;
      tracked.tp = live.takeProfit;
    }
  }

  function onSpecChange(event: Event): void {
    const { store } = ctx();
    const target = event.target as HTMLElement | null;
    const key = target?.dataset.spec;
    if (!key || !ficha) return;
    if (key === 'session') {
      const select = target as HTMLSelectElement;
      const preset = SESSION_PRESETS[select.value];
      if (!preset) return;
      ficha = normalizeSpec({
        ...ficha,
        session: preset.session,
        timezone: preset.timezone,
        sessions: preset.sessions,
      });
      const siguiente = ficha;
      void store.saveInstrument(siguiente).then(() => {
        ctx().bus.emit('instrument:changed', { symbol: siguiente.symbol });
      });
      return;
    }
    const input = target as HTMLInputElement;
    const value = Number.parseFloat((input?.value ?? '').replace(',', '.'));
    const required = key === 'tickSize' || key === 'multiplier';
    if (!Number.isFinite(value) || value < 0 || (required && value === 0)) {
      void render();
      return;
    }
    ficha = normalizeSpec({ ...ficha, [key]: value });
    void store.saveInstrument(ficha).then(() => render());
  }

  function onPortfolioChange(event: Event): void {
    const { store } = ctx();
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.dataset.portfolio === 'account') {
      accountCurrency = (target as HTMLSelectElement).value || accountCurrency;
      void store.setMeta('accountCurrency', accountCurrency).then(() => void render());
      return;
    }
    const currency = target.dataset.fx;
    if (!currency) return;
    const value = Number.parseFloat(
      ((target as HTMLInputElement).value ?? '').replace(',', '.'),
    );
    if (Number.isFinite(value) && value > 0) {
      fxRates[currency] = value;
      void store.setMeta('fxRates', fxRates).then(() => void render());
    } else if (fxRates[currency] !== undefined) {
      // Campo vacío o no válido: se olvida el cambio, para no seguir usando uno viejo.
      delete fxRates[currency];
      void store.setMeta('fxRates', fxRates).then(() => void render());
    }
  }

  async function exportar(): Promise<void> {
    const { entitlement, store } = ctx();
    if (!entitlement.permisos().exportar) {
      ctx().shell.toast(t('lectura.exportar'));
      return;
    }
    const trades = await store.listTrades();
    const blob = new Blob([JSON.stringify(trades, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `klinario-diario-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  /** C5: guarda el informe y lo exporta como PNG + vista imprimible (PDF). */
  async function exportarCoach(): Promise<void> {
    const { chart, entitlement, shell, store } = ctx();
    // Fase 2: el informe del coach es de Precisión en adelante (coach +
    // exportar firmados); sin ambos permisos no se genera nada.
    const permisosCoach = entitlement.permisos();
    if (!permisosCoach.coachVisible || !permisosCoach.exportar) {
      shell.toast(t('lectura.exportar'));
      return;
    }
    const resumen = ultimoResumenCoach;
    const analisis = ultimoAnalisisCoach;
    const veredicto = resumen?.veredicto;
    if (!resumen || !veredicto || !analisis) {
      shell.toast(t('coach.exportarSin'));
      return;
    }

    const [{ construirInforme }, exportar] = await Promise.all([
      import('../../coach/informe'),
      import('../../coach/exportar'),
    ]);
    const creado = Math.floor(Date.now() / 1000);
    const derecho = entitlement.derecho();
    const informe = construirInforme({
      analisis,
      bars: ultimasBarsCoach,
      simbolo: ultimoSimboloCoach,
      temporalidad: ultimaTemporalidadCoach,
      creado,
      referido: derecho?.codigoPropio,
      // El informe visible lleva los tres seleccionados; "otros" queda en el panel.
      hallazgos: resumen.hallazgos,
    });
    if (!informe) {
      shell.toast(t('coach.exportarSin'));
      return;
    }

    try {
      await store.saveCoachInforme({
        hash: informe.hash,
        datosHash: informe.datos.hash,
        creado: informe.creado,
        informe,
      });
    } catch {
      // Exportar sigue aunque IndexedDB rechace la copia del informe.
    }

    const total = veredicto.metricas.total;
    const metricas = [
      tn('coach.informe.operacionesUno', 'coach.informe.operaciones', total.operaciones, {
        n: num(total.operaciones),
      }),
      t('coach.informe.media', { r: total.expectancy.toFixed(2) }),
    ];
    if (total.profitFactor !== null) {
      metricas.push(
        t('coach.informe.ganancia', { n: Math.round(total.profitFactor * 100) }),
      );
    }
    const barrasToque = analisis.geometria?.barrasToque ?? [];
    const toques = barrasToque.length
      ? tn('coach.informe.toquesUno', 'coach.informe.toques', barrasToque.length, {
          n: barrasToque.length,
          barras: barrasToque.map((bar) => `#${bar + 1}`).join(', '),
        })
      : undefined;
    const reporte: ReporteVisible = {
      titulo: `${t('coach.kicker')} · ${ultimoSimboloCoach}`,
      subtitulo: `${ultimoSimboloCoach} · ${ultimaTemporalidadCoach} · ${fechaCorta(
        ultimasBarsCoach[0]?.time ?? creado * 1000,
      )} — ${fechaCorta(ultimasBarsCoach.at(-1)?.time ?? creado * 1000)}`,
      estado: t(TEXTO_ESTADO_COACH[resumen.estado ?? 'no_concluyente']),
      frase: resumen.fraseDatos
        ? fraseInferencia(resumen.fraseDatos)
        : resumen.intencion
          ? textoIntencion(resumen.intencion)
          : t('coach.sinVeredicto'),
      ...(toques ? { toques } : {}),
      metricas,
      hallazgos: resumen.hallazgos.map((hallazgo) => {
        const claves = TEXTO_HALLAZGO[hallazgo.id];
        return {
          titulo: t(claves.titulo),
          texto: textoHallazgo(hallazgo),
        };
      }),
      pie: tn('coach.informe.pieUno', 'coach.informe.pie', total.operaciones, {
        n: num(total.operaciones),
      }),
      hash: informe.hash,
      motor: informe.motor,
      fecha: fechaCorta(informe.creado * 1000),
      ...(informe.referido ? { referido: informe.referido } : {}),
    };

    let captura: string | null = null;
    try {
      const chartApi = chart.chart();
      const blob = chartApi ? await chartApi.screenshotBlob() : null;
      captura = await exportar.capturaDataUrl(blob);
    } catch {
      captura = null;
    }

    await exportar.descargarInformePng(reporte, captura);
    const abierto = exportar.abrirInformePdf(reporte, captura);
    shell.toast(abierto ? t('coach.exportarListo') : t('coach.exportarPdf'));
  }

  async function borrar(): Promise<void> {
    const { bus, store } = ctx();
    if (!window.confirm('¿Borrar todo el diario de operaciones?')) return;
    await store.clearTrades();
    cacheTrades = null;
    await refreshBadge();
    await render();
    bus.emit('journal:changed', { total: 0 });
  }

  /**
   * Única vía de fijación del capital (chips del diario y campo del ticket
   * del dock convergen aquí). Persiste, repinta y emite `capital:changed`
   * para que el papel y el ticket se enteren en caliente.
   */
  async function fijarCapital(nuevo: number): Promise<void> {
    if (!Number.isFinite(nuevo) || !(nuevo > 0)) return;
    capital = nuevo;
    await ctx().store.setMeta('capital', capital);
    ctx().bus.emit('capital:changed', { capital });
    void render();
  }

  function montar(): void {
    const { dom, bus, entitlement } = ctx();
    // El diario repinta su propia puerta cuando cambia el derecho.
    bus.on('entitlement:changed', () => {
      dom.exportBtn.disabled = !entitlement.permisos().exportar;
      void renderCoach();
    });
    // El coach arranca con la gráfica: se recalcula al cargar o borrar la serie,
    // sin esperar a que el usuario abra el diario.
    bus.on('dataset:changed', () => {
      void renderCoach();
    });
    dom.ops.addEventListener('click', () => abrir());
    dom.btnOpenDiario?.addEventListener('click', () => abrir());
    dom.instrument.addEventListener('change', onSpecChange);
    dom.capitalChips.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-capital]');
      if (!btn) return;
      const valor = Number(btn.dataset.capital) || capital;
      void fijarCapital(valor);
    });
    dom.sheetClose.addEventListener('click', () => dom.sheet.close());
    dom.tradeList.addEventListener('change', onPortfolioChange);
    dom.tradeList.addEventListener('input', onPortfolioChange);
    dom.wipe.addEventListener('click', () => void borrar());
    dom.exportBtn.addEventListener('click', () => void exportar());
    porId<HTMLButtonElement>('coachExportar')?.addEventListener('click', () => {
      void exportarCoach();
    });
    porId('coachHallazgos')?.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement | null)?.closest?.<HTMLButtonElement>('[data-coach-feedback]');
      if (!btn) return;
      const feedback = btn.dataset.coachFeedback as 'util' | 'no_util' | 'ya_sabia' | undefined;
      if (!feedback) return;
      void aplicarFeedbackCoach(feedback);
    });
  }

  async function aplicarFeedbackCoach(feedback: 'util' | 'no_util' | 'ya_sabia'): Promise<void> {
    const { store } = ctx();
    const symbol = ctx().estado.get().dataset?.symbol;
    if (!symbol || !ultimoFocoCoach) return;
    const estadoModulo = await import('../../coach/estado');
    const claveEstado = estadoModulo.claveEstadoCoach(symbol);
    const guardado = await store.getMeta<unknown>(claveEstado);
    const estado = estadoModulo.normalizarEstado(guardado, symbol);
    const nuevo = estadoModulo.aplicarFeedback(estado, feedback, ahora());
    try {
      await store.setMeta(claveEstado, nuevo);
    } catch (error) {
      // Sin persistencia el descarte volvería al recargar: no se finge.
      console.warn('No se pudo guardar el feedback del coach:', error);
      return;
    }
    // El análisis no cambia, solo el foco: reevaluar la rejilla aquí repetiría
    // los remuestreos de C3 y volvería a pintar la tarjeta descartada.
    ultimoFocoCoach = nuevo.foco;
    if (!ultimoResumenCoach) {
      await renderCoach();
      return;
    }
    actualizarVisiblesCoach(ultimoResumenCoach, nuevo, estadoModulo);
    pintarPanelCoach();
  }

  function abrir(): void {
    const { dom } = ctx();
    dom.sheet.showModal();
    void render();
  }

  /** Carga el capital y los tipos de cambio persistidos. Se llama al arrancar. */
  async function hidratar(): Promise<void> {
    const { store } = ctx();
    const storedCapital = await store.getMeta<number>('capital');
    if (typeof storedCapital === 'number' && storedCapital > 0) capital = storedCapital;
    const storedAccount = await store.getMeta<string>('accountCurrency');
    if (typeof storedAccount === 'string' && storedAccount) accountCurrency = storedAccount;
    const storedFx = await store.getMeta<Record<string, number>>('fxRates');
    if (storedFx && typeof storedFx === 'object') {
      for (const [k, v] of Object.entries(storedFx)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) fxRates[k] = v;
      }
    }
  }

  return {
    montar,
    abrir,
    render,
    renderLimitado,
    refreshBadge,
    registrarFill,
    anotarIntencion,
    renderCoach,
    ficha: () => ficha,
    usarFicha: cambiarFicha,
    actualizarExcursiones,
    sincronizarPosiciones,
    exportar,
    borrar,
    capital: () => capital,
    fijarCapital,
    hidratar,
  };
}

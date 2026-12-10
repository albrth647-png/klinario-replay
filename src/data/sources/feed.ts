/**
 * Fase 8 — Feed de datos M1.
 *
 * Orquesta la descarga: consulta la cobertura del almacén, pide al adaptador
 * los bloques que faltan, fusiona por tiempo (dedupe), descarta la vela en
 * formación y guarda en el almacén por bloques de mes.
 */

import type { MarketDataSource, BarRequest, Bar } from './types';
import { M1Store, monthKeyFromTime, type M1StoreLike } from './m1store';
import { agregar, minutosDe } from '../aggregate';

export type EnsureCoverageRequest = {
  symbol: string;
  timeframe: 'M1';
  before: number;
  limit: number;
};

export type FeedResult = {
  /** Velas nuevas (las que se acaban de descargar), de antigua a nueva. */
  newBars: Bar[];
  /** Velas totales servidas (nuevas + cacheadas), de antigua a nueva. */
  bars: Bar[];
};

/**
 * Feed de datos M1. Orquesta la descarga y el almacenamiento.
 */
/** Tope de peticiones seguidas al pedir historia: acota el trabajo por scroll. */
const PAGINAS_MAX = 16;

/**
 * D6-3: minutos M1 a pedir en una temporalidad mensual (`NM`, sin duración
 * fija). Se deriva del calendario: desde el inicio del bloque más antiguo
 * que podría hacer falta (con un bloque de margen) hasta `before`.
 */
function minutosVisiblesDelMes(before: number, tf: string, limit: number): number {
  const m = /^(\d+)M$/.exec(tf.trim());
  const n = m ? Math.max(1, Number(m[1])) : 1;
  const d = new Date(before);
  const mesAncla = Math.floor(d.getUTCMonth() / n) * n;
  const desde = Date.UTC(d.getUTCFullYear(), mesAncla - limit * n, 1);
  return Math.max(1440, Math.ceil((before - desde) / 60_000));
}

/** Opciones del cargador de historial. */
export type HistoryLoaderOptions = {
  /** Temporalidad que el gráfico está mostrando ahora mismo. */
  timeframe: () => string;
  /** Primer instante con datos propios. Antes de ahí no hay historia que servir. */
  since?: () => number | undefined;
};

export class DataFeed {
  private store: M1StoreLike;
  private source: MarketDataSource | null;

  constructor(source: MarketDataSource | null, store: M1StoreLike = new M1Store()) {
    this.source = source;
    this.store = store;
  }

  /** Cambia la fuente de datos. `null` = este activo no tiene fuente. */
  setSource(source: MarketDataSource | null): void {
    this.source = source;
  }

  /** ¿Hay fuente? Sin ella no se descarga nada, y nunca se inventan velas. */
  get hasSource(): boolean {
    return this.source !== null;
  }

  /** Devuelve el almacén subyacente. */
  getStore(): M1StoreLike {
    return this.store;
  }

  /**
   * Asegura que haya velas disponibles para el rango pedido.
   * Descarga los bloques que faltan, los guarda y devuelve las velas.
   */
  async ensureCoverage(request: EnsureCoverageRequest): Promise<Bar[]> {
    const source = this.source;
    if (!source) throw new Error('No hay fuente de datos para este activo.');

    const { symbol, timeframe, before, limit } = request;
    const stepMs = 60_000; // 1 minuto

    // 1. Calcular el rango que necesitamos: [before - limit*stepMs, before)
    const fromNeeded = before - limit * stepMs;
    const toNeeded = before - stepMs; // sin la vela en formación

    // 2. Consultar cobertura actual.
    const cachedBars = await this.store.getBars(symbol, timeframe, fromNeeded, toNeeded);

    // 3. Si ya tenemos todo lo pedido, servir del cache.
    if (cachedBars.length >= limit * 0.9) {
      // Tenemos al menos el 90% de lo pedido: servir lo que hay.
      return cachedBars.slice(-limit);
    }

    // 4. Pedir al adaptador los bloques que faltan.
    const fetchLimit = Math.min(limit, source.capabilities().maxPerCall);
    const fetchRequest: BarRequest = {
      symbol,
      timeframe,
      before: toNeeded + stepMs, // pedimos hasta `before` (exclusive)
      limit: fetchLimit,
    };

    let fetched: Bar[];
    try {
      fetched = await source.fetchBars(fetchRequest);
    } catch (error) {
      // Si falla la descarga, servir lo que tengamos en cache.
      if (cachedBars.length > 0) return cachedBars.slice(-limit);
      throw error;
    }

    // 5. Filtrar la vela en formación (la que tiene time >= before).
    const validFetched = fetched.filter((b) => b.time < before);

    // 6. Guardar en bloques mensuales.
    await this.saveToStore(symbol, timeframe, validFetched);

    // 7. Fusionar cache + nuevas, dedupe por time, ordenar.
    const allBars = await this.store.getBars(symbol, timeframe, fromNeeded, toNeeded);
    return allBars.slice(-limit);
  }

  /**
   * Guarda velas en el almacén por bloques de mes.
   */
  private async saveToStore(symbol: string, timeframe: 'M1', bars: Bar[]): Promise<void> {
    // Agrupar por mes.
    const byMonth = new Map<string, Bar[]>();
    for (const bar of bars) {
      const key = monthKeyFromTime(bar.time);
      if (!byMonth.has(key)) byMonth.set(key, []);
      byMonth.get(key)!.push(bar);
    }

    for (const [month, monthBars] of byMonth) {
      const sorted = monthBars.sort((a, b) => a.time - b.time);
      const block = {
        month,
        bars: sorted,
        from: sorted[0].time,
        to: sorted[sorted.length - 1].time,
        sourceId: this.source?.id ?? 'none',
        savedAt: Date.now(),
      };
      await this.store.putBlock(symbol, timeframe, block);
    }
  }

  /**
   * Crea una función compatible con `chart.setHistoryLoader`.
   *
   * El gráfico llama con `(before, limit)` y espera hasta `limit` velas
   * **en la temporalidad que está mostrando**. La fuente solo entrega M1, así
   * que aquí se piden los minutos necesarios y se agregan antes de devolver:
   * 5 velas de 4 h son 1.200 velas de 1 minuto, no 5.
   *
   * Nunca inventa datos: sin fuente, sin historia anterior o con la fuente
   * agotada, devuelve lo que haya (a menudo nada) y el gráfico deja de pedir.
   */
  createHistoryLoader(symbol: string, opciones: HistoryLoaderOptions): (before: number, limit: number) => Promise<Bar[]> {
    return async (before: number, limit: number): Promise<Bar[]> => {
      const source = this.source;
      if (!source || !(limit > 0)) return [];

      const tf = opciones.timeframe();
      const minutos = minutosDe(tf);
      const since = opciones.since?.();
      if (since !== undefined && before <= since) return [];

      const tope = Math.max(1, source.capabilities().maxPerCall || 1000);
      // D6-3: en temporalidades mensuales (minutosDe = null) la cota se deriva
      // del calendario visible — desde el inicio del bucket más antiguo pedido
      // hasta `before` — no de un día fijo (1440 pedía ~1/30 de la historia).
      const necesarias = minutos !== null ? limit * minutos : minutosVisiblesDelMes(before, tf, limit);

      let recogidas: Bar[] = [];
      let cursor = before;

      for (let pagina = 0; pagina < PAGINAS_MAX && recogidas.length < necesarias; pagina++) {
        const pedir = Math.min(necesarias - recogidas.length, tope);
        let trozo: Bar[];
        try {
          trozo = await this.ensureCoverage({ symbol, timeframe: 'M1', before: cursor, limit: pedir });
        } catch {
          break; // fuente caída: se sirve lo ya recogido, sin inventar
        }
        const masViejas = trozo.filter((b) => b.time < cursor);
        if (masViejas.length === 0) break; // no hay más historia
        recogidas = masViejas.concat(recogidas);
        cursor = masViejas[0]!.time;
        if (since !== undefined && cursor <= since) break;
      }

      const desde = since ?? Number.NEGATIVE_INFINITY;
      const validas = recogidas.filter((b) => b.time < before && b.time >= desde);
      const velas = minutos === 1 ? validas : agregar(validas, tf);
      return velas.slice(-limit);
    };
  }
}
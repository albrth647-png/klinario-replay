/**
 * Fase 8 — Registro de fuentes de datos M1.
 *
 * Catálogo de fuentes disponibles y lógica de selección por clase de activo.
 * En F8.0 solo incluye el adaptador falso; las fuentes reales se añaden en
 * F8.1 (Binance), F8.2 (FXAbsolute) y F8.5 (MT5).
 */

import type { MarketDataSource, SourceId } from './types';
import { FakeDataSource } from './types';
import { BinanceDataSource } from './binance';
import { FxAbsoluteDataSource } from './fxabsolute-source';
import { Mt5DataSource } from './mt5';

export type SourceCatalog = {
  /** Todas las fuentes disponibles. */
  sources: MarketDataSource[];
  /** Devuelve una fuente por su id. */
  get(id: SourceId): MarketDataSource | undefined;
  /**
   * Devuelve la fuente recomendada para una clase de activo, o `null` si no hay
   * ninguna. Nunca devuelve la fuente sintética como respaldo: inventar velas
   * en una serie real corrompe el gráfico y el diario.
   */
  forAssetClass(assetClass: string): MarketDataSource | null;
  /** Devuelve todas las fuentes que soportan un símbolo (por búsqueda). */
  search(query: string): Promise<{ source: MarketDataSource; symbol: string; label: string }[]>;
};

/**
 * Catálogo en memoria. En F8.0 solo contiene el adaptador falso.
 * Las fuentes reales se registran aquí conforme se implementen.
 */
class InMemoryCatalog implements SourceCatalog {
  private readonly map = new Map<SourceId, MarketDataSource>();

  constructor(sources: MarketDataSource[]) {
    for (const s of sources) {
      this.map.set(s.id, s);
    }
  }

  get sources(): MarketDataSource[] {
    return [...this.map.values()];
  }

  get(id: SourceId): MarketDataSource | undefined {
    return this.map.get(id);
  }

  forAssetClass(assetClass: string): MarketDataSource | null {
    // Selección por clase de activo:
    //   crypto → binance (sin key, CORS *, REST + ZIP mensual)
    //   forex/index/commodity/gold → fxabsolute (sin key, CORS *, binario ~38MB)
    //   synth → la fuente sintética, solo si se pide a propósito
    //   cualquier otra (generic, stock, future) → sin fuente
    //
    // La fuente sintética NO es un respaldo: sus velas valen ~100 USD y se
    // colarían en cualquier serie real. Sin fuente, el gráfico se queda con los
    // datos importados y no pide historia.
    if (assetClass === 'crypto') return this.map.get('binance') ?? null;
    if (assetClass === 'forex' || assetClass === 'index' || assetClass === 'commodity' || assetClass === 'gold') {
      return this.map.get('fxabsolute') ?? null;
    }
    if (assetClass === 'synthetic') return this.map.get('fake') ?? null;
    return null;
  }

  async search(query: string): Promise<{ source: MarketDataSource; symbol: string; label: string }[]> {
    const results: { source: MarketDataSource; symbol: string; label: string }[] = [];
    for (const source of this.map.values()) {
      const found = await source.searchInstruments(query);
      for (const item of found) {
        results.push({ source, symbol: item.symbol, label: item.label });
      }
    }
    return results;
  }
}

/**
 * Crea el catálogo con las fuentes disponibles.
 * En F8.0 solo incluye el adaptador falso.
 */
export function createCatalog(): SourceCatalog {
  const sources: MarketDataSource[] = [new FakeDataSource(), new BinanceDataSource(), new FxAbsoluteDataSource(), new Mt5DataSource()];
  return new InMemoryCatalog(sources);
}

/**
 * Instancia global del catálogo. Se inicializa al arrancar la app.
 */
let catalog: SourceCatalog | null = null;

export function getCatalog(): SourceCatalog {
  if (!catalog) {
    catalog = createCatalog();
  }
  return catalog;
}

export function setCatalog(c: SourceCatalog): void {
  catalog = c;
}
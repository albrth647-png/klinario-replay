/**
 * Fase 8.3 — Fuente de datos FXAbsolute implementando MarketDataSource.
 */

import type { MarketDataSource, BarRequest, Bar, SourceCapabilities, LicenseInfo } from './types';
import {
  downloadInstrument,
  isValidSymbol,
  FXABSOLUTE_INSTRUMENTS,
  FXABSOLUTE_NAMES,
} from './fxabsolute';

export class FxAbsoluteDataSource implements MarketDataSource {
  id = 'fxabsolute' as const;
  label = 'FXAbsolute (forex, oro, índices, crypto)';

  /** Cache en memoria: símbolo → todas las barras. */
  private cache = new Map<string, Bar[]>();

  capabilities(): SourceCapabilities {
    return {
      timeframes: ['M1'],
      historyFrom: Date.UTC(2021, 0, 1), // datos desde 2021
      maxPerCall: 100_000, // todo el archivo de una vez
    };
  }

  license(): LicenseInfo {
    return {
      name: 'FXAbsolute public data (Dukascopy-derived)',
      commercialUse: false, // datos derivados de Dukascopy; verificar términos
      attribution: 'Datos proporcionados por FXAbsolute (fxabsolute.com)',
      url: 'https://fxabsolute.com',
    };
  }

  async searchInstruments(query: string): Promise<{ symbol: string; label: string }[]> {
    const q = query.toLowerCase();
    return FXABSOLUTE_INSTRUMENTS
      .filter((s) => s.toLowerCase().includes(q) || (FXABSOLUTE_NAMES[s] ?? '').toLowerCase().includes(q))
      .map((s) => ({ symbol: s, label: FXABSOLUTE_NAMES[s] ?? s }));
  }

  async fetchBars(request: BarRequest): Promise<Bar[]> {
    const { symbol, before, limit } = request;
    const sym = symbol.toUpperCase();

    if (!isValidSymbol(sym)) {
      throw new Error(`Símbolo no disponible en FXAbsolute: ${sym}`);
    }

    // Obtener datos (del cache o descargando).
    let allBars = this.cache.get(sym);
    if (!allBars) {
      allBars = await downloadInstrument(sym);
      this.cache.set(sym, allBars);
    }

    // Filtrar: velas ANTERIORES a `before`, hasta `limit`.
    const filtered = allBars.filter((b) => b.time < before);
    // Tomar las últimas `limit` (las más cercanas a `before`).
    const result = filtered.slice(-limit);

    // Descartar la vela en formación (la última del archivo si es parcial).
    // FXAbsolute entrega datos completos, así que no hay vela en formación.
    // Pero por seguridad, si la última barra es del futuro, la descartamos.
    const now = Date.now();
    while (result.length > 0 && result[result.length - 1].time > now) {
      result.pop();
    }

    return result;
  }

  /** Limpia el cache en memoria. */
  clearCache(): void {
    this.cache.clear();
  }

  /** Devuelve el número de instrumentos disponibles. */
  getInstrumentCount(): number {
    return FXABSOLUTE_INSTRUMENTS.length;
  }
}
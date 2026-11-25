/**
 * Fase 8 — Tipos base para fuentes de datos M1.
 *
 * Cada fuente implementa `MarketDataSource`. El motor del gráfico solo ve `fetchBars`,
 * que siempre devuelve velas de antigua a nueva, en UTC y sin la vela en formación.
 */

export type Bar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type BarRequest = {
  /** Símbolo canónico del catálogo (no el del bróker). */
  symbol: string;
  /** Temporalidad fija en esta fase. */
  timeframe: 'M1';
  /** Marca de tiempo en ms; pedimos velas ANTERIORES a esta marca. */
  before: number;
  /** Máximo de velas a devolver. */
  limit: number;
};

export type LicenseInfo = {
  /** Nombre de la fuente, p. ej. "Binance public market data". */
  name: string;
  /** Si permite uso comercial. */
  commercialUse: boolean;
  /** Texto de atribución opcional. */
  attribution?: string;
  /** URL de los términos. */
  url: string;
};

export type SourceCapabilities = {
  /** Temporalidades soportadas (solo 'M1' en esta fase). */
  timeframes: string[];
  /** Marca de tiempo en ms del primer dato disponible. */
  historyFrom: number;
  /** Máximo de velas por llamada. */
  maxPerCall: number;
};

export type SourceId = 'binance' | 'fxabsolute' | 'mt5' | 'fake';

export type MarketDataSource = {
  /** Identificador único de la fuente. */
  id: SourceId;
  /** Etiqueta legible para la UI. */
  label: string;
  /** Capacidades de la fuente. */
  capabilities(): SourceCapabilities;
  /** Información de licencia. */
  license(): LicenseInfo;
  /** Busca instrumentos disponibles. */
  searchInstruments(query: string): Promise<{ symbol: string; label: string }[]>;
  /** Descarga velas M1. Siempre devuelve de antigua a nueva, sin vela en formación. */
  fetchBars(request: BarRequest): Promise<Bar[]>;
};

/**
 * Adaptador falso para pruebas y desarrollo.
 * Genera velas sintéticas deterministas para validar la arquitectura sin red.
 */
export class FakeDataSource implements MarketDataSource {
  id: SourceId = 'fake';
  label = 'Fuente de prueba (sintética)';

  private readonly basePrice: number;
  private readonly volatility: number;

  constructor(basePrice = 100, volatility = 0.5) {
    this.basePrice = basePrice;
    this.volatility = volatility;
  }

  capabilities(): SourceCapabilities {
    return {
      timeframes: ['M1'],
      historyFrom: Date.UTC(2020, 0, 1),
      maxPerCall: 1000,
    };
  }

  license(): LicenseInfo {
    return {
      name: 'Datos sintéticos de prueba',
      commercialUse: true,
      url: 'https://example.com/fake-license',
    };
  }

  async searchInstruments(query: string): Promise<{ symbol: string; label: string }[]> {
    const all = [
      { symbol: 'FAKEUSD', label: 'Activo sintético de prueba' },
      { symbol: 'TESTIDX', label: 'Índice sintético de prueba' },
    ];
    const q = query.toLowerCase();
    return all.filter((i) => i.symbol.toLowerCase().includes(q) || i.label.toLowerCase().includes(q));
  }

  async fetchBars(request: BarRequest): Promise<Bar[]> {
    const { before, limit } = request;
    const stepMs = 60_000; // 1 minuto
    const bars: Bar[] = [];
    let t = before - stepMs;
    // Generador determinista basado en el timestamp.
    for (let i = 0; i < limit && t >= Date.UTC(2020, 0, 1); i++) {
      const seed = t / 1000;
      const open = this.basePrice + Math.sin(seed * 0.001) * this.volatility * 10;
      const close = open + Math.cos(seed * 0.002) * this.volatility;
      const high = Math.max(open, close) + Math.abs(Math.sin(seed * 0.003)) * this.volatility * 0.5;
      const low = Math.min(open, close) - Math.abs(Math.cos(seed * 0.004)) * this.volatility * 0.5;
      const volume = 100 + Math.abs(Math.sin(seed * 0.005)) * 50;
      bars.unshift({ time: t, open, high, low, close, volume });
      t -= stepMs;
    }
    return bars;
  }
}
/**
 * Fase 8.1 — Adaptador Binance M1 REST.
 *
 * Descarga velas M1 desde `data-api.binance.vision` (sin autenticación, CORS abierto).
 * Pagina hacia atrás por cursor (endTime), descarta la vela en formación y
 * respeta el peso de rate limit con reintentos exponenciales.
 */

import type { MarketDataSource, BarRequest, Bar, LicenseInfo, SourceCapabilities } from './types';

const BASE_URL = 'https://data-api.binance.vision/api/v3';
const KLINE_INTERVAL = '1m';
const MAX_PER_CALL = 1000;
const WEIGHT_PER_CALL = 2;
const RATE_LIMIT_WEIGHT_PER_MIN = 6000;

/** Símbolos cripto comunes que Binance soporta. */
const COMMON_SYMBOLS: { symbol: string; label: string }[] = [
  { symbol: 'BTCUSDT', label: 'Bitcoin / USDT' },
  { symbol: 'ETHUSDT', label: 'Ethereum / USDT' },
  { symbol: 'BNBUSDT', label: 'BNB / USDT' },
  { symbol: 'SOLUSDT', label: 'Solana / USDT' },
  { symbol: 'XRPUSDT', label: 'XRP / USDT' },
  { symbol: 'ADAUSDT', label: 'Cardano / USDT' },
  { symbol: 'DOGEUSDT', label: 'Dogecoin / USDT' },
  { symbol: 'AVAXUSDT', label: 'Avalanche / USDT' },
  { symbol: 'DOTUSDT', label: 'Polkadot / USDT' },
  { symbol: 'MATICUSDT', label: 'Polygon / USDT' },
  { symbol: 'LINKUSDT', label: 'Chainlink / USDT' },
  { symbol: 'LTCUSDT', label: 'Litecoin / USDT' },
  { symbol: 'TRXUSDT', label: 'TRON / USDT' },
  { symbol: 'ATOMUSDT', label: 'Cosmos / USDT' },
  { symbol: 'UNIUSDT', label: 'Uniswap / USDT' },
  { symbol: 'ETCUSDT', label: 'Ethereum Classic / USDT' },
  { symbol: 'XLMUSDT', label: 'Stellar / USDT' },
  { symbol: 'NEARUSDT', label: 'NEAR Protocol / USDT' },
  { symbol: 'APTUSDT', label: 'Aptos / USDT' },
  { symbol: 'ARBUSDT', label: 'Arbitrum / USDT' },
];

/** Error tipado para respuestas de Binance. */
export class BinanceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'BinanceError';
  }

  /** Si el error es reintentable (429, 418, 5xx, red). */
  isRetryable(): boolean {
    return this.statusCode === 429 || this.statusCode === 418 || this.statusCode >= 500;
  }
}

/** Convierte un kline de Binance (array de arrays) a Bar. */
function klineToBar(kline: unknown[]): Bar {
  // [openTime, open, high, low, close, volume, closeTime, ...]
  return {
    time: Number(kline[0]), // openTime en ms
    open: Number(kline[1]),
    high: Number(kline[2]),
    low: Number(kline[3]),
    close: Number(kline[4]),
    volume: Number(kline[5]),
  };
}

/** Espera un número de ms. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Adaptador Binance para datos M1.
 */
export class BinanceDataSource implements MarketDataSource {
  id = 'binance' as const;
  label = 'Binance (cripto)';

  /** Peso consumido en la ventana actual (reset cada minuto). */
  private weightUsed = 0;
  private weightWindowStart = Date.now();

  capabilities(): SourceCapabilities {
    return {
      timeframes: ['M1'],
      historyFrom: Date.UTC(2017, 7, 17), // 2017-08-17
      maxPerCall: MAX_PER_CALL,
    };
  }

  license(): LicenseInfo {
    return {
      name: 'Binance public market data',
      commercialUse: false,
      attribution: 'Datos de mercado proporcionados por Binance.',
      url: 'https://www.binance.com/en/terms',
    };
  }

  async searchInstruments(query: string): Promise<{ symbol: string; label: string }[]> {
    const q = query.toLowerCase().trim();
    if (!q) return COMMON_SYMBOLS.slice(0, 10);
    return COMMON_SYMBOLS.filter(
      (s) =>
        s.symbol.toLowerCase().includes(q) ||
        s.label.toLowerCase().includes(q) ||
        s.symbol.toLowerCase().replace('usdt', '').includes(q),
    );
  }

  /**
   * Descarga velas M1 anteriores a `request.before`.
   * Usa endTime = before - 1 para obtener velas estrictamente anteriores.
   */
  async fetchBars(request: BarRequest): Promise<Bar[]> {
    const { symbol, before, limit } = request;
    const cappedLimit = Math.min(limit, MAX_PER_CALL);
    const endTime = before - 1; // velas estrictamente anteriores

    // Respetar rate limit: si nos acercamos al límite, esperar.
    await this.waitForWeight(WEIGHT_PER_CALL);

    const url = new URL(`${BASE_URL}/klines`);
    url.searchParams.set('symbol', symbol.toUpperCase());
    url.searchParams.set('interval', KLINE_INTERVAL);
    url.searchParams.set('limit', String(cappedLimit));
    url.searchParams.set('endTime', String(endTime));

    const bars = await this.fetchWithRetry(url.toString());

    // Descartar la vela en formación: solo velas cuyo closeTime < now.
    const now = Date.now();
    const validBars = bars.filter((b) => {
      // Binance no devuelve closeTime en nuestro Bar, pero el kline original sí.
      // Como convertimos a Bar antes, necesitamos filtrar aquí.
      // La última vela devuelta por Binance puede estar en formación si endTime
      // es muy reciente. Filtramos por tiempo < now - 60000 (al menos 1 minuto
      // en el pasado para asegurar que la vela está cerrada).
      return b.time < now - 60_000;
    });

    // Binance devuelve de antigua a nueva; ya está en el orden correcto.
    return validBars;
  }

  /** Fetch con reintentos exponenciales ante 429/418/5xx. */
  private async fetchWithRetry(url: string, maxRetries = 5): Promise<Bar[]> {
    let lastError: BinanceError | null = null;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        this.weightUsed += WEIGHT_PER_CALL;
        const response = await fetch(url);

        if (!response.ok) {
          const retryAfter = response.headers.get('retry-after');
          const retryMs = retryAfter ? Number(retryAfter) * 1000 : undefined;
          const error = new BinanceError(
            `Binance respondió ${response.status}: ${response.statusText}`,
            response.status,
            retryMs,
          );

          if (error.isRetryable() && attempt < maxRetries - 1) {
            const delay = retryMs ?? Math.min(1000 * Math.pow(2, attempt), 60_000);
            await sleep(delay);
            lastError = error;
            continue;
          }
          throw error;
        }

        const data: unknown = await response.json();

        if (!Array.isArray(data)) {
          throw new BinanceError('Respuesta inesperada de Binance: no es un array', 500);
        }

        return data.map((kline) => klineToBar(kline as unknown[]));
      } catch (error) {
        if (error instanceof BinanceError) {
          lastError = error;
          if (error.isRetryable() && attempt < maxRetries - 1) {
            const delay = error.retryAfterMs ?? Math.min(1000 * Math.pow(2, attempt), 60_000);
            await sleep(delay);
            continue;
          }
          throw error;
        }
        // Error de red (fetch falló).
        if (attempt < maxRetries - 1) {
          await sleep(Math.min(1000 * Math.pow(2, attempt), 30_000));
          lastError = new BinanceError(`Error de red: ${String(error)}`, 0);
          continue;
        }
        throw new BinanceError(`Error de red tras ${maxRetries} intentos: ${String(error)}`, 0);
      }
    }

    throw lastError ?? new BinanceError('Fallo desconocido', 500);
  }

  /** Espera si el peso consumido se acerca al límite por minuto. */
  private async waitForWeight(additionalWeight: number): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.weightWindowStart;

    // Reset de la ventana cada minuto.
    if (elapsed >= 60_000) {
      this.weightUsed = 0;
      this.weightWindowStart = now;
      return;
    }

    if (this.weightUsed + additionalWeight > RATE_LIMIT_WEIGHT_PER_MIN * 0.9) {
      // Esperar hasta que se resetee la ventana.
      const waitMs = 60_000 - elapsed + 100;
      await sleep(waitMs);
      this.weightUsed = 0;
      this.weightWindowStart = Date.now();
    }
  }
}
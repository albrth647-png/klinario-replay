/**
 * Fase 8.5 — Adaptador MT5.
 *
 * Conecta con un puente MT5 local (servidor Node.js) que expone el cliente
 * MT5 (WebSocket a broker) como REST. El puente corre en localhost:8080.
 *
 * Flujo:
 * 1. El usuario configura el puente (URL, login, password, servidor).
 * 2. Mt5DataSource verifica la conexión con el puente.
 * 3. fetchBars() pide velas al puente: GET /api/mt5/candles?symbol=X&interval=1m&limit=N
 * 4. searchInstruments() busca símbolos: GET /api/mt5/symbols?q=X
 */

import type { MarketDataSource, BarRequest, Bar, SourceCapabilities, LicenseInfo } from './types';
import type { InstrumentSpec } from '../instruments';
import { inferInstrument, normalizeSpec } from '../instruments';

export type Mt5BridgeConfig = {
  /** URL del puente MT5 local (ej. http://localhost:8080). */
  bridgeUrl: string;
  /** Login del broker MT5. */
  login: string;
  /** Contraseña del broker MT5. */
  password: string;
  /** Nombre del servidor MT5 (ej. Weltrade-Real). */
  server: string;
};

export const DEFAULT_BRIDGE_URL = 'http://localhost:8080';

/**
 * Mapa de símbolos del bróker a símbolos canónicos.
 *
 * Los brokers MT5 suelen añadir un sufijo al nombre del activo (`.a`, `.pro`,
 * `m`, `c`...) que no es parte del símbolo real. Lo quitamos para que la
 * ficha, la caché M1 y el gráfico usen un nombre estable.
 */
export function canonicalSymbol(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  // Sufijo tras un punto: EURUSD.a → EURUSD.
  const beforeDot = trimmed.split('.')[0] ?? trimmed;
  let s = beforeDot.trim();
  // Sufijo sin punto de una sola letra minúscula: EURUSDm → EURUSD.
  if (/^[A-Za-z]{6,}[a-z]$/.test(s)) {
    s = s.slice(0, -1);
  }
  return s.toUpperCase();
}

const CONFIG_KEY = 'klinario_mt5_config';

export class Mt5DataSource implements MarketDataSource {
  id = 'mt5' as const;
  label = 'MT5 (datos del propio broker)';

  private config: Mt5BridgeConfig | null = null;

  constructor(config?: Mt5BridgeConfig) {
    this.config = config ?? this.loadConfig();
  }

  /** Carga la configuración desde localStorage. */
  private loadConfig(): Mt5BridgeConfig | null {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as Mt5BridgeConfig;
    } catch {
      return null;
    }
  }

  /** Guarda la configuración en localStorage. */
  private saveConfig(): void {
    if (this.config) {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
    } else {
      localStorage.removeItem(CONFIG_KEY);
    }
  }

  /** Configura el puente MT5. */
  setConfig(config: Mt5BridgeConfig): void {
    this.config = config;
    this.saveConfig();
  }

  /** Limpia la configuración. */
  clearConfig(): void {
    this.config = null;
    this.saveConfig();
  }

  /** Devuelve true si hay configuración de puente. */
  isConfigured(): boolean {
    return this.config !== null;
  }

  /** Devuelve la configuración actual. */
  getConfig(): Mt5BridgeConfig | null {
    return this.config;
  }

  /** URL base del puente. */
  private get bridgeUrl(): string {
    return this.config?.bridgeUrl ?? DEFAULT_BRIDGE_URL;
  }

  /** Verifica si el puente está disponible. */
  async isBridgeAvailable(): Promise<boolean> {
    try {
      const res = await fetch(`${this.bridgeUrl}/api/mt5/status`, {
        signal: AbortSignal.timeout(3000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** Verifica si hay conexión activa al broker. */
  async isConnected(): Promise<boolean> {
    try {
      const res = await fetch(`${this.bridgeUrl}/api/mt5/status`);
      if (!res.ok) return false;
      const data = await res.json();
      return data.connected === true;
    } catch {
      return false;
    }
  }

  /** Conecta al broker MT5 a través del puente. */
  async connect(): Promise<{ ok: boolean; account?: any; error?: string }> {
    if (!this.config) {
      return { ok: false, error: 'No hay configuración. Configure el puente primero.' };
    }
    try {
      const res = await fetch(`${this.bridgeUrl}/api/mt5/connect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverName: this.config.server,
          login: this.config.login,
          password: this.config.password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || 'Error de conexión.' };
      }
      return { ok: true, account: data.account };
    } catch (e) {
      return { ok: false, error: `No se pudo conectar al puente: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  /** Desconecta del broker. */
  async disconnect(): Promise<void> {
    try {
      await fetch(`${this.bridgeUrl}/api/mt5/disconnect`, { method: 'POST' });
    } catch {
      // Ignorar errores de desconexión.
    }
  }

  /** Busca símbolos disponibles en el broker y los devuelve tal cual. */
  async searchSymbols(query: string): Promise<string[]> {
    try {
      const res = await fetch(`${this.bridgeUrl}/api/mt5/symbols?q=${encodeURIComponent(query)}`);
      if (!res.ok) return [];
      const data = await res.json();
      return data.symbols || [];
    } catch {
      return [];
    }
  }

  capabilities(): SourceCapabilities {
    return {
      timeframes: ['M1'],
      historyFrom: Date.UTC(2015, 0, 1),
      maxPerCall: 1000,
    };
  }

  license(): LicenseInfo {
    return {
      name: 'Datos del propio broker MT5',
      commercialUse: true,
      attribution: 'Fuente: broker MT5 del usuario',
      url: 'https://www.metatrader5.com',
    };
  }

  async searchInstruments(query: string): Promise<{ symbol: string; label: string }[]> {
    if (!this.config) {
      return [];
    }
    const symbols = await this.searchSymbols(query);
    return symbols.map((s) => {
      const canonical = canonicalSymbol(s);
      const label = canonical !== s.toUpperCase() ? `${s} → ${canonical} (MT5)` : `${s} (MT5)`;
      return { symbol: s, label };
    });
  }

  /**
   * Ficha del activo según el broker: tick (por las cifras del símbolo),
   * clase y moneda inferidas del nombre canónico. Si el puente ofrece los
   * decimales del símbolo, se usan para el `tickSize`.
   */
  async spec(symbol: string): Promise<InstrumentSpec> {
    const canonical = canonicalSymbol(symbol);
    const inferred = inferInstrument(canonical);
    let tickSize = inferred.tickSize;
    try {
      const res = await fetch(
        `${this.bridgeUrl}/api/mt5/spec?symbol=${encodeURIComponent(symbol)}`,
        { signal: AbortSignal.timeout(5000) },
      );
      if (res.ok) {
        const data = await res.json();
        if (typeof data.digits === 'number' && data.digits >= 0) {
          tickSize = Math.pow(10, -data.digits);
        }
      }
    } catch {
      // Sin puente o sin el símbolo: nos quedamos con la inferencia.
    }
    return normalizeSpec({ ...inferred, symbol: canonical, tickSize, updatedAt: Date.now() });
  }

  async fetchBars(request: BarRequest): Promise<Bar[]> {
    if (!this.config) {
      throw new Error('MT5 no configurado. Configure el puente MT5 primero.');
    }

    const { symbol, before, limit } = request;
    const fetchLimit = Math.min(limit, 1000);
    // Ventana hacia atrás: el puente solo devolvía "las últimas N", así que el
    // scroll pedía siempre el mismo tramo. Ahora viaja el rango explícito.
    const to = Math.max(0, before - 1);
    const from = to - fetchLimit * 60_000;

    try {
      const res = await fetch(
        `${this.bridgeUrl}/api/mt5/candles?symbol=${encodeURIComponent(symbol)}&interval=1m&limit=${fetchLimit}` +
          `&from=${from}&to=${to}`,
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Error del puente: ${res.status}`);
      }
      const data = await res.json();
      const candles = data.candles || [];

      // Filtrar: velas ANTERIORES a `before`, sin la vela en formación.
      const now = Date.now();
      const valid = candles.filter((c: any) => {
        const t = typeof c.time === 'number' ? c.time : Date.parse(c.time);
        return t < before && t < now;
      });

      return valid.map((c: any) => ({
        time: typeof c.time === 'number' ? c.time : Date.parse(c.time),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume || 0,
      }));
    } catch (e) {
      if (e instanceof Error && e.message.includes('fetch')) {
        throw new Error('No se pudo conectar al puente MT5. ¿Está corriendo en ' + this.bridgeUrl + '?');
      }
      throw e;
    }
  }
}
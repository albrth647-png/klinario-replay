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
import { secureStorage } from '../../platform';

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
const CLAVE_LOGIN = 'mt5:login';
const CLAVE_PASSWORD = 'mt5:password';

export class Mt5DataSource implements MarketDataSource {
  id = 'mt5' as const;
  label = 'MT5 (datos del propio broker)';

  private config: Omit<Mt5BridgeConfig, 'login' | 'password'> | null = null;
  private credenciales: { login: string; password: string } | null = null;
  private carga: Promise<void> | null = null;

  constructor(config?: Mt5BridgeConfig) {
    if (config) {
      // Config inyectada (tests): se adopta tal cual, sin persistir.
      this.config = { bridgeUrl: config.bridgeUrl, server: config.server };
      this.credenciales = { login: config.login, password: config.password };
      this.carga = Promise.resolve();
    } else {
      this.config = this.loadConfigPublica();
    }
  }

  /** Parte no sensible (bridgeUrl, server): síncrona, sigue en localStorage. */
  private loadConfigPublica(): Omit<Mt5BridgeConfig, 'login' | 'password'> | null {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (!raw) return null;
      const vieja = JSON.parse(raw) as Mt5BridgeConfig;
      return { bridgeUrl: vieja.bridgeUrl, server: vieja.server };
    } catch {
      return null;
    }
  }

  private guardarConfigPublica(): void {
    if (this.config) {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
    } else {
      localStorage.removeItem(CONFIG_KEY);
    }
  }

  /**
   * Hidrata login/password desde secureStorage (una vez, memoizado).
   * Si solo existe la config vieja de localStorage (con la clave en claro),
   * la migra a secureStorage y borra la vieja. S5-1.
   */
  private asegurarCredenciales(): Promise<void> {
    if (!this.carga) {
      this.carga = (async () => {
        try {
          const [login, password] = await Promise.all([
            secureStorage.leer(CLAVE_LOGIN),
            secureStorage.leer(CLAVE_PASSWORD),
          ]);
          if (login !== null || password !== null) {
            this.credenciales = { login: login ?? '', password: password ?? '' };
            return;
          }
          // Migración única desde la clave vieja en claro.
          const raw = localStorage.getItem(CONFIG_KEY);
          if (raw) {
            const vieja = JSON.parse(raw) as Mt5BridgeConfig;
            if (typeof vieja.login === 'string' && typeof vieja.password === 'string') {
              this.config = { bridgeUrl: vieja.bridgeUrl, server: vieja.server };
              this.credenciales = { login: vieja.login, password: vieja.password };
              await Promise.all([
                secureStorage.guardar(CLAVE_LOGIN, vieja.login),
                secureStorage.guardar(CLAVE_PASSWORD, vieja.password),
              ]);
              // S5-1: la clave vieja en claro desaparece; lo público ya vive
              // en memoria y se reescribe sin credenciales al próximo setConfig.
              localStorage.removeItem(CONFIG_KEY);
            }
          }
        } catch {
          /* sin secureStorage usable: queda sin credenciales */
        }
      })();
    }
    return this.carga;
  }

  /** Configura el puente MT5. Las credenciales van a secureStorage (S5-1). */
  async setConfig(config: Mt5BridgeConfig): Promise<void> {
    // S5-1: si la URL del puente cambia respecto a la guardada junto a las
    // credenciales, avisar una vez en consola — el siguiente connect enviará
    // la contraseña a ese host.
    if (this.config && this.config.bridgeUrl !== config.bridgeUrl) {
      console.warn(
        `[mt5] La URL del puente cambió (${this.config.bridgeUrl} → ${config.bridgeUrl}); las credenciales guardadas se enviarán al nuevo host al conectar.`,
      );
    }
    this.config = { bridgeUrl: config.bridgeUrl, server: config.server };
    this.credenciales = { login: config.login, password: config.password };
    this.carga = Promise.resolve();
    this.guardarConfigPublica();
    await Promise.all([
      secureStorage.guardar(CLAVE_LOGIN, config.login),
      secureStorage.guardar(CLAVE_PASSWORD, config.password),
    ]);
  }

  /** Limpia la configuración, incluidas las credenciales seguras. */
  async clearConfig(): Promise<void> {
    this.config = null;
    this.credenciales = null;
    this.carga = Promise.resolve();
    this.guardarConfigPublica();
    await Promise.all([
      secureStorage.borrar(CLAVE_LOGIN),
      secureStorage.borrar(CLAVE_PASSWORD),
    ]);
  }

  /** Devuelve true si hay configuración de puente. */
  isConfigured(): boolean {
    return this.config !== null;
  }

  /**
   * Configuración pública SIN credenciales: bridgeUrl/server para rellenar
   * el formulario. El password guardado ya no se vuelca al DOM (S5-1).
   */
  getConfig(): Omit<Mt5BridgeConfig, 'login' | 'password'> | null {
    return this.config;
  }

  /** Configuración completa tras hidratar credenciales (uso interno/tests). */
  async configCompleta(): Promise<Mt5BridgeConfig | null> {
    await this.asegurarCredenciales();
    if (!this.config) return null;
    return {
      bridgeUrl: this.config.bridgeUrl,
      server: this.config.server,
      login: this.credenciales?.login ?? '',
      password: this.credenciales?.password ?? '',
    };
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
    await this.asegurarCredenciales();
    if (!this.config) {
      return { ok: false, error: 'No hay configuración. Configure el puente primero.' };
    }
    try {
      const res = await fetch(`${this.bridgeUrl}/api/mt5/connect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverName: this.config.server,
          login: this.credenciales?.login ?? '',
          password: this.credenciales?.password ?? '',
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
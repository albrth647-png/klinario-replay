/**
 * Ficha de instrumento: lo que hace que el mismo stop-loss signifique lo mismo en
 * forex, índices, cripto o sintéticos.
 *
 * Fase 1 solo describe el activo; todavía no aplica costes ni cambia el calendario.
 * Todos los valores nacen neutros (`multiplier: 1`, `spread: 0`, `session: '24x7'`)
 * para que los backtests actuales den exactamente los mismos números.
 */

export type AssetClass =
  | 'synthetic'
  | 'forex'
  | 'index'
  | 'crypto'
  | 'stock'
  | 'future'
  | 'commodity'
  | 'generic';

/** Ventana regular de negociación, horas locales de la zona del activo. */
export type InstrumentSession = {
  /** Apertura, `'09:30'`. */
  start: string;
  /** Cierre, `'16:00'`; si es menor que `start` cruza medianoche. */
  end: string;
  /** Días de la semana en que abre, 0 domingo … 6 sábado. Ausente = todos. */
  days?: number[];
};

/** Sesión de negociación. El motor la usará en la fase 4. */
export type SessionKind = '24x7' | 'forex' | 'equity' | 'custom';

export type InstrumentSpec = {
  symbol: string;
  assetClass: AssetClass;
  /** Incremento mínimo de precio del activo. */
  tickSize: number;
  /** Dinero por unidad de precio y unidad de cantidad. 1 = P&L directa. */
  multiplier: number;
  /** Cantidad mínima operable. */
  minQuantity: number;
  /** Spread total compra/venta en precio. Se reparte mitad en la entrada y mitad en la salida. */
  spread: number;
  /** Comisión fija por lado, en divisa de la cuenta. */
  commission: number;
  /** Comisión por unidad de cantidad y lado. */
  commissionPerUnit: number;
  /** Deslizamiento adverso por lado, en ticks. */
  slippageTicks: number;
  currency: string;
  session: SessionKind;
  /** Zona IANA del activo. UTC mientras no haya calendario (fase 4). */
  timezone: string;
  /** Ventanas regulares de negociación en `timezone`. Ausente = 24/7. */
  sessions?: InstrumentSession[];
  /** Cuándo se guardó la ficha; ausente = recién inferida. */
  updatedAt?: number;
};

const DEFAULTS = {
  multiplier: 1,
  minQuantity: 0.01,
  spread: 0,
  commission: 0,
  commissionPerUnit: 0,
  slippageTicks: 0,
  currency: 'USD',
  session: '24x7',
  timezone: 'UTC',
} satisfies Omit<InstrumentSpec, 'symbol' | 'assetClass' | 'tickSize'>;

const CURRENCIES = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'NZD', 'CAD', 'CNH', 'MXN', 'ZAR', 'TRY', 'SEK', 'NOK', 'PLN', 'HKD', 'SGD',
]);

const INDICES = /^(US30|US500|US2000|NAS100|SPX500|GER40|DE40|UK100|JP225|HK50|AUS200|FRA40|EU50|ESP35|SWI20|IT40|NED25)$/;
const CRYPTO = /^(BTC|ETH|SOL|XRP|DOGE|ADA|LTC|BNB|AVAX|DOT|LINK|MATIC|TRX|TON)(USD|USDT|EUR|USDC)$/;
const SYNTHETIC = /(BOOM|CRASH|STEP|JUMP|VOLATILITY|RANGEBREAK|DRIFT|SYNTH|VOL)/;
const FUTURES = /^\/?[A-Z]{1,4}[FGHJKMNQUVXZ]\d{1,2}$/;
const COMMODITIES: Record<string, { tickSize: number; currency: string }> = {
  XAUUSD: { tickSize: 0.01, currency: 'USD' },
  XAGUSD: { tickSize: 0.001, currency: 'USD' },
  XPTUSD: { tickSize: 0.01, currency: 'USD' },
  USOIL: { tickSize: 0.01, currency: 'USD' },
  UKOIL: { tickSize: 0.01, currency: 'USD' },
  WTIUSD: { tickSize: 0.01, currency: 'USD' },
  BRENTUSD: { tickSize: 0.01, currency: 'USD' },
  NGAS: { tickSize: 0.001, currency: 'USD' },
};

function normalize(symbol: string): string {
  return symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function forexTick(pair: string): { tickSize: number; currency: string } {
  const quote = pair.slice(3);
  if (quote === 'JPY') return { tickSize: 0.01, currency: 'JPY' };
  if (quote === 'XAU' || quote === 'XAG') return { tickSize: 0.01, currency: quote };
  return { tickSize: 0.0001, currency: quote };
}

/**
 * Deduce la ficha a partir del nombre del activo. Ante la duda devuelve `generic`
 * con valores neutros: es preferible una ficha incompleta a una P&L inventada.
 */
export function inferInstrument(rawSymbol: string): InstrumentSpec {
  const symbol = rawSymbol.trim();
  const key = normalize(symbol);
  const base: InstrumentSpec = { symbol, assetClass: 'generic', tickSize: 0.01, ...DEFAULTS };

  if (!key) return base;

  if (SYNTHETIC.test(key) || /^V\d{2,3}$/.test(key)) {
    return { ...base, assetClass: 'synthetic', tickSize: 0.01 };
  }

  if (INDICES.test(key)) {
    const us = /^(US30|US500|US2000|NAS100|SPX500)$/.test(key);
    return {
      ...base,
      assetClass: 'index',
      tickSize: key === 'US30' ? 0.1 : 0.01,
      session: 'custom',
      timezone: us ? 'America/New_York' : 'Europe/Berlin',
      currency: 'USD',
    };
  }

  if (CRYPTO.test(key)) {
    const match = key.match(CRYPTO);
    return { ...base, assetClass: 'crypto', tickSize: 0.01, currency: match?.[2] === 'EUR' ? 'EUR' : 'USD' };
  }

  const commodity = COMMODITIES[key];
  if (commodity) {
    return { ...base, assetClass: 'commodity', tickSize: commodity.tickSize, currency: commodity.currency, session: 'custom', timezone: 'America/New_York' };
  }

  if (FUTURES.test(key)) {
    return { ...base, assetClass: 'future', tickSize: 0.25, session: 'custom', timezone: 'America/New_York' };
  }

  const pair = key.match(/^([A-Z]{3})([A-Z]{3})$/);
  if (pair && CURRENCIES.has(pair[1]) && CURRENCIES.has(pair[2])) {
    const tick = forexTick(key);
    return { ...base, assetClass: 'forex', tickSize: tick.tickSize, currency: tick.currency, session: 'forex' };
  }

  return base;
}

function numberOr(value: unknown, fallback: number, min: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min ? value : fallback;
}

/** Rellena los campos que no existían en fichas guardadas por versiones anteriores. */
export function normalizeSpec(raw: InstrumentSpec): InstrumentSpec {
  return {
    ...raw,
    tickSize: numberOr(raw.tickSize, 0.01, Number.MIN_VALUE),
    multiplier: numberOr(raw.multiplier, 1, Number.MIN_VALUE),
    minQuantity: numberOr(raw.minQuantity, 0.01, 0),
    spread: numberOr(raw.spread, 0, 0),
    commission: numberOr(raw.commission, 0, 0),
    commissionPerUnit: numberOr(raw.commissionPerUnit, 0, 0),
    slippageTicks: numberOr(raw.slippageTicks, 0, 0),
    currency: typeof raw.currency === 'string' && raw.currency ? raw.currency : 'USD',
    session: (typeof raw.session === 'string' && raw.session ? raw.session : '24x7') as SessionKind,
    timezone: typeof raw.timezone === 'string' && raw.timezone ? raw.timezone : 'UTC',
    sessions: Array.isArray(raw.sessions) ? (raw.sessions as InstrumentSession[]) : undefined,
  };
}

/** Valida una ficha leída de IndexedDB antes de confiar en ella. */
export function isInstrumentSpec(value: unknown): value is InstrumentSpec {
  if (typeof value !== 'object' || value === null) return false;
  const spec = value as Record<string, unknown>;
  return (
    typeof spec['symbol'] === 'string' &&
    typeof spec['assetClass'] === 'string' &&
    typeof spec['tickSize'] === 'number' && spec['tickSize'] > 0 &&
    typeof spec['multiplier'] === 'number' && spec['multiplier'] > 0 &&
    typeof spec['currency'] === 'string' &&
    typeof spec['session'] === 'string' &&
    typeof spec['timezone'] === 'string' &&
    (spec['sessions'] === undefined || Array.isArray(spec['sessions']))
  );
}

/** Coste de una operación ya cerrada, separado por concepto. */
export type ExecutionCosts = {
  entry: number;
  exit: number;
  gross: number;
  spreadCost: number;
  commissionCost: number;
  fees: number;
  pnl: number;
};

/** ¿La ficha tiene algún coste configurado? A coste cero el resultado no debe cambiar. */
export function hasCosts(spec: InstrumentSpec): boolean {
  return spec.spread > 0 || spec.commission > 0 || spec.commissionPerUnit > 0 || spec.slippageTicks > 0;
}

/** Coste de un lado (medio spread + un deslizamiento), en unidades de precio. */
function costePorLado(spec: InstrumentSpec): number {
  return spec.spread / 2 + spec.slippageTicks * spec.tickSize;
}

/** Comisión de los dos lados, en divisa de la cuenta. */
function comisionTotal(spec: InstrumentSpec, quantity: number): number {
  return (spec.commission + spec.commissionPerUnit * quantity) * 2;
}

/**
 * Aplica spread, deslizamiento y comisiones a una operación cerrada.
 * El spread se reparte entre los dos lados y siempre va en contra del trader;
 * la comisión se cobra por lado (entrada y salida).
 *
 * Unidades: el resultado (`pnl`, `gross`, `fees`) sale en la **divisa del
 * activo**, que es la de `entry`/`exit`. La comisión de la ficha está en la
 * divisa de la **cuenta**, así que se convierte con `fxRate` (unidades de
 * cuenta por unidad del activo) antes de restarla. Sin `fxRate` se asume 1.
 */
export function applyCosts(input: {
  side: 'buy' | 'sell';
  entry: number;
  exit: number;
  quantity: number;
  spec: InstrumentSpec;
  /** Tipo de cambio a la divisa de la cuenta al cerrar. */
  fxRate?: number;
}): ExecutionCosts {
  const { side, entry, exit, quantity, spec } = input;
  const tipoCambio = typeof input.fxRate === 'number' && Number.isFinite(input.fxRate) && input.fxRate > 0 ? input.fxRate : 1;
  const perSide = costePorLado(spec);
  const direction = side === 'buy' ? 1 : -1;
  const entryNet = entry + perSide * direction;
  const exitNet = exit - perSide * direction;
  // El signo lo fija el lado: en una venta se gana cuando la salida queda por
  // debajo de la entrada, así que (salida − entrada) a secas daría el resultado
  // invertido en todas las ventas.
  const gross = (exitNet - entryNet) * quantity * spec.multiplier * direction;
  const spreadCost = (Math.abs(entryNet - entry) + Math.abs(exitNet - exit)) * quantity * spec.multiplier;
  const commissionCost = comisionTotal(spec, quantity) / tipoCambio;

  return {
    entry: entryNet,
    exit: exitNet,
    gross,
    spreadCost,
    commissionCost,
    fees: spreadCost + commissionCost,
    pnl: gross - commissionCost,
  };
}

/**
 * Coste de ida y vuelta en unidades de precio, para la simulación del coach.
 *
 * Es la misma convención de `applyCosts` expresada como un único coste por
 * operación: el spread completo, dos deslizamientos y la comisión de los dos
 * lados convertida a precio con la cantidad de referencia. Así la validación
 * puede restarlo del recorrido sin modelar una cuenta.
 */
export function costeDeOperacion(
  spec: InstrumentSpec,
  opciones: { cantidad?: number; fxRate?: number } = {},
): number {
  const cantidad =
    typeof opciones.cantidad === 'number' && Number.isFinite(opciones.cantidad) && opciones.cantidad > 0
      ? opciones.cantidad
      : 1;
  const fxRate =
    typeof opciones.fxRate === 'number' && Number.isFinite(opciones.fxRate) && opciones.fxRate > 0
      ? opciones.fxRate
      : 1;

  const tickSize = Number.isFinite(spec.tickSize) && spec.tickSize > 0 ? spec.tickSize : 0;
  const multiplier =
    Number.isFinite(spec.multiplier) && spec.multiplier > 0 ? spec.multiplier : 1;
  const saneada: InstrumentSpec = {
    ...spec,
    tickSize,
    multiplier,
    spread: Number.isFinite(spec.spread) ? Math.max(0, spec.spread) : 0,
    slippageTicks: Number.isFinite(spec.slippageTicks)
      ? Math.max(0, spec.slippageTicks)
      : 0,
    commission: Number.isFinite(spec.commission) ? Math.max(0, spec.commission) : 0,
    commissionPerUnit: Number.isFinite(spec.commissionPerUnit)
      ? Math.max(0, spec.commissionPerUnit)
      : 0,
  };

  const deslizamiento = 2 * costePorLado(saneada);
  const comision = comisionTotal(saneada, cantidad) / (cantidad * multiplier * fxRate);
  return deslizamiento + comision;
}

const CLASS_LABELS: Record<AssetClass, string> = {
  synthetic: 'Sintético',
  forex: 'Forex',
  index: 'Índice',
  crypto: 'Cripto',
  stock: 'Acción',
  future: 'Futuro',
  commodity: 'Materia prima',
  generic: 'Genérico',
};

const SESSION_LABELS: Record<SessionKind, string> = {
  '24x7': '24/7',
  forex: '24/5',
  equity: 'RTH',
  custom: 'Personalizada',
};

export function assetClassLabel(value: AssetClass): string {
  return CLASS_LABELS[value];
}

export function sessionLabel(spec: InstrumentSpec): string {
  return `${SESSION_LABELS[spec.session]} · ${spec.timezone}`;
}

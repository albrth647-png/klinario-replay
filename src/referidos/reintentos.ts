/**
 * Reintentos para operaciones locales que pueden fallar de forma transitoria.
 *
 * Sigue el patrón Retry: solo se reintenta lo que puede mejorar, con backoff
 * exponencial, jitter completo y un límite de intentos. La operación debe ser
 * idempotente; en la atribución lo es porque cada intento relee el estado antes
 * de escribir.
 */

export type OpcionesReintento = {
  /** Intentos totales, incluido el primero. */
  intentos?: number;
  /** Base del backoff exponencial, en ms. */
  baseMs?: number;
  /** Tope del backoff, en ms. */
  maxMs?: number;
  /** Inyectable en tests. */
  dormir?: (ms: number) => Promise<void>;
  /** Inyectable en tests; debe devolver un número en [0, 1). */
  aleatorio?: () => number;
  /** Permite no reintentar errores permanentes. */
  esReintentable?: (error: unknown) => boolean;
};

const dormirPorDefecto = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Errores de IndexedDB que no mejoran repitiendo la misma operación. */
const PERMANENTES = new Set([
  'DataCloneError',
  'DataError',
  'ConstraintError',
  'VersionError',
  'NotAllowedError',
  'SecurityError',
  'QuotaExceededError',
]);

export function esErrorTransitorio(error: unknown): boolean {
  const nombre = (error as { name?: unknown } | null)?.name;
  return typeof nombre !== 'string' || !PERMANENTES.has(nombre);
}

export async function conReintentos<T>(
  operacion: () => Promise<T>,
  opciones: OpcionesReintento = {},
): Promise<T> {
  const intentos = Math.max(1, Math.floor(opciones.intentos ?? 4));
  const baseMs = Math.max(0, opciones.baseMs ?? 100);
  const maxMs = Math.max(baseMs, opciones.maxMs ?? 2000);
  const dormir = opciones.dormir ?? dormirPorDefecto;
  const aleatorio = opciones.aleatorio ?? Math.random;
  const esReintentable = opciones.esReintentable ?? esErrorTransitorio;

  let ultimo: unknown;
  for (let intento = 0; intento < intentos; intento += 1) {
    try {
      return await operacion();
    } catch (error) {
      ultimo = error;
      const quedan = intento + 1 < intentos;
      if (!quedan || !esReintentable(error)) throw error;

      // Full jitter: reparte los reintentos para no formar una tormenta.
      const tope = Math.min(maxMs, baseMs * 2 ** intento);
      const espera = Math.floor(aleatorio() * tope);
      if (espera > 0) await dormir(espera);
    }
  }

  throw ultimo;
}

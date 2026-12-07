// src/platform/retry.ts
// Patrón de reintentos con backoff exponencial y jitter.
// Para operaciones de almacenamiento que pueden fallar transientemente
// (IndexedDB bloqueado, cuota excedida, etc.).

export interface RetryOptions {
  maxIntentos?: number;
  delayBaseMs?: number;
  delayMaxMs?: number;
  reintentarSi?: (error: unknown) => boolean;
  onReintento?: (intento: number, error: unknown) => void;
}

/**
 * Ejecuta una función con reintentos automáticos.
 * Usa backoff exponencial con jitter para evitar thundering herd.
 */
export async function conReintento<T>(
  fn: () => Promise<T>,
  opciones: RetryOptions = {}
): Promise<T> {
  const {
    maxIntentos = 3,
    delayBaseMs = 200,
    delayMaxMs = 5000,
    reintentarSi = () => true,
    onReintento,
  } = opciones;

  let ultimoError: unknown;

  for (let intento = 1; intento <= maxIntentos; intento++) {
    try {
      return await fn();
    } catch (error) {
      ultimoError = error;

      if (intento === maxIntentos || !reintentarSi(error)) {
        throw error;
      }

      // Backoff exponencial con jitter
      const jitter = Math.random() * delayBaseMs;
      const delay = Math.min(delayBaseMs * 2 ** (intento - 1) + jitter, delayMaxMs);

      onReintento?.(intento, error);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw ultimoError;
}

/**
 * Determina si un error es reintentable (transiente).
 * No reintentar errores de validación o permisos.
 */
export function esErrorTransiente(error: unknown): boolean {
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    // Errores transientes comunes
    if (msg.includes('quota') || msg.includes('locked') || msg.includes('busy')) {
      return true;
    }
    if (msg.includes('network') || msg.includes('timeout')) {
      return true;
    }
    // No reintentar errores de validación o permisos
    if (msg.includes('permission') || msg.includes('invalid') || msg.includes('not found')) {
      return false;
    }
  }
  return true; // Por defecto, reintentar
}

/**
 * Wrapper para operaciones de almacenamiento con reintentos.
 */
export async function almacenarConReintento<T>(
  fn: () => Promise<T>,
  opciones?: RetryOptions
): Promise<T> {
  return conReintento(fn, {
    maxIntentos: 3,
    delayBaseMs: 100,
    delayMaxMs: 2000,
    reintentarSi: esErrorTransiente,
    ...opciones,
  });
}

/**
 * Temporalidades de la app: minutos por vela y etiqueta legible.
 *
 * Puro y compartido por el gráfico (qué escalas ofrecer), el diario y la
 * biblioteca (cómo se muestra la escala base).
 */

export const TF_MINUTES: Record<string, number> = {
  '1m': 1,
  '3m': 3,
  '5m': 5,
  '10m': 10,
  '15m': 15,
  '30m': 30,
  '45m': 45,
  '1h': 60,
  '2h': 120,
  '3h': 180,
  '4h': 240,
  '6h': 360,
  '8h': 480,
  '12h': 720,
  '1d': 1440,
  '1w': 10_080,
  '1M': 43_200,
};

/**
 * Apalancamiento de la cuenta simulada (Paso 3), compartido: el papel lo
 * usa al nacer y el ticket del dock lo usa para calcular el margen que
 * necesita una orden. Un solo «100» para toda la app.
 */
export const LEVERAGE_PAPEL = 100;

/** De la más fina a la más gruesa; se recortan las que quedan por debajo de la base. */
export const ALL_TIMEFRAMES = [
  '1m',
  '3m',
  '5m',
  '10m',
  '15m',
  '30m',
  '45m',
  '1h',
  '2h',
  '3h',
  '4h',
  '6h',
  '8h',
  '12h',
  '1d',
  '1w',
  '1M',
] as const;

const TF_UNITS: Record<string, string> = { m: 'M', h: 'H', d: 'D', w: 'W', M: 'MO' };

/** `1m` → `M1`, `1h` → `H1`, `1M` → `MO1` (para que no se confunda con «1 millón»). */
export function tfLabel(tf: string): string {
  const match = tf.match(/^(\d+)([mhdwM])$/);
  if (!match) return tf.toUpperCase();
  return `${TF_UNITS[match[2]] ?? match[2].toUpperCase()}${match[1]}`;
}

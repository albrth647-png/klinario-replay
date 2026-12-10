/**
 * Agregación de velas a temporalidades superiores.
 *
 * La app guarda e importa M1 y el gráfico remuestrea por su cuenta, pero el
 * cargador de historial tiene que devolver velas **en la temporalidad que el
 * gráfico está mostrando**: si devuelve M1, el gráfico las trata como si fueran
 * de 45 minutos o de un día y la serie queda corrupta.
 *
 * Todo aquí es puro y determinista: sin DOM, sin red, sin estado.
 */

import type { Bar } from './sources/types';

const MIN = 60_000;

type Partes = { n: number; unidad: 'm' | 'h' | 'd' | 'w' | 'M' };

const FACTOR: Record<'m' | 'h' | 'd' | 'w', number> = {
  m: 1,
  h: 60,
  d: 1440,
  w: 10080,
};

/** Descompone `45m`, `4h`, `1d`, `1w` o `1M`; null si no es una temporalidad conocida. */
function partes(tf: string): Partes | null {
  const m = /^(\d+)([mhdwM])$/.exec(tf.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isInteger(n) || n <= 0) return null;
  return { n, unidad: m[2] as Partes['unidad'] };
}

/**
 * Minutos de una temporalidad. El mes devuelve null: no tiene una duración fija,
 * así que se alinea por calendario y no por minutos.
 */
export function minutosDe(tf: string): number | null {
  const p = partes(tf);
  if (!p || p.unidad === 'M') return null;
  return p.n * FACTOR[p.unidad];
}

/** Instante en el que empieza el bloque que contiene `time`, en la temporalidad `tf`. */
export function inicioDeBucket(time: number, tf: string): number {
  const p = partes(tf);
  if (!p) return time;

  if (p.unidad === 'M') {
    const d = new Date(time);
    // D6-1: el multiplicador sí cuenta — 3M agrupa ene-mar, abr-jun…
    const mes = Math.floor(d.getUTCMonth() / p.n) * p.n;
    return Date.UTC(d.getUTCFullYear(), mes, 1);
  }

  if (p.unidad === 'w') {
    // Semanas que empiezan en lunes. El 1/1/1970 fue jueves: (días + 4) % 7 da
    // el día de la semana con 0 = domingo.
    const dia = Math.floor(time / 86_400_000);
    const diaSemana = (((dia + 4) % 7) + 7) % 7;
    const lunes = dia - ((diaSemana + 6) % 7);
    if (p.n === 1) return lunes * 86_400_000;
    // D6-1: para n>1 el bloque se ancla en un lunes, no en el origen del día
    // (el origen 1970-01-01 fue jueves y 2w caía en jueves). Índice de
    // semanas desde el lunes 1969-12-29 (día -3): múltiplo de n ⇒ lunes.
    const indice = Math.floor((lunes + 3) / 7);
    const inicio = Math.floor(indice / p.n) * p.n * 7 - 3;
    return inicio * 86_400_000;
  }

  const paso = p.n * FACTOR[p.unidad] * MIN;
  return Math.floor(time / paso) * paso;
}

/**
 * Agrupa velas en la temporalidad `tf`.
 *
 * Apertura = la de la primera vela del bloque; cierre = la de la última;
 * máximo y mínimo = los del bloque; volumen = la suma. Las velas vacías no
 * existen: si no hay datos en un bloque, no se genera una vela.
 */
export function agregar(bars: Bar[], tf: string): Bar[] {
  if (bars.length === 0) return [];

  const ordenadas = [...bars].sort((a, b) => a.time - b.time);
  const salida: Bar[] = [];
  let actual: Bar | null = null;
  let bucket = Number.NaN;

  for (const bar of ordenadas) {
    const clave = inicioDeBucket(bar.time, tf);
    if (clave !== bucket || !actual) {
      if (actual) salida.push(actual);
      bucket = clave;
      actual = { time: clave, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume };
      continue;
    }
    actual.high = Math.max(actual.high, bar.high);
    actual.low = Math.min(actual.low, bar.low);
    actual.close = bar.close;
    actual.volume += bar.volume;
  }

  if (actual) salida.push(actual);
  return salida;
}

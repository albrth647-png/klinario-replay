/**
 * Azar reproducible del coach (§10).
 *
 * Todo el azar sale de aquí: PRNG con semilla, hash canónico y bootstrap.
 * `Math.random` está prohibido en `src/coach`: lo comprueba un test.
 */

import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

/** PRNG de 32 bits (mulberry32). Misma semilla, misma secuencia, sin estado global. */
export function mulberry32(seed: number): () => number {
  let estado = seed >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** SHA-256 en hexadecimal de un texto. */
export function hashTexto(texto: string): string {
  return bytesToHex(sha256(utf8ToBytes(texto)));
}

/** Primeros 32 bits de SHA-256, como semilla entera del PRNG. */
export function semilla(texto: string): number {
  return Number.parseInt(hashTexto(texto).slice(0, 8), 16) >>> 0;
}

function ordenar(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(ordenar);
  if (valor && typeof valor === 'object') {
    const salida: Record<string, unknown> = {};
    for (const clave of Object.keys(valor as Record<string, unknown>).sort()) {
      salida[clave] = ordenar((valor as Record<string, unknown>)[clave]);
    }
    return salida;
  }
  return valor;
}

/** JSON con las claves ordenadas: la misma estructura da el mismo texto siempre. */
export function canonico(valor: unknown): string {
  return JSON.stringify(ordenar(valor)) ?? 'null';
}

export function hashCanonico(valor: unknown): string {
  return hashTexto(canonico(valor));
}

/**
 * Confianza medida, no declarada (§10.1): fracción de remuestreos con
 * reemplazo cuya media es positiva. Se remuestrean las operaciones.
 */
export function bootstrapConfianza(
  valores: readonly number[],
  veces: number,
  rng: () => number,
): number {
  if (!valores.length || veces <= 0) return 0;
  let positivos = 0;
  for (let r = 0; r < veces; r++) {
    let suma = 0;
    for (let k = 0; k < valores.length; k++) {
      suma += valores[Math.floor(rng() * valores.length)] ?? 0;
    }
    if (suma > 0) positivos += 1;
  }
  return positivos / veces;
}

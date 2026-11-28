/**
 * Atribución local del código de referido.
 *
 * Guarda **el primero que llegó** y lo mantiene 90 días. No otorga nada: solo
 * recuerda un código para precargar el campo de compra. El segundo enlace que
 * llegue no pisa al primero, porque si no, el último que manda el enlace se
 * lleva una venta que empezó otro.
 */

import { getMeta, setMeta } from '../data/db';
import { validar } from './codigo.ts';
import { leerEnlace } from './enlace.ts';

export const CLAVE_ATRIBUCION = 'referidoAtribuido';
export const TTL_DIAS = 90;
const TTL = TTL_DIAS * 86_400;

export type Atribucion = {
  codigo: string;
  /** Segundos Unix del primer contacto. */
  ts: number;
  via: 'enlace' | 'manual';
};

/** La atribución vigente, o `null` si no hay o ya caducó. */
export async function leerAtribucion(ahora: number): Promise<Atribucion | null> {
  const guardada = await getMeta<Atribucion>(CLAVE_ATRIBUCION);
  if (!guardada || typeof guardada.codigo !== 'string' || typeof guardada.ts !== 'number') return null;
  if (!Number.isFinite(guardada.ts) || ahora - guardada.ts > TTL) return null;

  const revision = validar(guardada.codigo);
  if (!revision.ok) return null;

  return {
    codigo: revision.codigo,
    ts: guardada.ts,
    via: guardada.via === 'manual' ? 'manual' : 'enlace',
  };
}

async function guardarSiNoHay(codigo: string, ahora: number, via: Atribucion['via']): Promise<Atribucion> {
  const existente = await leerAtribucion(ahora);
  if (existente !== null) return existente;

  const nueva: Atribucion = { codigo, ts: ahora, via };
  await setMeta(CLAVE_ATRIBUCION, nueva);
  return nueva;
}

/**
 * Lee `?ref=` de la URL de arranque. Un código con el checksum roto se ignora
 * sin ruido: quien abrió el enlace no tiene por qué ver un error.
 */
export async function atribuirDesdeEnlace(url: string, ahora: number): Promise<Atribucion | null> {
  const enlace = leerEnlace(url);
  if (enlace.codigo === undefined) return null;
  return guardarSiNoHay(enlace.codigo, ahora, 'enlace');
}

/** Alta manual: el comprador escribe el código que le dieron. */
export async function atribuirManual(codigo: string, ahora: number): Promise<Atribucion | null> {
  const revision = validar(codigo);
  if (!revision.ok) return null;
  return guardarSiNoHay(revision.codigo, ahora, 'manual');
}

export async function olvidarAtribucion(): Promise<void> {
  await setMeta(CLAVE_ATRIBUCION, null);
}

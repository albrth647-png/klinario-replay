/**
 * Perfil mínimo de referidos en el cliente.
 *
 * El código propio ya no vive en el registro de licencias: se guarda en `meta`
 * y, si no existe, se genera la primera vez. La atribución de una compra ya no
 * es un first-touch local: el `?ref=` se guarda para adjuntarlo al checkout.
 */

import { getMeta, setMeta } from '../../data/db';
import { generar, validar } from '../../referidos/codigo';
import { leerEnlace } from '../../referidos/enlace';

export const CLAVE_CODIGO_PROPIO = 'codigoPropio';
export const CLAVE_REF_PENDIENTE = 'refPendiente';
export const TTL_REF_DIAS = 90;

export type RefPendiente = {
  codigo: string;
  /** Segundos Unix del primer contacto. */
  ts: number;
};

/** Devuelve el código propio, generándolo la primera vez. */
export async function obtenerCodigoPropio(): Promise<string> {
  const guardado = await getMeta<string>(CLAVE_CODIGO_PROPIO);
  if (typeof guardado === 'string') {
    const revision = validar(guardado);
    if (revision.ok) return revision.codigo;
  }

  const codigo = generar();
  await setMeta(CLAVE_CODIGO_PROPIO, codigo);
  return codigo;
}

/** Lee un `?ref=` válido de la URL y lo guarda 90 días si no había uno. */
export async function capturarRefDesdeUrl(url: string, ahora: number): Promise<RefPendiente | null> {
  const enlace = leerEnlace(url);
  if (enlace.codigo === undefined) return leerRefPendiente(ahora);

  const pendiente = await leerRefPendiente(ahora);
  if (pendiente !== null) return pendiente;

  const nuevo: RefPendiente = { codigo: enlace.codigo, ts: ahora };
  try {
    await setMeta(CLAVE_REF_PENDIENTE, nuevo);
  } catch {
    // Sin IndexedDB la atribución se pierde; el checkout puede pedir el código.
  }
  return nuevo;
}

/** Atribución vigente, o `null` si no existe o caducó. */
export async function leerRefPendiente(ahora: number): Promise<RefPendiente | null> {
  const guardado = await getMeta<RefPendiente>(CLAVE_REF_PENDIENTE);
  if (!guardado || typeof guardado.codigo !== 'string' || typeof guardado.ts !== 'number') {
    return null;
  }
  if (ahora - guardado.ts > TTL_REF_DIAS * 86_400) return null;

  const revision = validar(guardado.codigo);
  if (!revision.ok) return null;
  return { codigo: revision.codigo, ts: guardado.ts };
}

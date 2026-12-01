/**
 * Atribución local del código de referido.
 *
 * Guarda **el primero que llegó** y lo mantiene 90 días. No otorga nada: solo
 * recuerda un código para precargar el campo de compra. El segundo enlace que
 * llegue no pisa al primero, porque si no, el último que manda el enlace se
 * lleva una venta que empezó otro.
 *
 * La escritura es idempotente y reintenta fallos transitorios. Antes de tocar
 * IndexedDB deja una intención en `localStorage`; si el almacén falla, esa
 * intención se recupera al abrir la licencia o en el siguiente arranque. El
 * comprobante del pago sigue siendo el respaldo final: aunque la atribución
 * local se pierda, el comprador puede escribir el código a mano.
 */

import { actualizarMeta, getMeta, setMeta } from '../data/db';
import { validar } from './codigo.ts';
import { leerEnlace } from './enlace.ts';
import { conReintentos, type OpcionesReintento } from './reintentos.ts';

export const CLAVE_ATRIBUCION = 'referidoAtribuido';
/** Intención pendiente: sobrevive si IndexedDB falla antes de confirmar. */
export const CLAVE_PENDIENTE = 'klinario.referidoPendiente';
export const TTL_DIAS = 90;
const TTL = TTL_DIAS * 86_400;

export type Atribucion = {
  codigo: string;
  /** Segundos Unix del primer contacto. */
  ts: number;
  via: 'enlace' | 'manual';
};

export type OpcionesAtribucion = OpcionesReintento;

function almacen(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function guardarIntencion(atribucion: Atribucion): void {
  try {
    almacen()?.setItem(CLAVE_PENDIENTE, JSON.stringify(atribucion));
  } catch {
    // Sin localStorage seguimos con IndexedDB; el comprobante es el respaldo final.
  }
}

function borrarIntencion(): void {
  try {
    almacen()?.removeItem(CLAVE_PENDIENTE);
  } catch {
    // Sin almacén no hay nada que borrar.
  }
}

/** Normaliza lo guardado; descarta basura, códigos rotos y atribuciones caducadas. */
function normalizar(guardada: Atribucion | undefined, ahora: number): Atribucion | null {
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

function leerIntencion(ahora: number): Atribucion | null {
  try {
    const texto = almacen()?.getItem(CLAVE_PENDIENTE);
    if (!texto) return null;
    const normalizada = normalizar(JSON.parse(texto) as Atribucion, ahora);
    if (normalizada === null) borrarIntencion();
    return normalizada;
  } catch {
    borrarIntencion();
    return null;
  }
}

/**
 * Guarda el first-touch si no hay uno válido. Es idempotente: cada intento
 * relee el estado dentro de la transacción, así que un reintento no duplica ni
 * pisa una atribución ya confirmada. Si hay una intención anterior, esa gana:
 * representa al primero que llegó aunque su escritura haya fallado.
 */
async function guardarSiNoHay(
  codigo: string,
  ahora: number,
  via: Atribucion['via'],
  opciones: OpcionesAtribucion = {},
): Promise<Atribucion> {
  const pendiente = leerIntencion(ahora);
  const candidata: Atribucion = pendiente ?? { codigo, ts: ahora, via };

  // Write-ahead: si IndexedDB falla, la intención sobrevive en localStorage.
  guardarIntencion(candidata);

  const guardada = await conReintentos(
    () =>
      actualizarMeta<Atribucion>(CLAVE_ATRIBUCION, (actual) => {
        const existente = normalizar(actual, ahora);
        if (existente === null) return { valor: candidata, escribir: true };
        // First-touch por marca de tiempo: una intención anterior gana a una
        // escritura posterior que sí llegó a IndexedDB.
        if (candidata.ts < existente.ts) return { valor: candidata, escribir: true };
        return { valor: existente, escribir: false };
      }),
    opciones,
  );

  borrarIntencion();
  return guardada;
}

/** La atribución vigente, o `null` si no hay o ya caducó. */
export async function leerAtribucion(
  ahora: number,
  opciones: OpcionesAtribucion = {},
): Promise<Atribucion | null> {
  const pendiente = leerIntencion(ahora);
  if (pendiente !== null) {
    try {
      return await guardarSiNoHay(pendiente.codigo, pendiente.ts, pendiente.via, opciones);
    } catch {
      // IndexedDB sigue caído: devolvemos la intención para que la UI precargue
      // el código; no se ha perdido y se reintentará en la próxima lectura.
      return pendiente;
    }
  }

  const guardada = await conReintentos(
    () => getMeta<Atribucion>(CLAVE_ATRIBUCION),
    opciones,
  );
  return normalizar(guardada, ahora);
}

/**
 * Lee `?ref=` de la URL de arranque. Un código con el checksum roto se ignora
 * sin ruido: quien abrió el enlace no tiene por qué ver un error.
 *
 * Si quedó una intención de un arranque anterior, se intenta recuperar aunque
 * la URL ya no traiga `ref`; el manifiesto de la PWA no conserva el parámetro.
 */
export async function atribuirDesdeEnlace(
  url: string,
  ahora: number,
  opciones: OpcionesAtribucion = {},
): Promise<Atribucion | null> {
  const pendiente = leerIntencion(ahora);
  const enlace = leerEnlace(url);
  if (pendiente === null && enlace.codigo === undefined) return null;

  const codigo = pendiente?.codigo ?? enlace.codigo;
  if (codigo === undefined) return null;

  return guardarSiNoHay(codigo, pendiente?.ts ?? ahora, pendiente?.via ?? 'enlace', opciones);
}

/** Alta manual: el comprador escribe el código que le dieron. */
export async function atribuirManual(
  codigo: string,
  ahora: number,
  opciones: OpcionesAtribucion = {},
): Promise<Atribucion | null> {
  const revision = validar(codigo);
  if (!revision.ok) return null;
  return guardarSiNoHay(revision.codigo, ahora, 'manual', opciones);
}

export async function olvidarAtribucion(): Promise<void> {
  borrarIntencion();
  await setMeta(CLAVE_ATRIBUCION, null);
}

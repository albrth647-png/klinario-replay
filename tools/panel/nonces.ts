/**
 * Nonces de atestación: se emiten de uno en uno y se gastan al verificarlos.
 *
 * Sin esto, una atestación vieja (una cadena X.509 perfectamente válida de un
 * equipo que sí pasó) sirve para siempre y se puede reenviar desde cualquier
 * sitio. El nonce vive en memoria a propósito: caduca en minutos, y si el panel
 * se reinicia entre emitirlo y recibirlo lo único que pasa es que el cliente
 * pide otro.
 */

import { randomBytes } from 'node:crypto';

export type NonceEmitido = {
  nonce: string;
  /** Segundos Unix en los que deja de valer. */
  expira: number;
};

export type OpcionesNonces = {
  /** Vida del nonce. Cinco minutos deja margen a un móvil lento. */
  ttl?: number;
  ahora?: () => number;
  /** Tope de nonces vivos; al pasarse se tiran los más antiguos. */
  maximo?: number;
};

export type AlmacenNonces = {
  emitir(): NonceEmitido;
  /** Un nonce vale una vez, aunque falle la comprobación. */
  consumir(nonce: string): boolean;
  vivos(): number;
};

const TTL_POR_DEFECTO = 300;
const MAXIMO_POR_DEFECTO = 5_000;

export function crearNonces(opciones: OpcionesNonces = {}): AlmacenNonces {
  const ttl = opciones.ttl ?? TTL_POR_DEFECTO;
  const ahora = opciones.ahora ?? (() => Math.floor(Date.now() / 1000));
  const maximo = opciones.maximo ?? MAXIMO_POR_DEFECTO;

  /** nonce → segundo en que caduca. */
  const vivos = new Map<string, number>();

  function podar(): void {
    const ahoraMs = ahora();
    for (const [nonce, expira] of vivos) {
      if (expira <= ahoraMs) vivos.delete(nonce);
    }
    // Map itera en orden de inserción: los sobrantes son los más viejos.
    while (vivos.size > maximo) {
      const primero = vivos.keys().next();
      if (primero.done) break;
      vivos.delete(primero.value);
    }
  }

  return {
    emitir(): NonceEmitido {
      podar();
      const nonce = randomBytes(32).toString('base64url');
      const expira = ahora() + ttl;
      vivos.set(nonce, expira);
      return { nonce, expira };
    },

    consumir(nonce: string): boolean {
      // Se borra antes de mirar la fecha: gastado es gastado, también caducado.
      const expira = vivos.get(nonce);
      vivos.delete(nonce);
      return expira !== undefined && expira > ahora();
    },

    vivos(): number {
      return vivos.size;
    },
  };
}

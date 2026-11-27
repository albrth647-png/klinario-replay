/**
 * Huella local del equipo para atar una licencia a esta instalación.
 *
 * No es un identificador criptográfico ni un secreto: es un valor estable
 * pseudoaleatorio guardado en `localStorage`. Sirve para que un `.lic` emitido
 * con `hwid` no valga en otro equipo, no para identificar a la persona.
 */

export const HWID_CLAVE = 'klinario.hwid';

export type AlmacenHwid = {
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
};

let memoriaHwid = '';

function almacenLocal(): AlmacenHwid | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function generarHwid(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function valido(valor: string | null | undefined): valor is string {
  return typeof valor === 'string' && /^[0-9a-f]{32}$/.test(valor);
}

/** Crea (o recupera) la huella en el almacén indicado. */
export function crearHwid(almacen: AlmacenHwid | null = almacenLocal()): string {
  const guardado = almacen?.getItem(HWID_CLAVE);
  if (valido(guardado)) return guardado;

  if (memoriaHwid) return memoriaHwid;

  const id = generarHwid();
  try {
    almacen?.setItem(HWID_CLAVE, id);
  } catch {
    /* almacenamiento lleno o bloqueado: se usa la copia en memoria */
  }
  memoriaHwid = id;
  return id;
}

/** Huella estable de esta instalación. */
export function obtenerHwid(): string {
  return crearHwid();
}

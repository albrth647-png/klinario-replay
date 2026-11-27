/**
 * Checksum EIP-55 para direcciones Ethereum/BSC.
 *
 * No es un capricho de estilo: sin él, un carácter cambiado por el portapapeles
 * (un 0 por una O, un 8 por un B) sigue siendo una dirección válida de 40 hex
 * y el dinero se pierde para siempre. El checksum mixto lo detecta.
 *
 * Se usa en el libro de referidos para las direcciones de pago BEP-20.
 */

import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { keccak_256 } from '@noble/hashes/sha3.js';

/** `true` si la dirección tiene checksum válido, o si no lleva información de checksum. */
export function esChecksumValido(direccion: string): boolean {
  const limpia = direccion.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(limpia)) return false;

  const cuerpo = limpia.slice(2);
  const todoMinusculas = cuerpo === cuerpo.toLowerCase();
  const todoMayusculas = cuerpo === cuerpo.toUpperCase();
  if (todoMinusculas || todoMayusculas) return true; // sin checksum: se acepta

  const hash = bytesToHex(keccak_256(utf8ToBytes(cuerpo.toLowerCase())));
  const esperado = cuerpo
    .split('')
    .map((caracter, indice) => {
      // Ojo: la letra puede venir ya en mayúscula; sin la A-F se fuerza
      // minúscula y se rechaza un checksum que era correcto.
      const esHex = /[a-fA-F]/.test(caracter);
      const digitoAlto = Number.parseInt(hash[indice] ?? '0', 16) >= 8;
      if (esHex && digitoAlto) return caracter.toUpperCase();
      return caracter.toLowerCase();
    })
    .join('');

  return cuerpo === esperado;
}

/** Versión canónica con checksum; útil para mostrarla al usuario. */
export function conChecksum(direccion: string): string {
  const limpia = direccion.trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(limpia)) return direccion.trim();
  const cuerpo = limpia.slice(2);
  const hash = bytesToHex(keccak_256(utf8ToBytes(cuerpo)));
  const checksum = cuerpo
    .split('')
    .map((caracter, indice) => {
      if (!/[a-f]/.test(caracter)) return caracter;
      return Number.parseInt(hash[indice] ?? '0', 16) >= 8 ? caracter.toUpperCase() : caracter;
    })
    .join('');
  return `0x${checksum}`;
}

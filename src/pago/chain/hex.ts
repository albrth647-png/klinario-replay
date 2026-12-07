/** Utilidades hex compartidas por las dos redes. */

/** Minúsculas y sin `0x`. */
export function normalizaHex(valor: string | undefined): string {
  return (valor ?? '').toLowerCase().replace(/^0x/, '');
}

/** Los últimos 20 bytes de un tema de 32; así llega una dirección en `topics`. */
export function ultimos40(valor: string | undefined): string {
  return normalizaHex(valor).slice(-40);
}

/** Monto de un `data` hex, sin pasar por `Number`. */
export function hexABigInt(valor: string | undefined): bigint {
  const hex = normalizaHex(valor);
  if (hex === '' || !/^[0-9a-f]+$/.test(hex)) {
    throw new Error('monto hex inválido');
  }
  return BigInt(`0x${hex}`);
}

/** Tema de 32 bytes con la dirección en los últimos 20. */
export function temaDireccion(direccion: string): string {
  return `${'0'.repeat(24)}${ultimos40(direccion)}`;
}

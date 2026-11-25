/**
 * Decodificador base58 mínimo para comparar direcciones TRON con el hex que
 * devuelve TronGrid. No valida el checksum: solo se usa para comparar, y la
 * dirección de cobro es una constante del binario.
 */

const ALFABETO = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58ABytes(texto: string): Uint8Array {
  let valor = 0n;

  for (const letra of texto) {
    const indice = ALFABETO.indexOf(letra);
    if (indice === -1) {
      throw new Error(`base58: carácter inválido «${letra}»`);
    }
    valor = valor * 58n + BigInt(indice);
  }

  let hex = valor.toString(16);
  if (hex.length % 2 === 1) hex = `0${hex}`;

  let ceros = 0;
  while (texto[ceros] === '1') ceros += 1;

  const bytes = new Uint8Array(ceros + hex.length / 2);
  for (let i = 0; i < hex.length / 2; i += 1) {
    bytes[ceros + i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Dirección TRON (`T…`) a hex de 21 bytes, en minúsculas y sin `0x`, que es
 * como aparece en `log.address` y en los temas.
 */
export function tronDireccionHex(direccion: string): string {
  const bytes = base58ABytes(direccion);
  if (bytes.length !== 25 || bytes[0] !== 0x41) {
    throw new Error('No parece una dirección TRON');
  }
  return Array.from(bytes.slice(0, 21), (b) => b.toString(16).padStart(2, '0')).join('');
}

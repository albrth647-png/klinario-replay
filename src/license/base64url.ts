/**
 * base64url sin relleno (`-` y `_` en lugar de `+` y `/`), el alfabeto que usa
 * el token. Se implementa a mano para no depender de `btoa`, que en Node no
 * existe desde siempre y en el navegador solo acepta latin1.
 */

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const INVERSO: Record<string, number> = (() => {
  const mapa: Record<string, number> = {};
  for (let i = 0; i < ALFABETO.length; i += 1) mapa[ALFABETO[i] as string] = i;
  return mapa;
})();

export function toBase64Url(bytes: Uint8Array): string {
  let salida = '';

  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] as number;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];

    salida += ALFABETO[b0 >> 2];
    salida += ALFABETO[((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4)];

    if (b1 !== undefined) {
      salida += ALFABETO[(((b1 as number) & 0x0f) << 2) | ((b2 ?? 0) >> 6)];
    }
    if (b2 !== undefined) {
      salida += ALFABETO[(b2 as number) & 0x3f];
    }
  }

  return salida;
}

/** Decodifica y lanza `Error` si el texto no es base64url válido. */
export function fromBase64Url(text: string): Uint8Array {
  if (text.length % 4 === 1) {
    throw new Error('base64url: longitud inválida');
  }

  const salida: number[] = [];

  for (let i = 0; i < text.length; i += 4) {
    const c0 = caracter(text[i]);
    const c1 = caracter(text[i + 1]);
    const c2 = text[i + 2] === undefined ? undefined : caracter(text[i + 2] as string);
    const c3 = text[i + 3] === undefined ? undefined : caracter(text[i + 3] as string);

    salida.push((c0 << 2) | (c1 >> 4));
    if (c2 !== undefined) salida.push(((c1 & 0x0f) << 4) | (c2 >> 2));
    if (c2 !== undefined && c3 !== undefined) salida.push(((c2 & 0x03) << 6) | c3);
  }

  return Uint8Array.from(salida);
}

function caracter(letra: string | undefined): number {
  const valor = letra === undefined ? undefined : INVERSO[letra];
  if (valor === undefined) {
    throw new Error('base64url: carácter inválido');
  }
  return valor;
}

/**
 * Clave pública para verificar snapshots firmados de referidos.
 *
 * Esto es **público**: vive en el binario a propósito y no hay que protegerla.
 * Solo sirve para verificar firmas; con ella no se puede emitir un snapshot.
 *
 * Generada por el dueño con `npm run claves`. La privada correspondiente está
 * en su equipo, fuera del repositorio y del binario.
 */

export const PUBKEY_JWK: JsonWebKey = {
  kty: 'EC',
  crv: 'P-256',
  x: 'd0Sm6UBNbkYk7WDh_3LtZqny4oeZFzswUArWagQWglU',
  y: 'jL2A5Kr1i13RxeAei-MUktfwEayBb9MGYuVNG3QuFFY',
};

/** Ya no es la clave de desarrollo. */
export const PUBKEY_ES_DEV = false;

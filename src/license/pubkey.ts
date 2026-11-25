/**
 * Clave pública del emisor de licencias.
 *
 * Esto es **público**: vive en el binario a propósito y no hay que protegerla.
 * Solo sirve para verificar firmas; con ella no se puede emitir un `.lic`.
 *
 * Generada por el dueño con `npm run claves`. La privada correspondiente está
 * en su equipo, fuera del repositorio y del binario.
 */

export const PUBKEY_JWK: JsonWebKey = {
  kty: 'EC',
  crv: 'P-256',
  x: 'jQLXXh1JLfMnfODGprYN1tuq0t7hOEU0oRTCuxkCUxA',
  y: 'TwUMuY7LP4V9FLE7rtHvloffWywgYSrLfgKpAwVrQp0',
};

/** Ya no es la clave de desarrollo. */
export const PUBKEY_ES_DEV = false;

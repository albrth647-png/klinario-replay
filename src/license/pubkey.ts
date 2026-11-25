/**
 * Clave pública del emisor de licencias.
 *
 * Esto es **público**: vive en el binario a propósito y no hay que protegerla.
 * Solo sirve para verificar firmas; con ella no se puede emitir un `.lic`.
 *
 * Ahora mismo es una clave de desarrollo. Para publicar, el dueño corre
 * `npm run claves` en su máquina y pega aquí la JWK que imprime el script.
 */

export const PUBKEY_JWK: JsonWebKey = {
  kty: 'EC',
  crv: 'P-256',
  x: 'cwtDYmdcOmp-JYQY0GNo3aGpdd2cX1r9xLVzWvzw9Gs',
  y: 'H7HNjvPt8msZAMwUHKmDm5UiFKsM-fs16-5cKkNa6Oo',
};

/** `true` mientras siga puesta la clave de desarrollo. */
export const PUBKEY_ES_DEV = true;

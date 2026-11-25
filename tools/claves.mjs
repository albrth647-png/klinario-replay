#!/usr/bin/env node
/**
 * Genera el par de claves del emisor de licencias. Se corre **una sola vez** en
 * la máquina del dueño.
 *
 * - La privada se escribe en `licencias/privada.jwk` (ignorada por git, modo 600).
 *   Nunca se imprime, nunca se sube, nunca se compila en la app.
 * - La pública se imprime en JWK: se pega en `src/license/pubkey.ts`.
 *
 * Uso: npm run claves [-- --forzar]
 */

import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const GITIGNORE = join(RAIZ, '.gitignore');
const DIR = join(RAIZ, 'licencias');
const PRIVADA = join(DIR, 'privada.jwk');

const forzar = process.argv.includes('--forzar');

const gitignore = existsSync(GITIGNORE) ? readFileSync(GITIGNORE, 'utf8') : '';
if (!/^licencias\/\s*$/m.test(gitignore)) {
  console.error('Alto: añade «licencias/» al .gitignore antes de generar la clave privada.');
  process.exit(1);
}

if (existsSync(PRIVADA) && !forzar) {
  console.error(`Ya existe ${PRIVADA}.`);
  console.error('Si de verdad quieres reemplazarla (y invalidar los .lic ya emitidos), corre:');
  console.error('  npm run claves -- --forzar');
  process.exit(1);
}

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

const privadaJwk = privateKey.export({ format: 'jwk' });
const publicaJwk = publicKey.export({ format: 'jwk' });
const publica = { kty: publicaJwk.kty, crv: publicaJwk.crv, x: publicaJwk.x, y: publicaJwk.y };

mkdirSync(DIR, { recursive: true, mode: 0o700 });
writeFileSync(PRIVADA, `${JSON.stringify(privadaJwk, null, 2)}\n`, { mode: 0o600 });
chmodSync(PRIVADA, 0o600);

console.log('\nClave privada guardada en licencias/privada.jwk (ignorada por git).\n');
console.log('Respáldala en un medio cifrado y no la compartas: sin ella no se pueden emitir .lic nuevos.');
console.log('Si la pierdes, los pagos on-chain siguen funcionando; solo se pierde el modo .lic.\n');
console.log('Clave pública (pegar en src/license/pubkey.ts):\n');
console.log(`export const PUBKEY_JWK: JsonWebKey = ${JSON.stringify(publica, null, 2)};`);
console.log('\nDespués pon PUBKEY_ES_DEV = false.\n');

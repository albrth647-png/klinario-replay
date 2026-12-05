/**
 * Refresca las anclas de confianza del panel desde Google.
 *
 * Se corre a mano cuando toque (rotación de raíz, revocación nueva). No va en
 * ningún cron: si bajara una lista vacía o truncada por un fallo de red, el
 * panel se quedaría sin anclas fiables. Aquí, si algo no cuadra, no se escribe.
 *
 *   node tools/panel/actualizar-raices.mjs
 */

import { X509Certificate } from 'node:crypto';
import { renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAICES_URL = 'https://android.googleapis.com/attestation/root';
const ESTADO_URL = 'https://android.googleapis.com/attestation/status';
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'raices');

async function obtener(url) {
  const respuesta = await fetch(url, { headers: { accept: 'application/json' } });
  if (!respuesta.ok) throw new Error(`${url} respondió ${respuesta.status}`);
  return respuesta.json();
}

function escribir(nombre, texto) {
  const destino = join(DIR, nombre);
  const temporal = `${destino}.tmp`;
  writeFileSync(temporal, texto);
  renameSync(temporal, destino);
  return destino;
}

const raices = await obtener(RAICES_URL);
if (!Array.isArray(raices) || raices.length === 0) {
  throw new Error('La respuesta de raíces no es una lista con elementos');
}

// Se comprueba que cada bloque se parsea antes de pisar el fichero bueno.
const sujetos = raices.map((pem) => {
  const certificado = new X509Certificate(pem);
  return `${certificado.subject.replace(/\n/g, ' ')} (hasta ${certificado.validTo})`;
});

const estado = await obtener(ESTADO_URL);
const entradas = Object.keys(estado?.entries ?? {});
if (entradas.length === 0) throw new Error('La lista de revocación vino vacía');

console.log(`raíces → ${escribir('google.pem', `${raices.join('\n')}\n`)} (${raices.length})`);
for (const sujeto of sujetos) console.log(`  ${sujeto}`);
console.log(`revocadas → ${escribir('revocadas.json', `${JSON.stringify(estado, null, 1)}\n`)} (${entradas.length})`);

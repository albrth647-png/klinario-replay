/**
 * Raíces de confianza y lista de revocación del panel.
 *
 * Las dos las publica Google y **rotan**: en febrero de 2026 empezó a firmar una
 * CA nueva (`Key Attestation CA1`) y la vieja sigue emitiendo cadenas de equipos
 * antiguos. Por eso no se escriben a mano en el código: viven en `raices/` y se
 * refrescan con `tools/panel/actualizar-raices.mjs`.
 *
 * Lo que **no** se hace aquí: fiarse de un fichero vacío. Si no hay raíces, el
 * panel no arranca. Un verificador sin anclas no es un verificador laxo, es uno
 * que acepta cualquier CA inventada.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIR_RAICES = join(dirname(fileURLToPath(import.meta.url)), 'raices');

const BLOQUE_PEM = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;

/** Base64 de un bloque PEM, que es lo que espera el verificador. */
function pemABase64(pem: string): string {
  return Buffer.from(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64').toString(
    'base64',
  );
}

/** Raíces de Google en base64 DER. Sin raíces, lanza. */
export function cargarRaices(ruta: string = join(DIR_RAICES, 'google.pem')): string[] {
  let crudo: string;
  try {
    crudo = readFileSync(ruta, 'utf8');
  } catch {
    throw new Error(`No hay raíces de confianza en ${ruta}. Corre tools/panel/actualizar-raices.mjs`);
  }

  const bloques = crudo.match(BLOQUE_PEM) ?? [];
  if (bloques.length === 0) {
    throw new Error(`${ruta} no contiene ningún certificado en PEM`);
  }
  return bloques.map(pemABase64);
}

/**
 * Series revocadas, tal como las publica Google (`entries` indexado por serie).
 *
 * No se descartan las entradas con `expires` pasado a propósito: el verificador
 * no mira las fechas del certificado, así que filtrar por caducidad abriría el
 * hueco de aceptar una hoja caducada y revocada.
 */
export function cargarRevocadas(ruta: string = join(DIR_RAICES, 'revocadas.json')): string[] {
  let crudo: string;
  try {
    crudo = readFileSync(ruta, 'utf8');
  } catch {
    throw new Error(`No hay lista de revocación en ${ruta}. Corre tools/panel/actualizar-raices.mjs`);
  }

  const datos = JSON.parse(crudo) as { entries?: Record<string, unknown> };
  if (!datos.entries || typeof datos.entries !== 'object') {
    throw new Error(`${ruta} no tiene el campo "entries" de la lista de Google`);
  }
  return Object.keys(datos.entries);
}

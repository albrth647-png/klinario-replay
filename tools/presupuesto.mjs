#!/usr/bin/env node
/**
 * R7-1: presupuesto del JS inicial (gzip) tras el build.
 *
 * Suma los .js referenciados por dist/index.html (script module y
 * modulepreload), los comprime con zlib y falla si el total supera el
 * limite. El limite se fijo sobre la medicion del 2026-12-09
 * (622,6 KiB gzip) con margen ~13%: no es un objetivo, es un techo de
 * regresion. Para subirlo hay que justificarlo en el commit.
 *
 * Uso: npm run build && node tools/presupuesto.mjs [limiteKiB]
 */
import { readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';

const LIMITE_POR_DEFECTO_KIB = 700;
const limiteKiB = Number(process.argv[2] ?? LIMITE_POR_DEFECTO_KIB);
const dist = resolve(process.cwd(), 'dist');
const indexHtml = resolve(dist, 'index.html');

if (!existsSync(indexHtml)) {
  console.error(`presupuesto: no existe ${indexHtml} (corre primero npm run build)`);
  process.exit(1);
}

const html = readFileSync(indexHtml, 'utf8');
const refs = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
if (refs.length === 0) {
  console.error('presupuesto: sin JS referenciado en dist/index.html');
  process.exit(1);
}

let totalGzip = 0;
let totalRaw = 0;
for (const ref of refs) {
  const data = readFileSync(resolve(dist, ref));
  const gz = gzipSync(data).length;
  totalRaw += data.length;
  totalGzip += gz;
  console.log(`${(data.length / 1024).toFixed(1)} KiB raw, ${(gz / 1024).toFixed(1)} KiB gzip  ${ref}`);
}

const kibGzip = totalGzip / 1024;
console.log(
  `TOTAL JS inicial: ${(totalRaw / 1024).toFixed(1)} KiB raw, ${kibGzip.toFixed(1)} KiB gzip (limite ${limiteKiB} KiB)`,
);
if (kibGzip > limiteKiB) {
  console.error(`presupuesto: ${kibGzip.toFixed(1)} KiB gzip supera el limite de ${limiteKiB} KiB`);
  process.exit(1);
}
console.log('presupuesto: OK');

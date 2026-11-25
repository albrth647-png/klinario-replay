#!/usr/bin/env node
/**
 * Emite un `.lic` firmado. Se corre en la máquina del dueño, donde vive la
 * clave privada.
 *
 * Requiere Node 22.18 o superior: importa el serializador canónico del propio
 * código de la app para que el emisor y el verificador no puedan divergir.
 *
 * Uso:
 *   npm run licencia -- --plan 12m --net bep20 --txid 0x... --hwid abc123
 *
 * Opciones:
 *   --plan   1m | 3m | 6m | 12m                  (obligatorio)
 *   --net    trc20 | bep20                       (obligatorio si hay --txid)
 *   --txid   TXID del pago; se puede repetir o separar por comas
 *   --hwid   Huella del equipo; vacío = licencia portátil
 *   --pid    Identificador del pedido
 *   --desde  Segundos Unix de inicio (por defecto, ahora)
 *   --clave  Ruta de la clave privada (por defecto, licencias/privada.jwk)
 *   --salida Ruta del .lic (por defecto, licencias/<pid>.lic)
 */

import { spawnSync } from 'node:child_process';
import { createPrivateKey, randomBytes, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { toBase64Url } from '../src/license/base64url.ts';
import { canonicalJson } from '../src/license/canonical.ts';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

const DIAS = { '1m': 30, '3m': 90, '6m': 180, '12m': 365 };
/** Precios del §8, en centavos. */
const CENTAVOS = { '1m': 999, '3m': 2547, '6m': 4496, '12m': 7792 };
const DECIMALES = { trc20: 6, bep20: 18 };

const args = process.argv.slice(2);

if (args.includes('--ayuda') || args.includes('-h') || args.length === 0) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
  process.exit(args.length === 0 ? 1 : 0);
}

function opcion(nombre, defecto = undefined) {
  const i = args.indexOf(`--${nombre}`);
  if (i === -1) return defecto;
  const valor = args[i + 1];
  if (valor === undefined || valor.startsWith('--')) {
    throw new Error(`Falta el valor de --${nombre}`);
  }
  return valor;
}

function opciones(nombre) {
  const valores = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] !== `--${nombre}`) continue;
    const valor = args[i + 1];
    if (valor === undefined || valor.startsWith('--')) {
      throw new Error(`Falta el valor de --${nombre}`);
    }
    valores.push(...valor.split(',').filter(Boolean));
  }
  return valores;
}

try {
  const plan = opcion('plan');
  if (!plan || !(plan in DIAS)) {
    throw new Error('Indica un plan válido: 1m, 3m, 6m o 12m');
  }

  const net = opcion('net');
  if (net !== undefined && !(net in DECIMALES)) {
    throw new Error('La red debe ser trc20 o bep20');
  }

  const txids = opciones('txid');
  if (txids.length > 0 && net === undefined) {
    throw new Error('Con --txid hay que indicar --net');
  }
  if (net !== undefined && txids.length === 0) {
    throw new Error('Con --net hay que indicar al menos un --txid');
  }

  for (const txid of txids) {
    const valido = net === 'trc20' ? /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(txid) : /^0x[0-9a-fA-F]{64}$/.test(txid);
    if (!valido) throw new Error(`TXID inválido para ${net}: ${txid}`);
  }

  const claveRuta = opcion('clave', join(RAIZ, 'licencias', 'privada.jwk'));
  if (!existsSync(claveRuta)) {
    throw new Error(`No existe la clave privada en ${claveRuta}. Corre «npm run claves» en tu máquina.`);
  }
  comprobarIgnorada(claveRuta);

  let jwk;
  try {
    jwk = JSON.parse(readFileSync(claveRuta, 'utf8'));
  } catch {
    throw new Error('La clave privada no es un JWK legible');
  }
  if (typeof jwk.d !== 'string') {
    throw new Error('Ese archivo es una clave pública (no tiene «d»). La privada está en otro lado.');
  }
  const privada = createPrivateKey({ key: jwk, format: 'jwk' });

  const inicio = Number(opcion('desde', String(Math.floor(Date.now() / 1000))));
  if (!Number.isSafeInteger(inicio) || inicio <= 0) {
    throw new Error('--desde debe ser un entero de segundos Unix');
  }

  const pid = opcion('pid', `klr-${new Date(inicio * 1000).toISOString().slice(0, 10)}-${randomBytes(3).toString('hex')}`);
  const hwid = opcion('hwid', '');
  const dias = DIAS[plan];
  // Centavos → unidades mínimas: el precio ya está en centavos, así que se
  // descuentan los 2 decimales del dólar antes de aplicar los de la red.
  const monto = (BigInt(CENTAVOS[plan]) * 10n ** BigInt((DECIMALES[net] ?? 2) - 2)).toString();

  const payload = {
    v: 1,
    pid,
    plan,
    days: dias,
    issuedAt: inicio,
    notBefore: inicio,
    expiresAt: inicio + dias * 86_400,
    hwid,
    pays: txids.map((txid) => ({ net, txid, amount: monto, at: inicio })),
  };

  const bytes = Buffer.from(canonicalJson(payload), 'utf8');
  const firma = sign('sha256', bytes, { key: privada, dsaEncoding: 'ieee-p1363' });
  const token = `KLR1.${toBase64Url(bytes)}.${toBase64Url(firma)}`;

  const salida = opcion('salida', join(RAIZ, 'licencias', `${pid}.lic`));
  mkdirSync(dirname(salida), { recursive: true });
  writeFileSync(salida, `${token}\n`);

  console.log(`\nLicencia emitida: ${salida}`);
  console.log(`  pedido:  ${pid}`);
  console.log(`  plan:    ${plan} (${dias} días)`);
  console.log(`  vence:   ${new Date(payload.expiresAt * 1000).toISOString()}`);
  console.log(`  equipo:  ${hwid === '' ? 'portátil' : hwid}`);
  console.log(`  pagos:   ${txids.length === 0 ? 'ninguno (cortesía)' : txids.length}`);
  if (txids.length > 0) {
    console.log('\nAviso: el TXID no se comprobó contra la cadena; eso llega con la fase L1.');
  }
  console.log('');
} catch (error) {
  console.error(`\nError: ${error instanceof Error ? error.message : error}\n`);
  process.exit(1);
}

/** La privada nunca puede quedar en una ruta del repo que git no ignore. */
function comprobarIgnorada(ruta) {
  const relativa = relative(RAIZ, ruta);
  const dentroDelRepo = relativa !== '' && !relativa.startsWith('..') && !isAbsolute(relativa);
  if (!dentroDelRepo) return;

  const chequeo = spawnSync('git', ['check-ignore', '-q', relativa], { cwd: RAIZ });
  if (chequeo.status !== 0) {
    throw new Error(`La clave ${ruta} está dentro del repo y no está ignorada por git. Mueve «licencias/» al .gitignore.`);
  }
}

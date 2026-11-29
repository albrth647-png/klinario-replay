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
 *   --plan      1m | 3m | 6m | 12m               (obligatorio)
 *   --net       trc20 | bep20                    (obligatorio si hay --txid)
 *   --txid      Hash del pago: 64 hex (TRON) u 0x+64 hex (BSC)
 *   --hwid      Huella del equipo; vacío = licencia portátil
 *   --pid       Identificador del pedido
 *   --desde     Segundos Unix de inicio (por defecto, ahora)
 *   --issued-at Segundos Unix de emisión (por defecto, --desde)
 *   --pago-at   Segundos Unix del pago si no se verifica en cadena
 *   --verificar Comprueba cada pago en cadena y revalida la firma
 *   --clave     Ruta de la clave privada (por defecto, licencias/privada.jwk)
 *   --salida    Ruta del .lic (por defecto, licencias/<pid>.lic)
 *   --ref       Código de quien trajo la venta: suma el 10 % de días (mínimo 1)
 *   --codigo-propio  Código del comprador, para que la app le muestre el suyo
 *   --motor     Versión del motor que emite la licencia (entero positivo)
 */

import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, randomBytes, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { toBase64Url } from '../src/license/base64url.ts';
import { canonicalJson } from '../src/license/canonical.ts';
import { PLANES, diasExtraReferido, montoEsperado } from '../src/license/plans.ts';
import { validar } from '../src/referidos/codigo.ts';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

const DIAS = Object.fromEntries(Object.entries(PLANES).map(([p, d]) => [p, d.dias]));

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

  const ref = codigoOpcional(opcion('ref'), '--ref');
  const codigoPropio = codigoOpcional(opcion('codigo-propio'), '--codigo-propio');
  const motorArg = opcion('motor');
  const motor = motorArg === undefined ? undefined : Number(motorArg);
  if (motor !== undefined && (!Number.isSafeInteger(motor) || motor < 1 || motor > 1000)) {
    throw new Error('--motor debe ser un entero entre 1 y 1000');
  }

  const net = opcion('net');
  if (net !== undefined && net !== 'trc20' && net !== 'bep20') {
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
    const valido =
      net === 'trc20' ? /^[0-9a-fA-F]{64}$/.test(txid) : /^0[xX][0-9a-fA-F]{64}$/.test(txid);
    if (!valido) throw new Error(`TXID inválido para ${net}: ${txid} (se espera un hash, no una dirección)`);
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

  const issuedAt = Number(opcion('issued-at', String(inicio)));
  if (!Number.isSafeInteger(issuedAt) || issuedAt <= 0) {
    throw new Error('--issued-at debe ser un entero de segundos Unix');
  }

  const pagoAtArg = opcion('pago-at');
  const pagoAt = pagoAtArg === undefined ? undefined : Number(pagoAtArg);
  if (pagoAt !== undefined && (!Number.isSafeInteger(pagoAt) || pagoAt <= 0)) {
    throw new Error('--pago-at debe ser un entero de segundos Unix');
  }

  const pid = opcion('pid', `klr-${new Date(inicio * 1000).toISOString().slice(0, 10)}-${randomBytes(3).toString('hex')}`);
  const hwid = opcion('hwid', '');
  const dias = DIAS[plan];
  // El 10 % se calcula aquí y queda dentro de `expiresAt`: la app no suma nada
  // por su cuenta, solo lee la fecha firmada.
  const diasExtra = ref === undefined ? 0 : diasExtraReferido(plan);
  const expiresAt = inicio + (dias + diasExtra) * 86_400;
  if (issuedAt >= expiresAt) {
    throw new Error('--issued-at debe ser anterior al vencimiento');
  }

  const verificar = args.includes('--verificar');
  const pagos = [];
  for (const txid of txids) {
    const normalizado = normalizarTxid(net, txid);
    let amount = montoEsperado(plan, net).toString();
    let at = pagoAt ?? inicio;
    if (verificar) {
      const { verificarPago } = await import('../src/license/chain/index.ts');
      const pago = await verificarPago(net, normalizado, plan);
      amount = pago.amount.toString();
      at = pago.at;
    }
    pagos.push({ net, txid: normalizado, amount, at });
  }

  const payload = {
    v: 1,
    pid,
    plan,
    days: dias,
    issuedAt,
    notBefore: inicio,
    expiresAt,
    hwid,
    ...(ref !== undefined ? { ref } : {}),
    ...(diasExtra > 0 ? { dias_extra: diasExtra } : {}),
    ...(codigoPropio !== undefined ? { codigo_propio: codigoPropio } : {}),
    ...(motor !== undefined ? { motor } : {}),
    pays: pagos,
  };

  const bytes = Buffer.from(canonicalJson(payload), 'utf8');
  const firma = sign('sha256', bytes, { key: privada, dsaEncoding: 'ieee-p1363' });
  const token = `KLR1.${toBase64Url(bytes)}.${toBase64Url(firma)}`;

  if (verificar) {
    const { verifyToken } = await import('../src/license/token.ts');
    const publica = createPublicKey(privada).export({ format: 'jwk' });
    await verifyToken(token, {
      pubkey: publica,
      now: Math.max(inicio, issuedAt),
      hwid,
    });
  }

  const salida = opcion('salida', join(RAIZ, 'licencias', `${pid}.lic`));
  mkdirSync(dirname(salida), { recursive: true });
  writeFileSync(salida, `${token}\n`);

  console.log(`\nLicencia emitida: ${salida}`);
  console.log(`  pedido:  ${pid}`);
  console.log(`  plan:    ${plan} (${dias} días${diasExtra > 0 ? ` + ${diasExtra} de referido` : ''})`);
  if (ref !== undefined) console.log(`  referido: ${ref}`);
  if (codigoPropio !== undefined) console.log(`  su código: ${codigoPropio}`);
  if (motor !== undefined) console.log(`  motor:   ${motor}`);
  console.log(`  vence:   ${new Date(payload.expiresAt * 1000).toISOString()}`);
  console.log(`  equipo:  ${hwid === '' ? 'portátil' : hwid}`);
  console.log(`  pagos:   ${txids.length === 0 ? 'ninguno (cortesía)' : txids.length}`);
  if (verificar) {
    console.log('\nPagos comprobados en cadena y firma revalidada.');
  } else if (txids.length > 0) {
    console.log('\nAviso: los TXID no se comprobaron contra la cadena; usá --verificar para hacerlo.');
  }
  console.log('');
} catch (error) {
  console.error(`\nError: ${error instanceof Error ? error.message : error}\n`);
  process.exit(1);
}

/** Código de referido opcional: se normaliza y se valida el checksum. */
function codigoOpcional(valor, bandera) {
  if (valor === undefined) return undefined;
  const revision = validar(valor);
  if (!revision.ok) throw new Error(`${bandera} no es un código válido (${revision.motivo})`);
  return revision.codigo;
}

/** Minúsculas; BSC conserva el prefijo `0x`. */
function normalizarTxid(net, txid) {
  const t = txid.trim().toLowerCase();
  if (net === 'bep20') return t.startsWith('0x') ? t : `0x${t}`;
  return t.replace(/^0x/, '');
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

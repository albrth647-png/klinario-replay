#!/usr/bin/env node
/**
 * Libro de referidos: alta de códigos, atribución de ventas, vesting y pagos.
 *
 * Se ejecuta en la máquina del dueño, sobre `licencias/`, que está ignorado en
 * git. No hay servidor: el libro es un `.jsonl` append-only y `saldos.json` se
 * recalcula siempre desde los eventos, nunca se edita a mano.
 *
 * Requiere Node 22.18 o superior: importa los módulos `.ts` del propio código de
 * la app para que el libro y la app no puedan divergir en las reglas.
 *
 * Uso:
 *   node tools/referidos.mjs crear <alias> [--estado prueba|pago] [--modo dias|usdt] [--codigo KL-…]
 *   node tools/referidos.mjs venta <txid> <plan> <payer> [--net bep20|trc20]
 *   node tools/referidos.mjs atribuir <txid> <codigo>
 *   node tools/referidos.mjs vestir <id|codigo>
 *   node tools/referidos.mjs direccion <codigo> <0x…>
 *   node tools/referidos.mjs saldos
 *   node tools/referidos.mjs pagar [--simular] [--lote AAAA-MM-DD]
 *   node tools/referidos.mjs confirmar-pago <codigo> --txid <txid_salida>
 *   node tools/referidos.mjs cobrar <comprobante.txt> [--simular]
 *   node tools/referidos.mjs aplicar <codigo> <dias> <pid>
 *   node tools/referidos.mjs auditar [--lics]
 *   node tools/referidos.mjs snapshot <codigo> [--salida x.klrsnap]
 *   node tools/referidos.mjs verificar-snapshot <archivo>
 *   node tools/referidos.mjs respaldar --clave <texto> [--salida x.klr]
 *   node tools/referidos.mjs restaurar <archivo.klr> --clave <texto> [--forzar]
 *
 * Todas aceptan `--dir <ruta>` para trabajar sobre otra carpeta (pruebas).
 *
 * `venta` y `cobrar` comprueban el pago en la cadena antes de anotarlo: un
 * comprobante es texto que escribe el comprador. Sin red no se anota nada.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  scryptSync,
  sign,
  verify,
} from 'node:crypto';
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fromBase64Url, toBase64Url } from '../src/pago/base64url.ts';
import { canonicalJson } from '../src/pago/canonical.ts';
import { verificarBep20 } from '../src/pago/chain/bep20.ts';
import { normalizarTxid, verificarPago } from '../src/pago/chain/index.ts';
import { esChecksumValido } from '../src/pago/eip55.ts';
import { PLANES, montoEsperado } from '../src/pago/plans.ts';
import { verifyToken } from '../src/referidos/token.ts';
import { auditarLibro } from '../src/referidos/auditoria.ts';
import { generar, validar } from '../src/referidos/codigo.ts';
import { leerComprobante, queFalta } from '../src/referidos/comprobante-parse.ts';
import { UMBRAL_USDT, aUnidadesMinimas, alcanzaUmbral, formatearUsdt } from '../src/referidos/dinero.ts';
import {
  estadosDevengos,
  calcularDevengo,
  reconstruir,
  saldoVacio,
  totales,
} from '../src/referidos/libro.ts';
import { snapshotDe, verificarSnapshot } from '../src/referidos/snapshot.ts';

const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));

/** Dirección del contrato de USDT en BSC: enviarle dinero lo quema. */
const CONTRATO_USDT = '0x55d398326f99059ff775485246999027b3197955';

const DIAS_CONGELACION = 30 * 86400;

/** Piezas fijas que un respaldo puede restaurar. Nunca se usa una clave del JSON como ruta. */
const PIEZAS_RESPALDO = new Set(['referidores.jsonl', 'eventos.jsonl', 'licencias.jsonl', 'saldos.json']);

/**
 * Valida que una ruta de salida quede dentro de DIR, para evitar que un
 * argumento `--salida` o `--lote` saque archivos del libro.
 */
function validarSalida(ruta) {
  const raiz = resolve(DIR);
  const destino = resolve(raiz, ruta);
  const relativo = relative(raiz, destino);
  if (relativo === '' || relativo.startsWith('..') || isAbsolute(relativo)) {
    fallar('salida_invalida', `${ruta} queda fuera de ${DIR}`);
  }
  return destino;
}

/** Un lote de pago es `pagos/<archivo>.jsonl`, con un único nombre simple. */
function esPiezaDePago(nombre) {
  if (!nombre.startsWith('pagos/')) return false;
  const archivo = nombre.slice('pagos/'.length);
  if (archivo === '' || archivo === '.' || archivo === '..') return false;
  if (archivo.includes('/') || archivo.includes('\\')) return false;
  if (basename(archivo) !== archivo) return false;
  return archivo.endsWith('.jsonl');
}

function esPiezaDeRespaldo(nombre) {
  return PIEZAS_RESPALDO.has(nombre) || esPiezaDePago(nombre);
}

function parsear(argv) {
  const pos = [];
  const flags = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const actual = argv[i];
    if (actual.startsWith('--')) {
      const siguiente = argv[i + 1];
      if (siguiente === undefined || siguiente.startsWith('--')) {
        flags.set(actual.slice(2), true);
      } else {
        flags.set(actual.slice(2), siguiente);
        i += 1;
      }
    } else {
      pos.push(actual);
    }
  }
  return { pos, flags };
}

const { pos, flags } = parsear(process.argv.slice(2));
const comando = pos[0];

function opcion(nombre, defecto = undefined) {
  if (!flags.has(nombre)) return defecto;
  const valor = flags.get(nombre);
  return valor === true ? true : String(valor);
}

const DIR = flags.has('dir') ? resolve(String(flags.get('dir'))) : join(RAIZ, 'licencias');
const F_REFERIDORES = join(DIR, 'referidores.jsonl');
const F_EVENTOS = join(DIR, 'eventos.jsonl');
const F_VENTAS = join(DIR, 'licencias.jsonl');
const F_SALDOS = join(DIR, 'saldos.json');
const D_PAGOS = join(DIR, 'pagos');

function ahora() {
  return Math.floor(Date.now() / 1000);
}

/** Id direccionable por contenido: el mismo TXID da siempre el mismo id. */
function idDe(...partes) {
  return `ev-${createHash('sha256').update(partes.join('|')).digest('hex').slice(0, 16)}`;
}

function leerJsonl(ruta) {
  if (!existsSync(ruta)) return [];
  const lineas = readFileSync(ruta, 'utf8').split('\n').filter((linea) => linea.trim() !== '');
  return lineas.map((linea) => {
    try {
      return JSON.parse(linea);
    } catch {
      fallar('jsonl_invalido', `línea inválida en ${ruta}: ${linea.slice(0, 80)}`);
    }
  });
}

/**
 * Lee el libro y falla con un mensaje claro si un pago está corrupto. Las
 * rutas que reconstruyen saldos no deben intentar mover dinero sobre un libro
 * que la auditoría todavía no ha podido revisar.
 */
function leerEventos() {
  const eventos = leerJsonl(F_EVENTOS);
  for (const evento of eventos) {
    if (evento.tipo !== 'pago') continue;
    if (!Array.isArray(evento.consume) || evento.consume.length === 0) {
      fallar('libro_invalido', `${evento.id}: pago sin consume; ejecuta auditar para ver el detalle`);
    }
  }
  return eventos;
}

function escribirJsonl(ruta, objetos) {
  mkdirSync(dirname(ruta), { recursive: true });
  writeFileSync(ruta, objetos.map((objeto) => JSON.stringify(objeto)).join('\n') + (objetos.length > 0 ? '\n' : ''));
}

function anexar(ruta, objeto) {
  mkdirSync(dirname(ruta), { recursive: true });
  appendFileSync(ruta, `${JSON.stringify(objeto)}\n`);
}

/** Duerme sin dejar promesas pendientes: el lock es sincrónico. */
function dormirSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Lock del libro: solo un proceso escribe a la vez. Sin esto, dos `cobrar`
 * simultáneos leen el libro sin la fila, verifican los dos y anexan dos filas
 * con el mismo TXID (N-002). Si otro proceso dejó el lock suelto, falla a los
 * 5 s en vez de quedar mudo para siempre.
 */
function conLockDelLibro(fn) {
  mkdirSync(DIR, { recursive: true });
  const ruta = join(DIR, '.libro.lock');
  const limite = Date.now() + 5_000;
  let maneja = null;
  while (maneja === null) {
    try {
      maneja = openSync(ruta, 'wx');
    } catch {
      if (Date.now() > limite) {
        fallar('libro_ocupado', `otro proceso no suelta ${ruta}; bórralo si quedó suelto`);
      }
      dormirSync(25);
    }
  }
  try {
    return fn();
  } finally {
    closeSync(maneja);
    try {
      unlinkSync(ruta);
    } catch {
      // el lock ya no estaba: nada que limpiar
    }
  }
}

function fallar(codigo, detalle = undefined) {
  console.error(`error: ${codigo}${detalle ? ` — ${detalle}` : ''}`);
  process.exit(1);
}

function aviso(codigo, detalle = undefined) {
  console.log(`aviso: ${codigo}${detalle ? ` — ${detalle}` : ''}`);
}

/**
 * Un referidor solo puede cobrar si tiene dirección y no está en la ventana de
 * congelación posterior a un cambio de dirección. Lo usan `pagar` y
 * `confirmar-pago` para que el aviso y el pago real no puedan divergir.
 */
function puedePagar(referidor, instante) {
  if (
    referidor === undefined ||
    referidor === null ||
    typeof referidor.direccion !== 'string' ||
    referidor.direccion.trim() === ''
  ) {
    return { ok: false, codigo: 'sin_direccion' };
  }
  if (!Number.isInteger(referidor.cambio_direccion) || referidor.cambio_direccion < 0) {
    return { ok: false, codigo: 'datos_invalidos' };
  }
  const congelado = referidor.cambio_direccion !== 0 && instante - referidor.cambio_direccion < DIAS_CONGELACION;
  if (congelado) return { ok: false, codigo: 'direccion_congelada' };
  return { ok: true };
}

/** Recalcula `saldos.json` desde los eventos y devuelve la vista. */
function recalcular() {
  const saldos = reconstruir(leerEventos());
  const total = totales(saldos);
  mkdirSync(DIR, { recursive: true });
  writeFileSync(
    F_SALDOS,
    `${JSON.stringify({ actualizado: ahora(), pasivo: total.pasivo, totales: total, saldos: Object.fromEntries(saldos) }, null, 2)}\n`,
  );
  return { saldos, total };
}

function crear() {
  const alias = pos[1] ?? '';
  const estado = String(opcion('estado', 'prueba'));
  if (estado !== 'prueba' && estado !== 'pago') fallar('estado_invalido');
  const modo = String(opcion('modo', estado === 'pago' ? 'usdt' : 'dias'));
  if (modo !== 'dias' && modo !== 'usdt') fallar('modo_invalido');

  const existentes = leerJsonl(F_REFERIDORES);
  let codigo = '';
  // `--codigo` da de alta el código que el usuario gratis ya tiene en su
  // dispositivo: así el dueño decide si gana días o comisiones en USDT.
  const pedido = opcion('codigo');
  if (pedido !== undefined) {
    const revision = validar(String(pedido));
    if (!revision.ok) fallar('codigo_invalido', revision.motivo);
    codigo = revision.codigo;
    if (existentes.some((referidor) => referidor.codigo === codigo)) fallar('codigo_repetido');
  }
  for (let intento = 0; intento < 20 && codigo === ''; intento += 1) {
    const candidato = generar(() => randomBytes(4).readUInt32BE(0) / 2 ** 32);
    if (!existentes.some((referidor) => referidor.codigo === candidato)) codigo = candidato;
  }
  if (codigo === '') fallar('sin_codigo_libre');

  anexar(F_REFERIDORES, {
    codigo,
    alias,
    estado,
    origen: 'cli',
    modo,
    red_pago: 'bep20',
    direccion: '',
    creado: ahora(),
    cambio_direccion: 0,
  });

  console.log(`codigo: ${codigo}`);
  console.log(`estado: ${estado} · modo: ${modo}`);
}

/**
 * Registra una venta. Lo usan `venta` y `cobrar`, para no tener dos reglas.
 * El pago se comprueba en la cadena antes de anotarlo: un TXID se escribe a
 * mano y una venta inventada devenga una comisión real.
 */
async function registrarVenta({ txid, plan, payer, net, at }) {
  if (!(plan in PLANES)) fallar('plan_invalido', `planes: ${Object.keys(PLANES).join(', ')}`);
  if (net !== 'bep20' && net !== 'trc20') fallar('red_invalida');
  if (!Number.isInteger(at) || at <= 0) fallar('at_invalido', 'la marca de tiempo debe ser un entero positivo');

  const patron = net === 'bep20' ? /^0x[0-9a-fA-F]{64}$/ : /^[0-9a-fA-F]{64}$/;
  if (!patron.test(txid)) fallar('txid_invalido', `un TXID de ${net} no tiene ese formato`);
  if (leerJsonl(F_VENTAS).some((registrada) => registrada.txid === txid)) fallar('txid_repetido');

  // N-003: sin límite, un nodo que acepta la conexión y no responde deja el
  // comando mudo durante minutos. `KLR_VERIFICACION_MS` solo existe para las
  // pruebas: en operación son 15 s.
  const espera = Number(process.env.KLR_VERIFICACION_MS ?? 15_000);
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), espera);
  let verificado;
  try {
    verificado = await verificarPago(net, txid, plan, { signal: corte.signal });
  } catch (error) {
    if (corte.signal.aborted) {
      fallar('pago_no_verificado', 'tiempo de espera agotado esperando el nodo');
    }
    fallar('pago_no_verificado', error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(reloj);
  }

  // N-006: el plan sale del monto verificado, no de la línea `Plan:` del
  // comprobante: pagar 12m y escribir `Plan: 1m` no puede devengar como 1m.
  const exacto = Object.keys(PLANES).find((id) => montoEsperado(id, net) === verificado.amount);
  const real = exacto ?? plan;
  if (real !== plan) aviso('plan_no_coincide', `${txid}: pagó ${real}, no ${plan}; se anota ${real}`);
  if (exacto === undefined && verificado.amount > montoEsperado(plan, net)) {
    aviso('monto_excedente', `${txid}: pagó más que el plan ${plan}; se anota ${plan}`);
  }

  // N-002: el dedupe de arriba corre antes de la red, así que dos `cobrar`
  // simultáneos podían anexar dos filas. La comprobación y el anexo van bajo
  // el lock del libro: solo uno escribe, el otro ve la fila y falla.
  let repetida = false;
  conLockDelLibro(() => {
    repetida = leerJsonl(F_VENTAS).some((registrada) => registrada.txid === txid);
    if (!repetida) {
      anexar(F_VENTAS, { txid, payer, plan: real, net, amount: montoEsperado(real, net).toString(), at });
    }
  });
  if (repetida) fallar('txid_repetido');
  return real;
}

async function venta() {
  const [txid, plan, payer] = pos.slice(1);
  if (txid === undefined || plan === undefined || payer === undefined) {
    fallar('uso', 'venta <txid> <plan> <payer> [--net bep20|trc20]');
  }

  const net = String(opcion('net', 'bep20'));
  const atRaw = opcion('at', ahora());
  const at = atRaw === true ? ahora() : Number(atRaw);
  const real = await registrarVenta({ txid, plan, payer, net, at });
  console.log(`venta: ${real} · ${net} · ${payer}`);
}

/** Devenga la comisión de una venta ya registrada. Lo comparten `atribuir` y `cobrar`. */
function registrarAtribucion(txid, crudo) {
  const registrada = leerJsonl(F_VENTAS).find((candidata) => candidata.txid === txid);
  if (registrada === undefined) {
    fallar('venta_no_registrada', 'el libro no conoce ese TXID; registra la venta antes de atribuirla');
  }

  const revision = validar(crudo);
  if (!revision.ok) fallar('codigo_invalido', revision.motivo);
  const codigo = revision.codigo;

  let referidor = leerJsonl(F_REFERIDORES).find((candidato) => candidato.codigo === codigo);
  if (referidor === undefined) {
    // §8.2: el código que nace en el dispositivo entra al libro en su primera
    // atribución. No gana nada hasta que alguien pague, y sin dirección el
    // dueño no puede pagarlo: nace en prueba y sin alias.
    referidor = {
      codigo,
      alias: '',
      estado: 'prueba',
      origen: 'app',
      modo: 'dias',
      red_pago: 'bep20',
      direccion: '',
      creado: ahora(),
      cambio_direccion: 0,
    };
    anexar(F_REFERIDORES, referidor);
    aviso('alta_automatica', `${codigo} no estaba en el libro; se da de alta en prueba`);
  }

  const eventos = leerEventos();
  if (eventos.some((evento) => evento.tipo === 'devengo' && evento.txid === txid)) {
    fallar('txid_repetido', 'esa venta ya devengó');
  }
  if (eventos.some((evento) => evento.tipo === 'devengo' && evento.payer === registrada.payer)) {
    fallar('payer_repetido', 'ese pagador ya generó comisión: una por persona y para siempre');
  }

  const saldo = reconstruir(eventos).get(codigo) ?? saldoVacio(codigo);
  const decision = calcularDevengo({
    referidor,
    saldo,
    plan: registrada.plan,
    eventos,
    ts: ahora(),
  });
  if (!decision.ok) fallar(decision.motivo);

  const evento = {
    id: idDe(txid),
    ts: ahora(),
    tipo: 'devengo',
    codigo,
    txid,
    payer: registrada.payer,
    red: registrada.net,
    plan: registrada.plan,
    moneda: decision.moneda,
    ...(decision.moneda === 'dias' ? { dias: decision.dias } : { usdt: decision.usdt }),
  };

  anexar(F_EVENTOS, evento);
  const { total } = recalcular();

  return { codigo, decision, total };
}

function atribuir() {
  const [txid, crudo] = pos.slice(1);
  if (txid === undefined || crudo === undefined) fallar('uso', 'atribuir <txid> <codigo>');

  const { codigo, decision, total } = registrarAtribucion(txid, crudo);
  const premio = decision.moneda === 'dias' ? `${decision.dias} días` : formatearUsdt(decision.usdt);
  console.log(`devengo: ${premio} → ${codigo}`);
  console.log(`pasivo: ${total.pasivo} USDT`);
}

/**
 * Cobra un comprobante pegado por el comprador: registra la venta y, si trae
 * código, devenga en el mismo paso. Cuatro comandos a mano son cuatro formas de
 * atribuirle la venta al código equivocado.
 */
async function cobrar() {
  const [ruta] = pos.slice(1);
  if (ruta === undefined) fallar('uso', 'cobrar <comprobante.txt> [--simular]');
  if (!existsSync(ruta)) fallar('no_existe', ruta);

  const leido = leerComprobante(readFileSync(ruta, 'utf8'));
  if (leido.problema !== undefined) fallar(leido.problema, queFalta(leido.problema));

  const { txid, plan, net, payer, codigo, hwid } = leido;

  if (opcion('simular', false) === true) {
    console.log(`simulado: venta ${plan} · ${net} · ${payer} · ${txid}`);
    if (codigo !== undefined) console.log(`simulado: atribuir a ${codigo}`);
    if (hwid !== undefined) console.log(`simulado: el .lic se emite para el equipo ${hwid}`);
    return;
  }

  const real = await registrarVenta({ txid, plan, payer, net, at: ahora() });
  console.log(`venta: ${real} · ${net} · ${payer}`);

  // Sin código no hay a quién devengar: la compra existe igual.
  if (codigo === undefined) return;

  const { decision, total } = registrarAtribucion(txid, codigo);
  const premio = decision.moneda === 'dias' ? `${decision.dias} días` : formatearUsdt(decision.usdt);
  console.log(`devengo: ${premio} → ${codigo}`);
  console.log(`pasivo: ${total.pasivo} USDT`);
  if (hwid !== undefined) console.log(`equipo: ${hwid} (para el .lic con --ref ${codigo})`);
}

function vestir() {
  const objetivo = pos[1];
  if (objetivo === undefined) fallar('uso', 'vestir <id|codigo>');

  const eventos = leerEventos();
  const pendientes = [...estadosDevengos(eventos).values()].filter(
    (devengo) => devengo.estado === 'pendiente' && (devengo.id === objetivo || devengo.codigo === objetivo),
  );
  if (pendientes.length === 0) fallar('nada_pendiente');

  for (const devengo of pendientes) {
    anexar(F_EVENTOS, { id: idDe(devengo.id, 'vesting'), ts: ahora(), tipo: 'vesting', ref: devengo.id });
  }

  const { total } = recalcular();
  console.log(`vesting: ${pendientes.length} devengo(s) liberados para ${objetivo}`);
  console.log(`pasivo: ${total.pasivo} USDT`);
}

function direccion() {
  const [codigo, valor] = pos.slice(1);
  if (codigo === undefined || valor === undefined) fallar('uso', 'direccion <codigo> <0x…>');

  const referidores = leerJsonl(F_REFERIDORES);
  const referidor = referidores.find((candidato) => candidato.codigo === codigo);
  if (referidor === undefined) fallar('referidor_desconocido');

  if (/^t/i.test(valor)) {
    fallar('red_incorrecta', 'esa dirección es de TRON; el pago es solo BEP-20 (empieza por 0x)');
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(valor)) {
    fallar('direccion_invalida', 'debe ser 0x seguido de 40 caracteres hexadecimales');
  }

  const plano = valor.toLowerCase();
  if (plano === CONTRATO_USDT) {
    fallar('direccion_peligrosa', 'esa es la dirección del contrato de USDT: lo que se envía ahí se quema');
  }
  if (/^0x0+$/.test(plano)) fallar('direccion_peligrosa', 'la dirección cero no es una wallet');

  const mixta = valor !== plano && valor !== `0x${valor.slice(2).toUpperCase()}`;
  if (mixta && !esChecksumValido(valor)) {
    fallar('direccion_invalida', 'el checksum EIP-55 no cuadra: revisa las mayúsculas de la dirección');
  }
  if (mixta) {
    aviso('mayusculas', 'se guarda en minúsculas');
  }

  const anterior = referidor.direccion;
  const cambia = anterior !== '' && anterior !== plano;
  referidor.direccion = plano;
  if (cambia) referidor.cambio_direccion = ahora();
  escribirJsonl(F_REFERIDORES, referidores);

  console.log(`direccion: ${plano}`);
  if (cambia) console.log(`aviso: pagos congelados ${DIAS_CONGELACION / 86400} días por cambio de dirección`);
}

function saldos() {
  const { saldos: mapa, total } = recalcular();

  console.log(
    `pasivo: ${total.pasivo} USDT (pendiente ${total.pendiente_usdt} + disponible ${total.disponible_usdt})`,
  );
  console.log(`pagado: ${total.pagado_usdt} USDT`);
  console.log(
    `días: ${total.pendiente_dias} pendientes · ${total.disponible_dias} disponibles · ${total.aplicado_dias} aplicados`,
  );

  if (mapa.size === 0) {
    console.log('sin devengos todavía');
    return;
  }
  for (const saldo of mapa.values()) {
    console.log(
      `${saldo.codigo} · USDT ${saldo.pendiente_usdt}/${saldo.disponible_usdt}/${saldo.pagado_usdt} · días ${saldo.pendiente_dias}/${saldo.disponible_dias}/${saldo.aplicado_dias}`,
    );
  }
}

function pagar() {
  const simular = opcion('simular', false) === true;
  const lote = String(opcion('lote', new Date().toISOString().slice(0, 10)));
  if (
    lote === '' ||
    lote === '.' ||
    lote === '..' ||
    lote.includes('/') ||
    lote.includes('\\') ||
    lote.includes('..')
  ) {
    fallar('lote_invalido', lote);
  }

  const eventos = leerEventos();
  const estados = estadosDevengos(eventos);
  const referidores = leerJsonl(F_REFERIDORES);
  const lineas = [];

  for (const saldo of reconstruir(eventos).values()) {
    if (!alcanzaUmbral(saldo.disponible_usdt)) continue;

    const referidor = referidores.find((candidato) => candidato.codigo === saldo.codigo);
    const permiso = puedePagar(referidor, ahora());
    if (!permiso.ok) {
      if (permiso.codigo === 'sin_direccion') {
        aviso('sin_direccion', `${saldo.codigo} no tiene dirección de cobro; no se paga`);
      } else if (permiso.codigo === 'datos_invalidos') {
        aviso('datos_invalidos', `${saldo.codigo}: cambio_direccion inválido; no se paga hasta revisar el libro`);
      } else {
        aviso(
          'direccion_congelada',
          `${saldo.codigo}: espera ${DIAS_CONGELACION / 86400} días desde el cambio de dirección`,
        );
      }
      continue;
    }

    const consume = [...estados.values()].filter(
      (devengo) => devengo.codigo === saldo.codigo && devengo.moneda === 'usdt' && devengo.estado === 'disponible',
    );
    const usdt = consume.reduce((suma, devengo) => suma + devengo.cantidad, 0);
    if (!alcanzaUmbral(usdt)) continue;

    lineas.push({
      codigo: saldo.codigo,
      usdt,
      direccion: referidor.direccion,
      consume: consume.map((devengo) => devengo.id),
      lote,
      red: 'bep20',
    });
  }

  if (lineas.length === 0) {
    console.log(`nada que pagar: ningún saldo disponible llega a ${UMBRAL_USDT} USDT`);
    return;
  }

  if (simular) {
    for (const linea of lineas) console.log(`simulado: ${linea.codigo} ${formatearUsdt(linea.usdt)} → ${linea.direccion}`);
    return;
  }

  const ruta = join(D_PAGOS, `${lote}.jsonl`);
  escribirJsonl(ruta, lineas);
  console.log(`lote: ${ruta}`);
  for (const linea of lineas) console.log(`${linea.codigo}: ${formatearUsdt(linea.usdt)} → ${linea.direccion}`);
  console.log('tras enviar, confirma con: referidos.mjs confirmar-pago <codigo> --txid <txid>');
}

async function confirmarPago() {
  const codigo = pos[1];
  const txid = opcion('txid');
  if (codigo === undefined || txid === undefined || txid === true) {
    fallar('uso', 'confirmar-pago <codigo> --txid <txid_salida>');
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(txid))) {
    fallar('txid_invalido', 'un TXID de salida BEP-20 no tiene ese formato');
  }

  const eventos = leerEventos();
  const disponibles = [...estadosDevengos(eventos).values()].filter(
    (devengo) => devengo.codigo === codigo && devengo.moneda === 'usdt' && devengo.estado === 'disponible',
  );
  if (disponibles.length === 0) fallar('nada_disponible');

  const usdt = disponibles.reduce((suma, devengo) => suma + devengo.cantidad, 0);
  if (!alcanzaUmbral(usdt)) fallar('bajo_umbral', `solo ${usdt} USDT disponibles`);

  const referidor = leerJsonl(F_REFERIDORES).find((candidato) => candidato.codigo === codigo);
  const permiso = puedePagar(referidor, ahora());
  if (!permiso.ok) {
    if (permiso.codigo === 'sin_direccion') {
      fallar('sin_direccion', `${codigo} no tiene dirección de cobro; no se paga`);
    }
    if (permiso.codigo === 'datos_invalidos') {
      fallar('datos_invalidos', `${codigo}: cambio_direccion inválido; no se paga hasta revisar el libro`);
    }
    fallar(
      'direccion_congelada',
      `${codigo}: espera ${DIAS_CONGELACION / 86400} días desde el cambio de dirección`,
    );
  }

  // N-001: el único control era el formato del hash, así que un TXID
  // inventado (o el de otro pago) cerraba el pasivo sin que saliera un USDT.
  // Se comprueba en cadena el destino y el monto contra la salida, y se
  // rechaza reutilizar una salida ya anotada en el libro.
  const hash = normalizarTxid('bep20', String(txid));
  const repetido = eventos.find(
    (evento) => evento.tipo === 'pago' && normalizarTxid('bep20', evento.txid_salida) === hash,
  );
  if (repetido !== undefined) {
    fallar('txid_salida_repetido', `${hash} ya cerró el pasivo de ${repetido.codigo}`);
  }

  const unidades = aUnidadesMinimas(usdt);
  let verificado;
  try {
    verificado = await verificarBep20(hash, unidades, { direccion: referidor.direccion });
  } catch (error) {
    fallar('txid_salida_mal', error instanceof Error ? error.message : String(error));
  }
  if (verificado.amount < unidades) {
    fallar('txid_salida_monto', `${hash} movió ${verificado.amount}, no llega a ${unidades} unidades`);
  }
  if (verificado.amount > unidades) {
    aviso('txid_salida_excedente', `${hash} movió ${verificado.amount}, más que ${unidades} unidades`);
  }

  // La comprobación del hash y el anexo van bajo el mismo lock que las
  // ventas: dos `confirmar-pago` simultáneos no pueden cerrar el pasivo dos
  // veces, ni siquiera con hashes distintos para el mismo código.
  let usadoPor = null;
  conLockDelLibro(() => {
    const libro = leerEventos();
    const previo = libro.find(
      (evento) => evento.tipo === 'pago' && normalizarTxid('bep20', evento.txid_salida) === hash,
    );
    if (previo !== undefined) {
      usadoPor = previo.codigo;
      return;
    }
    const disponiblesAhora = [...estadosDevengos(libro).values()].filter(
      (devengo) => devengo.codigo === codigo && devengo.moneda === 'usdt' && devengo.estado === 'disponible',
    );
    if (disponiblesAhora.length === 0) {
      usadoPor = 'nada_disponible';
      return;
    }
    anexar(F_EVENTOS, {
      id: idDe(hash, codigo),
      ts: ahora(),
      tipo: 'pago',
      codigo,
      usdt,
      consume: disponiblesAhora.map((devengo) => devengo.id),
      txid_salida: hash,
      lote: String(opcion('lote', 'manual')),
      red: 'bep20',
    });
  });
  if (usadoPor === 'nada_disponible') fallar('nada_disponible');
  if (usadoPor !== null) {
    fallar('txid_salida_repetido', `${hash} ya cerró el pasivo de ${usadoPor}`);
  }

  const { total } = recalcular();
  console.log(`pago: ${formatearUsdt(usdt)} → ${codigo}`);
  console.log(`pasivo: ${total.pasivo} USDT`);
}

/**
 * Aplica días ganados a un pedido. Consume los devengos disponibles del más
 * antiguo al más nuevo y permite gastos parciales (un devengo de 30 en tres
 * compras de 9), que es lo que el saldo real necesita.
 */
function aplicar() {
  const [codigo, diasTexto, pid] = pos.slice(1);
  if (codigo === undefined || diasTexto === undefined || pid === undefined) {
    fallar('uso', 'aplicar <codigo> <dias> <pid>');
  }
  const dias = Number(diasTexto);
  if (!Number.isInteger(dias) || dias <= 0) fallar('dias_invalidos', 'los días deben ser un entero positivo');

  const eventos = leerEventos();
  if (eventos.some((evento) => evento.tipo === 'aplicado' && evento.pid === pid)) {
    fallar('pid_repetido', `el pedido ${pid} ya consumió días`);
  }

  const disponibles = [...estadosDevengos(eventos).values()]
    .filter((devengo) => devengo.codigo === codigo && devengo.moneda === 'dias' && devengo.estado === 'disponible')
    .sort((a, b) => a.ts - b.ts);

  const libre = disponibles.reduce((suma, devengo) => suma + (devengo.cantidad - devengo.usado), 0);
  if (libre < dias) fallar('sin_dias_disponibles', `hay ${libre} días disponibles`);

  let resto = dias;
  for (const devengo of disponibles) {
    if (resto === 0) break;
    const toma = Math.min(resto, devengo.cantidad - devengo.usado);
    if (toma === 0) continue;
    anexar(F_EVENTOS, {
      id: idDe(pid, devengo.id),
      ts: ahora(),
      tipo: 'aplicado',
      codigo,
      pid,
      dias: toma,
      ref: devengo.id,
    });
    resto -= toma;
  }

  recalcular();
  console.log(`aplicado: ${dias} días de ${codigo} al pedido ${pid}`);
}

/** Revisa los invariantes del libro, y con `--lics` la firma de cada `.lic`. */
async function auditar() {
  let eventos = [];
  let problemas = [];
  try {
    eventos = leerJsonl(F_EVENTOS);
    problemas = auditarLibro({
      referidores: leerJsonl(F_REFERIDORES),
      ventas: leerJsonl(F_VENTAS),
      eventos,
    }).map((problema) => `${problema.codigo}: ${problema.detalle}`);
  } catch (error) {
    problemas = [`auditoria_error: ${error instanceof Error ? error.message : error}`];
  }

  if (opcion('lics', false) === true) {
    for (const nombre of existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.lic')) : []) {
      try {
        await verifyToken(readFileSync(join(DIR, nombre), 'utf8').trim(), { now: ahora() });
      } catch (error) {
        const motivo = error?.code;
        // Que una licencia haya vencido o sea de otro equipo no es un problema
        // de integridad del libro: aquí solo interesa formato, firma y contenido.
        if (motivo === 'VENCIDO' || motivo === 'NO_VIGENTE' || motivo === 'EQUIPO') continue;
        problemas.push(`lic_invalido: ${nombre} — ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  if (problemas.length === 0) {
    console.log(`libro limpio (${eventos.length} eventos)`);
    return;
  }
  for (const problema of problemas) console.log(`  ${problema}`);
  fallar('auditoria_con_problemas', `${problemas.length} hallazgo(s)`);
}

/** Snapshot firmado de un referidor: lo puede verificar cualquiera. */
function snapshot() {
  const codigo = pos[1];
  if (codigo === undefined) fallar('uso', 'snapshot <codigo> [--salida x.klrsnap]');

  const referidores = leerJsonl(F_REFERIDORES);
  if (!referidores.some((referidor) => referidor.codigo === codigo)) {
    fallar('referidor_desconocido');
  }

  const contenido = snapshotDe(codigo, leerEventos(), ahora());
  const ruta = String(opcion('clave', join(RAIZ, 'licencias', 'privada.jwk')));
  if (!existsSync(ruta)) fallar('sin_clave', `no existe ${ruta}`);

  const privada = createPrivateKey({ key: JSON.parse(readFileSync(ruta, 'utf8')), format: 'jwk' });
  const bytes = Buffer.from(canonicalJson(contenido), 'utf8');
  const firma = sign('sha256', bytes, { key: privada, dsaEncoding: 'ieee-p1363' });
  const archivo = `KLRSNP1.${toBase64Url(bytes)}.${toBase64Url(firma)}`;

  const salida = validarSalida(String(opcion('salida', join(DIR, `snapshot-${codigo}.klrsnap`))));
  mkdirSync(dirname(salida), { recursive: true });
  writeFileSync(salida, `${archivo}\n`);

  console.log(`snapshot: ${salida}`);
  console.log(`  ${codigo} · ${contenido.eventos.length} eventos · pagado ${contenido.saldo.pagado_usdt} USDT`);
}

/** Comprueba firma y saldo de un snapshot, sin creerse lo que dice el archivo. */
function verificarSnapshotCli() {
  const [archivo] = pos.slice(1);
  if (archivo === undefined) fallar('uso', 'verificar-snapshot <archivo>');

  const texto = readFileSync(archivo, 'utf8').trim();
  const partes = texto.split('.');
  if (partes.length !== 3 || partes[0] !== 'KLRSNP1') fallar('formato', 'no es un snapshot KLRSNP1');

  let bytes;
  let firma;
  try {
    bytes = Buffer.from(fromBase64Url(partes[1]));
    firma = Buffer.from(fromBase64Url(partes[2]));
  } catch {
    fallar('formato', 'base64url inválido');
  }

  const publicaRaw = opcion('publica', join(RAIZ, 'licencias', 'publica.jwk'));
  const publicaRuta = publicaRaw === true ? join(RAIZ, 'licencias', 'publica.jwk') : String(publicaRaw);
  const publica = createPublicKey({
    key: JSON.parse(readFileSync(publicaRuta, 'utf8')),
    format: 'jwk',
  });

  const firmaOk = verify('sha256', bytes, { key: publica, dsaEncoding: 'ieee-p1363' }, firma);
  if (!firmaOk) fallar('firma', 'la firma no corresponde al contenido');

  const contenido = JSON.parse(bytes.toString('utf8'));
  const revision = verificarSnapshot(contenido);
  if (!revision.ok) fallar('snapshot_incoherente', revision.motivo);

  console.log(`snapshot válido: ${contenido.codigo}`);
  console.log(`  disponible ${contenido.saldo.disponible_usdt} USDT · pagado ${contenido.saldo.pagado_usdt} USDT`);
}

/** Respaldo cifrado con AES-256-GCM y clave derivada con scrypt. */
function respaldar() {
  const clave = String(opcion('clave', process.env.KLR_CLAVE ?? ''));
  if (clave.length < 12) fallar('clave_corta', 'usa --clave o KLR_CLAVE con al menos 12 caracteres');

  const piezas = {};
  for (const nombre of PIEZAS_RESPALDO) {
    const ruta = join(DIR, nombre);
    piezas[nombre] = existsSync(ruta) ? readFileSync(ruta, 'utf8') : '';
  }
  if (existsSync(D_PAGOS)) {
    for (const archivo of readdirSync(D_PAGOS).filter((nombre) => nombre.endsWith('.jsonl')).sort()) {
      const nombre = `pagos/${archivo}`;
      if (!esPiezaDePago(nombre)) continue;
      piezas[nombre] = readFileSync(join(D_PAGOS, archivo), 'utf8');
    }
  }

  const claro = JSON.stringify({ v: 1, creado: ahora(), piezas });
  const sal = randomBytes(16);
  const iv = randomBytes(12);
  const llave = scryptSync(clave, sal, 32);
  const cifrador = createCipheriv('aes-256-gcm', llave, iv);
  const cifrado = Buffer.concat([cifrador.update(claro, 'utf8'), cifrador.final()]);

  const archivo = `KLRB1.${toBase64Url(sal)}.${toBase64Url(iv)}.${toBase64Url(Buffer.concat([cifrado, cifrador.getAuthTag()]))}`;
  const salida = validarSalida(String(opcion('salida', join(DIR, `respaldo-${new Date().toISOString().slice(0, 10)}.klr`))));
  writeFileSync(salida, `${archivo}\n`);
  console.log(`respaldo: ${salida}`);
  console.log(`  ${Object.keys(piezas).length} piezas · ${clave.length} caracteres de clave (no se guarda)`);
}

function restaurar() {
  const [archivo] = pos.slice(1);
  if (archivo === undefined) fallar('uso', 'restaurar <archivo.klr> --clave <texto>');

  const clave = String(opcion('clave', process.env.KLR_CLAVE ?? ''));
  if (clave === '') fallar('clave_corta', 'indica --clave o KLR_CLAVE');

  const partes = readFileSync(archivo, 'utf8').trim().split('.');
  if (partes.length !== 4 || partes[0] !== 'KLRB1') fallar('formato', 'no es un respaldo KLRB1');

  let contenido;
  try {
    const sal = Buffer.from(fromBase64Url(partes[1]));
    const iv = Buffer.from(fromBase64Url(partes[2]));
    const cuerpo = Buffer.from(fromBase64Url(partes[3]));
    const tag = cuerpo.subarray(cuerpo.length - 16);
    const cifrado = cuerpo.subarray(0, cuerpo.length - 16);
    const llave = scryptSync(clave, sal, 32);
    const descifrador = createDecipheriv('aes-256-gcm', llave, iv);
    descifrador.setAuthTag(tag);
    const claro = Buffer.concat([descifrador.update(cifrado), descifrador.final()]);
    contenido = JSON.parse(claro.toString('utf8'));
  } catch {
    fallar('clave_incorrecta', 'el respaldo no se pudo abrir con esa clave');
  }

  if (contenido?.v !== 1 || typeof contenido.piezas !== 'object' || Array.isArray(contenido.piezas)) {
    fallar('formato', 'respaldo incompleto');
  }

  const nombres = Object.keys(contenido.piezas);
  for (const nombre of nombres) {
    if (!esPiezaDeRespaldo(nombre)) fallar('pieza_desconocida', `${nombre} no es una pieza del libro`);
    if (typeof contenido.piezas[nombre] !== 'string') fallar('pieza_invalida', `${nombre} no contiene texto`);
  }

  const forzar = opcion('forzar', false) === true;
  const escribir = (nombre) => {
    const raiz = resolve(DIR);
    const destino = resolve(raiz, nombre);
    const relativo = relative(raiz, destino);
    if (relativo.startsWith('..') || isAbsolute(relativo)) {
      fallar('pieza_desconocida', `${nombre} queda fuera de ${DIR}`);
    }
    if (existsSync(destino) && !forzar) fallar('ya_existe', `${destino}; usa --forzar para sobrescribir`);
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, contenido.piezas[nombre]);
  };

  mkdirSync(DIR, { recursive: true });
  for (const nombre of nombres) escribir(nombre);
  console.log(`restaurado: ${nombres.join(', ')}`);
}

function ayuda() {
  return readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0];
}

switch (comando) {
  case 'crear':
    crear();
    break;
  case 'venta':
    await venta();
    break;
  case 'atribuir':
    atribuir();
    break;
  case 'cobrar':
    await cobrar();
    break;
  case 'vestir':
    vestir();
    break;
  case 'direccion':
    direccion();
    break;
  case 'saldos':
    saldos();
    break;
  case 'pagar':
    pagar();
    break;
  case 'confirmar-pago':
    await confirmarPago();
    break;
  case 'aplicar':
    aplicar();
    break;
  case 'auditar':
    await auditar();
    break;
  case 'snapshot':
    snapshot();
    break;
  case 'verificar-snapshot':
    verificarSnapshotCli();
    break;
  case 'respaldar':
    respaldar();
    break;
  case 'restaurar':
    restaurar();
    break;
  case undefined:
  case '--ayuda':
  case '-h':
    console.log(ayuda());
    process.exit(comando === undefined ? 1 : 0);
    break;
  default:
    fallar('comando_desconocido', comando);
}

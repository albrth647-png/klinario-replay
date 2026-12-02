import { createCipheriv, generateKeyPairSync, randomBytes, scryptSync } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, beforeEach, describe, expect, test } from 'vitest';

import { toBase64Url } from '../src/license/base64url.ts';
import { generar } from '../src/referidos/codigo.ts';

const GUION = join(process.cwd(), 'tools', 'referidos.mjs');
const BASE = mkdtempSync(join(tmpdir(), 'klr-ref-'));
let dir = '';

afterAll(() => rmSync(BASE, { recursive: true, force: true }));

beforeEach(() => {
  dir = mkdtempSync(join(BASE, 'caso-'));
});

const CADENA_FALSA = pathToFileURL(join(process.cwd(), 'tests', 'ayuda', 'cadena-falsa.mjs')).href;

/**
 * El libro verifica cada venta en la cadena (F-001), así que el proceso hijo
 * carga un nodo BSC falso: las pruebas siguen sin depender de internet.
 */
function cli(args: string[], extra: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [GUION, ...args, '--dir', dir], {
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: `--import ${CADENA_FALSA}`, ...extra },
  });
  return { codigo: r.status ?? -1, salida: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

/** Igual que `cli`, pero sin bloquear: sirve para lanzar dos a la vez. */
function cliAsync(args: string[], extra: Record<string, string> = {}) {
  return new Promise<{ codigo: number; salida: string }>((resolver) => {
    const hijo = spawn(process.execPath, [GUION, ...args, '--dir', dir], {
      env: { ...process.env, NODE_OPTIONS: `--import ${CADENA_FALSA}`, ...extra },
    });
    let salida = '';
    hijo.stdout.on('data', (trozo) => (salida += trozo));
    hijo.stderr.on('data', (trozo) => (salida += trozo));
    hijo.on('close', (codigo) => resolver({ codigo: codigo ?? -1, salida }));
  });
}

/** El mismo CLI sin nodo falso: lo que ve el dueño cuando no hay red. */
function cliSinRed(args: string[]) {
  const entorno = { ...process.env };
  delete entorno.NODE_OPTIONS;
  const r = spawnSync(process.execPath, [GUION, ...args, '--dir', dir], { encoding: 'utf8', env: entorno });
  return { codigo: r.status ?? -1, salida: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function lineas(fichero: string): string[] {
  const ruta = join(dir, fichero);
  if (!existsSync(ruta)) return [];
  return readFileSync(ruta, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '');
}

const TX1 = `0x${'a'.repeat(64)}`;
const TX2 = `0x${'b'.repeat(64)}`;
const TXPAGO = `0x${'c'.repeat(64)}`;
const PAYER1 = `0x${'1'.repeat(40)}`;
const PAYER2 = `0x${'2'.repeat(40)}`;
const DIRECCION = `0x${'d'.repeat(40)}`;

function alta(modo: 'dias' | 'usdt' = 'usdt'): string {
  const r = cli(['crear', 'pedro', '--estado', 'pago', '--modo', modo]);
  expect(r.codigo).toBe(0);
  const m = r.salida.match(/KL-[0-9A-Z]{6}-[0-9A-Z]/);
  expect(m).not.toBeNull();
  return m?.[0] as string;
}

function respaldoCon(piezas: Record<string, unknown>): string {
  const claro = JSON.stringify({ v: 1, creado: 1_800_000_000, piezas });
  const sal = randomBytes(16);
  const iv = randomBytes(12);
  const llave = scryptSync('clave-de-prueba-larga', sal, 32);
  const cifrador = createCipheriv('aes-256-gcm', llave, iv);
  const cifrado = Buffer.concat([cifrador.update(claro, 'utf8'), cifrador.final()]);
  return `KLRB1.${toBase64Url(sal)}.${toBase64Url(iv)}.${toBase64Url(Buffer.concat([cifrado, cifrador.getAuthTag()]))}\n`;
}

// Cada prueba arranca el CLI varias veces (~0,5 s por proceso): con la máquina
// cargada, el límite por defecto de 10 s se queda corto.
describe('CLI de referidos', { timeout: 60_000 }, () => {
  test('flujo completo: alta, dos ventas, vesting, lote y pago', () => {
    const codigo = alta();
    expect(cli(['venta', TX1, '3m', PAYER1]).codigo).toBe(0);
    expect(cli(['venta', TX2, '3m', PAYER2]).codigo).toBe(0);
    expect(cli(['atribuir', TX1, codigo]).codigo).toBe(0);
    expect(cli(['atribuir', TX2, codigo]).codigo).toBe(0);

    const devengos = lineas('eventos.jsonl').map((l) => JSON.parse(l));
    expect(devengos).toHaveLength(2);
    expect(devengos[0]).toMatchObject({ tipo: 'devengo', moneda: 'usdt', usdt: 6, plan: '3m', codigo });

    expect(cli(['direccion', codigo, DIRECCION]).codigo).toBe(0);
    expect(cli(['vestir', codigo]).codigo).toBe(0);

    const saldos = JSON.parse(readFileSync(join(dir, 'saldos.json'), 'utf8'));
    expect(saldos.saldos[codigo].disponible_usdt).toBe(12);

    const r = cli(['pagar']);
    expect(r.codigo).toBe(0);
    const pagos = readdirSync(join(dir, 'pagos'));
    expect(pagos).toHaveLength(1);
    const lote = JSON.parse(readFileSync(join(dir, 'pagos', pagos[0] as string), 'utf8').trim());
    expect(lote).toMatchObject({ codigo, usdt: 12, direccion: DIRECCION });
    expect(lote.consume).toHaveLength(2);

    expect(cli(['confirmar-pago', codigo, '--txid', TXPAGO]).codigo).toBe(0);
    const final = JSON.parse(readFileSync(join(dir, 'saldos.json'), 'utf8'));
    expect(final.saldos[codigo].pagado_usdt).toBe(12);
    expect(final.pasivo).toBe(0);
  });

  test('no se devenga dos veces por el mismo txid', () => {
    const codigo = alta();
    cli(['venta', TX1, '1m', PAYER1]);
    expect(cli(['atribuir', TX1, codigo]).codigo).toBe(0);
    const repetido = cli(['atribuir', TX1, codigo]);
    expect(repetido.codigo).not.toBe(0);
    expect(lineas('eventos.jsonl')).toHaveLength(1);
  });

  test('no se devenga sobre una venta que el libro no conoce', () => {
    const codigo = alta();
    const r = cli(['atribuir', TX1, codigo]);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('venta_no_registrada');
    expect(lineas('eventos.jsonl')).toHaveLength(0);
  });

  test('un payer solo genera comision una vez, aunque cambie el txid', () => {
    const codigo = alta();
    cli(['venta', TX1, '3m', PAYER1]);
    cli(['venta', TX2, '3m', PAYER1]);
    expect(cli(['atribuir', TX1, codigo]).codigo).toBe(0);
    const segundo = cli(['atribuir', TX2, codigo]);
    expect(segundo.codigo).not.toBe(0);
    expect(segundo.salida).toContain('payer_repetido');
    expect(lineas('eventos.jsonl')).toHaveLength(1);
  });

  test('un codigo con el checksum roto se rechaza', () => {
    cli(['venta', TX1, '3m', PAYER1]);
    const r = cli(['atribuir', TX1, 'KL-AAAAAA-Z']);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('codigo_invalido');
  });

  test('el dueño da de alta el codigo del usuario gratis y decide su modo', () => {
    const codigo = generar();
    const r = cli(['crear', 'ana', '--estado', 'prueba', '--modo', 'usdt', '--codigo', codigo]);
    expect(r.codigo).toBe(0);
    expect(r.salida).toContain(codigo);

    const altas = lineas('referidores.jsonl').map((l) => JSON.parse(l));
    expect(altas).toHaveLength(1);
    expect(altas[0]).toMatchObject({ codigo, estado: 'prueba', modo: 'usdt', origen: 'cli' });

    // El mismo código no se da de alta dos veces.
    expect(cli(['crear', 'ana', '--estado', 'prueba', '--modo', 'usdt', '--codigo', codigo]).codigo).not.toBe(0);
  });

  test('un usuario gratis acumula comisiones en USDT de sus referidos que pagan', () => {
    const codigo = generar();
    expect(cli(['crear', 'ana', '--estado', 'prueba', '--modo', 'usdt', '--codigo', codigo]).codigo).toBe(0);
    expect(cli(['venta', TX1, '12m', PAYER1]).codigo).toBe(0);
    expect(cli(['atribuir', TX1, codigo]).codigo).toBe(0);

    const devengo = JSON.parse(lineas('eventos.jsonl')[0] as string);
    expect(devengo).toMatchObject({ tipo: 'devengo', codigo, moneda: 'usdt', usdt: 16 });

    // Con 16 USDT, vesting y una dirección, el dueño ya puede pagarle.
    expect(cli(['vestir', codigo]).codigo).toBe(0);
    expect(cli(['direccion', codigo, `0x${'d'.repeat(40)}`]).codigo).toBe(0);
    expect(cli(['pagar']).codigo).toBe(0);
    const lotes = readdirSync(join(dir, 'pagos'));
    expect(lotes).toHaveLength(1);
    const lote = JSON.parse(readFileSync(join(dir, 'pagos', lotes[0] as string), 'utf8').trim());
    expect(lote).toMatchObject({ codigo, usdt: 16 });
  });

  test('un codigo valido desconocido se da de alta al atribuirlo (§8.2)', () => {
    cli(['venta', TX1, '3m', PAYER1]);
    const nuevo = generar();
    const r = cli(['atribuir', TX1, nuevo]);
    expect(r.codigo).toBe(0);
    expect(r.salida).toContain('alta_automatica');

    const altas = lineas('referidores.jsonl').map((l) => JSON.parse(l));
    expect(altas).toHaveLength(1);
    expect(altas[0]).toMatchObject({
      codigo: nuevo,
      origen: 'app',
      estado: 'prueba',
      modo: 'dias',
      direccion: '',
    });
    // Un referidor en prueba gana días, nunca USDT.
    expect(lineas('eventos.jsonl')).toHaveLength(1);
    expect(JSON.parse(lineas('eventos.jsonl')[0] as string)).toMatchObject({
      tipo: 'devengo',
      codigo: nuevo,
      moneda: 'dias',
    });
  });

  test('rechaza direcciones de otra red y el contrato del token', () => {
    const codigo = alta();
    expect(cli(['direccion', codigo, `T${'a'.repeat(39)}`]).codigo).not.toBe(0);
    expect(cli(['direccion', codigo, '0x55d398326f99059fF775485246999027B3197955']).codigo).not.toBe(0);
    expect(cli(['direccion', codigo, DIRECCION]).codigo).toBe(0);
  });

  test('saldos imprime el pasivo en la primera linea', () => {
    const codigo = alta();
    cli(['venta', TX1, '3m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    const r = cli(['saldos']);
    expect(r.codigo).toBe(0);
    expect(r.salida.split('\n')[0]).toMatch(/pasivo/i);
  });

  test('aplicar gasta dias disponibles, admite parciales y no repite pedido', () => {
    const codigo = alta('dias');
    cli(['venta', TX1, '3m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    cli(['vestir', codigo]);

    expect(cli(['aplicar', codigo, '20', 'klr-1']).codigo).toBe(0);
    const saldo = JSON.parse(readFileSync(join(dir, 'saldos.json'), 'utf8')).saldos[codigo];
    expect(saldo.disponible_dias).toBe(10);
    expect(saldo.aplicado_dias).toBe(20);

    const excede = cli(['aplicar', codigo, '20', 'klr-2']);
    expect(excede.codigo).not.toBe(0);
    expect(excede.salida).toContain('sin_dias_disponibles');

    const repetido = cli(['aplicar', codigo, '5', 'klr-1']);
    expect(repetido.codigo).not.toBe(0);
    expect(repetido.salida).toContain('pid_repetido');
  });

  test('auditar deja limpio un libro que se construyo con el propio CLI', () => {
    const codigo = alta('dias');
    cli(['venta', TX1, '3m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    cli(['vestir', codigo]);
    cli(['aplicar', codigo, '20', 'klr-1']);

    const r = cli(['auditar']);
    expect(r.codigo).toBe(0);
    expect(r.salida).toContain('libro limpio');
  });

  test('respaldar y restaurar devuelven las piezas intactas', () => {
    const codigo = alta();
    cli(['venta', TX1, '3m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    mkdirSync(join(dir, 'pagos'), { recursive: true });
    const lote = '{"codigo":"KL-BXV1YM-N","usdt":12}\n';
    writeFileSync(join(dir, 'pagos', '2026-11-29.jsonl'), lote);

    const respaldo = join(dir, 'respaldo.klr');
    expect(cli(['respaldar', '--clave', 'clave-de-prueba-larga', '--salida', respaldo]).codigo).toBe(0);
    expect(existsSync(respaldo)).toBe(true);

    const destino = mkdtempSync(join(BASE, 'restaurado-'));
    const r = spawnSync(
      process.execPath,
      [GUION, 'restaurar', respaldo, '--clave', 'clave-de-prueba-larga', '--dir', destino],
      { encoding: 'utf8' },
    );
    expect(r.status).toBe(0);
    expect(readFileSync(join(destino, 'eventos.jsonl'), 'utf8')).toBe(
      readFileSync(join(dir, 'eventos.jsonl'), 'utf8'),
    );
    expect(readFileSync(join(destino, 'pagos', '2026-11-29.jsonl'), 'utf8')).toBe(lote);

    const mala = spawnSync(process.execPath, [GUION, 'restaurar', respaldo, '--clave', 'otra-clave-larga', '--dir', destino], {
      encoding: 'utf8',
    });
    expect(mala.status).not.toBe(0);
    expect(`${mala.stdout}${mala.stderr}`).toContain('clave_incorrecta');
  });

  test('restaurar rechaza una pieza fuera de la lista blanca', () => {
    const destino = mkdtempSync(join(BASE, 'restaurado-'));
    const sub = join(destino, 'sub');
    mkdirSync(sub, { recursive: true });
    const respaldo = join(destino, 'malicioso.klr');
    writeFileSync(respaldo, respaldoCon({ '../escaped.txt': 'pwned' }));

    const r = spawnSync(
      process.execPath,
      [GUION, 'restaurar', respaldo, '--clave', 'clave-de-prueba-larga', '--dir', sub],
      { encoding: 'utf8' },
    );

    expect(r.status).not.toBe(0);
    expect(`${r.stdout}${r.stderr}`).toContain('pieza_desconocida');
    expect(existsSync(join(destino, 'escaped.txt'))).toBe(false);
  });

  test('restaurar rechaza un lote de pago con traversal', () => {
    const destino = mkdtempSync(join(BASE, 'restaurado-'));
    const sub = join(destino, 'sub');
    mkdirSync(sub, { recursive: true });
    const respaldo = join(destino, 'malicioso.klr');
    writeFileSync(respaldo, respaldoCon({ 'pagos/../escaped.jsonl': 'pwned' }));

    const r = spawnSync(
      process.execPath,
      [GUION, 'restaurar', respaldo, '--clave', 'clave-de-prueba-larga', '--dir', sub],
      { encoding: 'utf8' },
    );

    expect(r.status).not.toBe(0);
    expect(`${r.stdout}${r.stderr}`).toContain('pieza_desconocida');
    expect(existsSync(join(destino, 'escaped.jsonl'))).toBe(false);
  });

  test('restaurar rechaza una pieza que no es texto', () => {
    const destino = mkdtempSync(join(BASE, 'restaurado-'));
    const respaldo = join(destino, 'malicioso.klr');
    writeFileSync(respaldo, respaldoCon({ 'eventos.jsonl': { no: 'texto' } }));

    const r = spawnSync(
      process.execPath,
      [GUION, 'restaurar', respaldo, '--clave', 'clave-de-prueba-larga', '--dir', destino],
      { encoding: 'utf8' },
    );

    expect(r.status).not.toBe(0);
    expect(`${r.stdout}${r.stderr}`).toContain('pieza_invalida');
  });

  test('el snapshot firmado verifica, y se rechaza si se toca', () => {
    const codigo = alta('dias');
    cli(['venta', TX1, '3m', PAYER1]);
    cli(['atribuir', TX1, codigo]);

    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const privada = join(dir, 'privada.jwk');
    const publica = join(dir, 'publica.jwk');
    writeFileSync(privada, JSON.stringify(privateKey.export({ format: 'jwk' })));
    writeFileSync(publica, JSON.stringify(publicKey.export({ format: 'jwk' })));

    const archivo = join(dir, 'snapshot.klrsnap');
    expect(cli(['snapshot', codigo, '--clave', privada, '--salida', archivo]).codigo).toBe(0);

    const ok = cli(['verificar-snapshot', archivo, '--publica', publica]);
    expect(ok.codigo).toBe(0);
    expect(ok.salida).toContain('válido');

    // Cambiar un byte del contenido invalida la firma.
    const partes = readFileSync(archivo, 'utf8').trim().split('.');
    const bytes = Buffer.from(partes[1] as string, 'base64url').toString('utf8').replace('KL-', 'KM-');
    const roto = `KLRSNP1.${Buffer.from(bytes).toString('base64url')}.${partes[2]}`;
    writeFileSync(archivo, `${roto}\n`);
    expect(cli(['verificar-snapshot', archivo, '--publica', publica]).codigo).not.toBe(0);
  });

  test('cobrar registra la venta y devenga en un paso', () => {
    const codigo = alta('dias');
    const comprobante = join(dir, 'comp.txt');
    writeFileSync(
      comprobante,
      [
        'Compra de Klinario Replay',
        'Plan: 3 meses (25,47 USDT)',
        'Red: BEP-20',
        `TXID: ${TX1}`,
        `Desde: ${PAYER1}`,
        `Código de referido: ${codigo}`,
        'Equipo: AB12-CD34',
      ].join('\n'),
    );

    const simulado = cli(['cobrar', comprobante, '--simular']);
    expect(simulado.codigo).toBe(0);
    expect(lineas('licencias.jsonl')).toHaveLength(0);

    const real = cli(['cobrar', comprobante]);
    expect(real.codigo).toBe(0);
    expect(real.salida).toContain('devengo: 30 días');
    expect(lineas('licencias.jsonl')).toHaveLength(1);

    const saldo = JSON.parse(readFileSync(join(dir, 'saldos.json'), 'utf8')).saldos[codigo];
    expect(saldo.pendiente_dias).toBe(30);

    // El mismo comprobante no se puede cobrar dos veces.
    expect(cli(['cobrar', comprobante]).codigo).not.toBe(0);
  });

  test('cobrar sin código deja la venta registrada y no inventa referidor', () => {
    const comprobante = join(dir, 'sin-ref.txt');
    writeFileSync(
      comprobante,
      ['Plan: 1m', 'Red: BEP-20', `TXID: ${TX2}`, `Desde: ${PAYER2}`, 'Código de referido: ninguno'].join('\n'),
    );

    const r = cli(['cobrar', comprobante]);
    expect(r.codigo).toBe(0);
    expect(lineas('licencias.jsonl')).toHaveLength(1);
    expect(lineas('eventos.jsonl')).toHaveLength(0);
    expect(lineas('referidores.jsonl')).toHaveLength(0);
  });

  test('una venta no se anota si el pago no se puede comprobar en la cadena', () => {
    const r = cliSinRed(['venta', TX1, '3m', PAYER1]);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('pago_no_verificado');
    expect(lineas('licencias.jsonl')).toHaveLength(0);
  });

  test('cobrar un comprobante con TXID inventado no deja venta ni devengo', () => {
    const codigo = alta('dias');
    const comprobante = join(dir, 'falso.txt');
    writeFileSync(
      comprobante,
      [
        'Plan: 3 meses',
        'Red: BEP-20',
        `TXID: ${TX1}`,
        `Desde: ${PAYER1}`,
        `Código de referido: ${codigo}`,
      ].join('\n'),
    );

    const r = cliSinRed(['cobrar', comprobante]);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('pago_no_verificado');
    expect(lineas('licencias.jsonl')).toHaveLength(0);
    expect(lineas('eventos.jsonl')).toHaveLength(0);
  });

  test('cuando la cadena confirma el pago, la venta se anota', () => {
    const r = cli(['venta', TX1, '3m', PAYER1]);
    expect(r.codigo).toBe(0);
    const venta = JSON.parse(lineas('licencias.jsonl')[0] as string);
    expect(venta).toMatchObject({ txid: TX1, plan: '3m', net: 'bep20' });
  });

  test('cobrar dice qué falta si el comprobante viene mocho', () => {
    const comprobante = join(dir, 'mocho.txt');
    writeFileSync(comprobante, 'Plan: 3 meses\nRed: BEP-20');

    const r = cli(['cobrar', comprobante]);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('sin_txid');
    expect(lineas('licencias.jsonl')).toHaveLength(0);
  });

  test('pagar no genera lote por debajo de 10 USDT', () => {
    const codigo = alta();
    cli(['venta', TX1, '1m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    cli(['direccion', codigo, DIRECCION]);
    cli(['vestir', codigo]);
    const r = cli(['pagar']);
    expect(r.codigo).toBe(0);
    expect(existsSync(join(dir, 'pagos')) ? readdirSync(join(dir, 'pagos')) : []).toHaveLength(0);
  });

  test('confirmar-pago no paga mientras la dirección está congelada', () => {
    const codigo = alta();
    cli(['venta', TX1, '3m', PAYER1]);
    cli(['venta', TX2, '3m', PAYER2]);
    cli(['atribuir', TX1, codigo]);
    cli(['atribuir', TX2, codigo]);
    expect(cli(['direccion', codigo, DIRECCION]).codigo).toBe(0);
    expect(cli(['vestir', codigo]).codigo).toBe(0);

    const nueva = `0x${'e'.repeat(40)}`;
    expect(cli(['direccion', codigo, nueva]).codigo).toBe(0);

    const lote = cli(['pagar']);
    expect(lote.salida).toContain('direccion_congelada');
    expect(existsSync(join(dir, 'pagos')) ? readdirSync(join(dir, 'pagos')) : []).toHaveLength(0);

    const pago = cli(['confirmar-pago', codigo, '--txid', TXPAGO]);
    expect(pago.codigo).not.toBe(0);
    expect(pago.salida).toContain('direccion_congelada');
    expect(lineas('eventos.jsonl').filter((l) => JSON.parse(l).tipo === 'pago')).toHaveLength(0);

    const refs = lineas('referidores.jsonl').map((l) => JSON.parse(l));
    refs[0].cambio_direccion = Math.floor(Date.now() / 1000) - 31 * 86_400;
    writeFileSync(join(dir, 'referidores.jsonl'), refs.map((r) => JSON.stringify(r)).join('\n') + '\n');

    expect(cli(['confirmar-pago', codigo, '--txid', TXPAGO]).codigo).toBe(0);
    const final = JSON.parse(readFileSync(join(dir, 'saldos.json'), 'utf8'));
    expect(final.saldos[codigo].pagado_usdt).toBe(12);
  });

  test('confirmar-pago no paga sin dirección de cobro', () => {
    const codigo = alta();
    cli(['venta', TX1, '3m', PAYER1]);
    cli(['venta', TX2, '3m', PAYER2]);
    cli(['atribuir', TX1, codigo]);
    cli(['atribuir', TX2, codigo]);
    expect(cli(['vestir', codigo]).codigo).toBe(0);

    const pago = cli(['confirmar-pago', codigo, '--txid', TXPAGO]);
    expect(pago.codigo).not.toBe(0);
    expect(pago.salida).toContain('sin_direccion');
    expect(lineas('eventos.jsonl').filter((l) => JSON.parse(l).tipo === 'pago')).toHaveLength(0);
  });

  test('un pago con consume corrupto no permite un segundo pago', () => {
    const codigo = alta();
    cli(['venta', TX1, '12m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    cli(['direccion', codigo, DIRECCION]);
    cli(['vestir', codigo]);
    expect(cli(['confirmar-pago', codigo, '--txid', TXPAGO]).codigo).toBe(0);

    const eventos = lineas('eventos.jsonl').map((l) => JSON.parse(l));
    const pago = eventos.find((e) => e.tipo === 'pago');
    delete pago.consume;
    writeFileSync(join(dir, 'eventos.jsonl'), eventos.map((e) => JSON.stringify(e)).join('\n') + '\n');

    const saldos = cli(['saldos']);
    expect(saldos.codigo).not.toBe(0);
    expect(saldos.salida).toContain('libro_invalido');

    const lote = cli(['pagar']);
    expect(lote.codigo).not.toBe(0);
    expect(lote.salida).toContain('libro_invalido');

    const segundo = cli(['confirmar-pago', codigo, '--txid', TX2]);
    expect(segundo.codigo).not.toBe(0);
    expect(segundo.salida).toContain('libro_invalido');
    expect(lineas('eventos.jsonl').filter((l) => JSON.parse(l).tipo === 'pago')).toHaveLength(1);
  });

  test('confirmar-pago rechaza un referidor sin dirección', () => {
    const codigo = alta();
    cli(['venta', TX1, '12m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    cli(['vestir', codigo]);

    const refs = lineas('referidores.jsonl').map((l) => JSON.parse(l));
    delete refs[0].direccion;
    writeFileSync(join(dir, 'referidores.jsonl'), refs.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const pago = cli(['confirmar-pago', codigo, '--txid', TXPAGO]);
    expect(pago.codigo).not.toBe(0);
    expect(pago.salida).toContain('sin_direccion');
    expect(lineas('eventos.jsonl').filter((l) => JSON.parse(l).tipo === 'pago')).toHaveLength(0);
  });

  test('confirmar-pago rechaza una dirección en blanco', () => {
    const codigo = alta();
    cli(['venta', TX1, '12m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    cli(['vestir', codigo]);

    const refs = lineas('referidores.jsonl').map((l) => JSON.parse(l));
    refs[0].direccion = '   ';
    writeFileSync(join(dir, 'referidores.jsonl'), refs.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const pago = cli(['confirmar-pago', codigo, '--txid', TXPAGO]);
    expect(pago.codigo).not.toBe(0);
    expect(pago.salida).toContain('sin_direccion');
    expect(lineas('eventos.jsonl').filter((l) => JSON.parse(l).tipo === 'pago')).toHaveLength(0);
  });

  test('confirmar-pago rechaza un cambio_direccion inválido', () => {
    const codigo = alta();
    cli(['venta', TX1, '12m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    cli(['direccion', codigo, DIRECCION]);
    cli(['vestir', codigo]);

    for (const valor of [null, -1]) {
      const refs = lineas('referidores.jsonl').map((l) => JSON.parse(l));
      refs[0].cambio_direccion = valor;
      writeFileSync(join(dir, 'referidores.jsonl'), refs.map((r) => JSON.stringify(r)).join('\n') + '\n');

      const pago = cli(['confirmar-pago', codigo, '--txid', TXPAGO]);
      expect(pago.codigo).not.toBe(0);
      expect(pago.salida).toContain('datos_invalidos');
      expect(lineas('eventos.jsonl').filter((l) => JSON.parse(l).tipo === 'pago')).toHaveLength(0);
    }
  });
  test('regresion F-001: snapshot rechaza salida fuera de DIR', () => {
    const codigo = alta('dias');
    cli(['venta', TX1, '3m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const privada = join(dir, 'privada.jwk');
    writeFileSync(privada, JSON.stringify(privateKey.export({ format: 'jwk' })));
    const archivo = join(dir, '..', 'escape.klrsnap');
    const r = cli(['snapshot', codigo, '--clave', privada, '--salida', archivo]);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('salida_invalida');
  });

  test('regresion F-003: leerJsonl rechaza JSON invalido', () => {
    writeFileSync(join(dir, 'eventos.jsonl'), '{bad json}\n');
    const r = cli(['saldos']);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('jsonl_invalido');
  });

  test('regresion F-006: confirmar-pago rechaza txid de salida invalido', () => {
    const codigo = alta();
    cli(['venta', TX1, '3m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    cli(['direccion', codigo, DIRECCION]);
    cli(['vestir', codigo]);
    const r = cli(['confirmar-pago', codigo, '--txid', 'no-es-txid']);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('txid_invalido');
  });

  test('regresion F-007: venta rechaza at invalido', () => {
    const r = cli(['venta', TX2, '3m', PAYER2, '--at', 'abc']);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('at_invalido');
  });

  test('regresion N-001: salida relativa se resuelve contra DIR', () => {
    const codigo = alta('dias');
    cli(['venta', TX1, '3m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const privada = join(dir, 'privada.jwk');
    writeFileSync(privada, JSON.stringify(privateKey.export({ format: 'jwk' })));
    const r = cli(['snapshot', codigo, '--clave', privada, '--salida', 'relativo.klrsnap']);
    expect(r.codigo).toBe(0);
    expect(existsSync(join(dir, 'relativo.klrsnap'))).toBe(true);
  });

  test('regresion N-002: venta --at sin valor no se convierte en 1', () => {
    const r = cli(['venta', TX2, '3m', PAYER2, '--at']);
    expect(r.codigo).toBe(0);
    const venta = lineas('licencias.jsonl').map((l) => JSON.parse(l))[0];
    expect(venta.at).not.toBe(1);
  });

  test('regresion N-003: auditar maneja JSON invalido en eventos', () => {
    writeFileSync(join(dir, 'eventos.jsonl'), '{bad json}\n');
    const r = cli(['auditar']);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('jsonl_invalido');
  });

  test('reauditoria N-001: el mismo TXID de salida no cierra el pasivo de dos códigos', () => {
    const a = alta();
    cli(['venta', TX1, '12m', PAYER1]);
    cli(['atribuir', TX1, a]);
    cli(['direccion', a, DIRECCION]);
    cli(['vestir', a]);
    expect(cli(['confirmar-pago', a, '--txid', TXPAGO]).codigo).toBe(0);

    const b = alta();
    cli(['venta', TX2, '12m', PAYER2]);
    cli(['atribuir', TX2, b]);
    cli(['direccion', b, `0x${'e'.repeat(40)}`]);
    cli(['vestir', b]);

    const reuse = cli(['confirmar-pago', b, '--txid', TXPAGO]);
    expect(reuse.codigo).not.toBe(0);
    expect(reuse.salida).toContain('txid_salida_repetido');
    expect(lineas('eventos.jsonl').filter((l) => JSON.parse(l).tipo === 'pago')).toHaveLength(1);
  });

  test('reauditoria N-001: una salida a otra dirección no cierra el pasivo', () => {
    const codigo = alta();
    cli(['venta', TX1, '12m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    cli(['direccion', codigo, DIRECCION]);
    cli(['vestir', codigo]);

    const r = cli(['confirmar-pago', codigo, '--txid', TXPAGO], {
      KLR_SALIDA_DIRECCION: `0x${'f'.repeat(40)}`,
    });
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('txid_salida_mal');
  });

  test('reauditoria N-001: una salida por menos USDT no cierra el pasivo', () => {
    const codigo = alta();
    cli(['venta', TX1, '12m', PAYER1]);
    cli(['atribuir', TX1, codigo]);
    cli(['direccion', codigo, DIRECCION]);
    cli(['vestir', codigo]);

    const r = cli(['confirmar-pago', codigo, '--txid', TXPAGO], { KLR_SALIDA_UNIDADES: '1' });
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('txid_salida_mal');
  });

  test('reauditoria N-002: dos cobrar simultáneos anexan una sola venta', async () => {
    const comprobante = join(dir, 'doble.txt');
    writeFileSync(
      comprobante,
      ['Plan: 3m', 'Red: BEP-20', `TXID: ${TX1}`, `Desde: ${PAYER1}`].join('\n'),
    );

    const [uno, otro] = await Promise.all([
      cliAsync(['cobrar', comprobante], { KLR_RETRASO_MS: '400' }),
      cliAsync(['cobrar', comprobante], { KLR_RETRASO_MS: '400' }),
    ]);

    expect([uno, otro].filter((r) => r.codigo === 0)).toHaveLength(1);
    expect(lineas('licencias.jsonl')).toHaveLength(1);
  });

  test('reauditoria N-003: una verificación colgada falla por tiempo de espera', () => {
    const comprobante = join(dir, 'colgado.txt');
    writeFileSync(
      comprobante,
      ['Plan: 3m', 'Red: BEP-20', `TXID: ${TX1}`, `Desde: ${PAYER1}`].join('\n'),
    );

    const r = cli(['cobrar', comprobante], { KLR_COLGADO: '1', KLR_VERIFICACION_MS: '300' });
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('tiempo de espera agotado');
    expect(lineas('licencias.jsonl')).toHaveLength(0);
  });

  test('reauditoria N-006: el plan sale del monto pagado, no de la línea Plan', () => {
    const comprobante = join(dir, 'subdeclarado.txt');
    writeFileSync(
      comprobante,
      ['Plan: 1m', 'Red: BEP-20', `TXID: ${TX1}`, `Desde: ${PAYER1}`].join('\n'),
    );

    // Pagó el plan de 12 meses (77,92 USDT) y escribió `Plan: 1m`.
    const pagado = (7792n * 10n ** 16n).toString();
    const r = cli(['cobrar', comprobante], { KLR_MONTO_UNIDADES: pagado });
    expect(r.codigo).toBe(0);
    expect(r.salida).toContain('plan_no_coincide');
    expect(r.salida).toContain('venta: 12m');
    expect(JSON.parse(lineas('licencias.jsonl')[0] as string).plan).toBe('12m');
  });

});

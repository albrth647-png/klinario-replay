import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, test } from 'vitest';

import { verifyToken } from '../src/referidos/token';

const GUION = join(process.cwd(), 'tools', 'generar-licencia.mjs');
const DIR = mkdtempSync(join(tmpdir(), 'klr-lic-'));

afterAll(() => rmSync(DIR, { recursive: true, force: true }));

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const PRIVADA = join(DIR, 'privada.jwk');
const PUBLICA = join(DIR, 'publica.jwk');
writeFileSync(PRIVADA, JSON.stringify(privateKey.export({ format: 'jwk' })));
writeFileSync(PUBLICA, JSON.stringify(publicKey.export({ format: 'jwk' })));

const PUBLIC_JWK = publicKey.export({ format: 'jwk' }) as JsonWebKey;
const DESDE = 1_800_000_000;

function emitir(args: string[]) {
  return spawnSync(process.execPath, [GUION, ...args], { encoding: 'utf8' });
}

describe('generar-licencia', () => {
  test('emite un .lic BEP-20 válido con el monto del plan', async () => {
    const salida = join(DIR, 'bep20.lic');
    const r = emitir([
      '--plan', '3m',
      '--net', 'bep20',
      '--txid', `0x${'A'.repeat(64)}`,
      '--hwid', 'equipo-1',
      '--pid', 'klr-test-1',
      '--motor', '2',
      '--desde', String(DESDE),
      '--clave', PRIVADA,
      '--salida', salida,
    ]);

    expect(r.status, r.stderr).toBe(0);

    const p = await verifyToken(readFileSync(salida, 'utf8'), {
      pubkey: PUBLIC_JWK,
      now: DESDE + 10,
      hwid: 'equipo-1',
    });

    expect(p.pid).toBe('klr-test-1');
    expect(p.plan).toBe('3m');
    expect(p.days).toBe(90);
    expect(p.motor).toBe(2);
    expect(p.expiresAt).toBe(DESDE + 90 * 86_400);
    expect(p.pays).toHaveLength(1);
    expect(p.pays[0]).toMatchObject({
      net: 'bep20',
      txid: `0x${'a'.repeat(64)}`,
      amount: '25470000000000000000',
      at: DESDE,
    });
  });

  test('emite una licencia TRC-20 portátil con 6 decimales y hash real', async () => {
    const salida = join(DIR, 'trc20.lic');
    const txid = 'A'.repeat(64);
    const r = emitir([
      '--plan', '1m',
      '--net', 'trc20',
      '--txid', txid,
      '--desde', String(DESDE),
      '--clave', PRIVADA,
      '--salida', salida,
    ]);

    expect(r.status, r.stderr).toBe(0);

    const p = await verifyToken(readFileSync(salida, 'utf8'), {
      pubkey: PUBLIC_JWK,
      now: DESDE + 10,
      hwid: 'cualquiera',
    });

    expect(p.hwid).toBe('');
    expect(p.pays[0]?.amount).toBe('9990000');
    expect(p.pays[0]?.txid).toBe('a'.repeat(64));
    expect(p.pays[0]?.at).toBe(DESDE);
  });

  test('acepta hwid, issuedAt, notBefore y fecha de pago explícitos', async () => {
    const salida = join(DIR, 'ventana.lic');
    const r = emitir([
      '--plan', '1m',
      '--net', 'bep20',
      '--txid', `0x${'b'.repeat(64)}`,
      '--hwid', 'equipo-9',
      '--desde', String(DESDE),
      '--issued-at', String(DESDE - 100),
      '--pago-at', String(DESDE - 50),
      '--clave', PRIVADA,
      '--salida', salida,
    ]);

    expect(r.status, r.stderr).toBe(0);

    const p = await verifyToken(readFileSync(salida, 'utf8'), {
      pubkey: PUBLIC_JWK,
      now: DESDE + 10,
      hwid: 'equipo-9',
    });

    expect(p.issuedAt).toBe(DESDE - 100);
    expect(p.notBefore).toBe(DESDE);
    expect(p.hwid).toBe('equipo-9');
    expect(p.pays[0]?.at).toBe(DESDE - 50);
  });

  test('rechaza planes, redes y TXID incoherentes', () => {
    const base = ['--clave', PRIVADA, '--salida', join(DIR, 'x.lic')];

    expect(emitir(['--plan', '9m', ...base]).status).toBe(1);
    expect(emitir(['--plan', '1m', '--motor', '0', ...base]).status).toBe(1);
    expect(emitir(['--plan', '1m', '--txid', `0x${'a'.repeat(64)}`, ...base]).status).toBe(1);
    expect(emitir(['--plan', '1m', '--net', 'bep20', ...base]).status).toBe(1);
    expect(emitir(['--plan', '1m', '--net', 'bep20', '--txid', 'no-es-txid', ...base]).status).toBe(1);
    expect(emitir(['--plan', '1m', '--net', 'trc20', '--txid', 'no-es-txid', ...base]).status).toBe(1);
    expect(
      emitir([
        '--plan', '1m',
        '--net', 'trc20',
        '--txid', 'TKfYKV9XQAzNDUBAHPzawYvb9fnTpnoJzi',
        ...base,
      ]).status,
    ).toBe(1);
  });

  test('se niega a firmar con una clave pública o inexistente', () => {
    const publica = emitir([
      '--plan', '1m',
      '--clave', PUBLICA,
      '--salida', join(DIR, 'y.lic'),
    ]);
    expect(publica.status).toBe(1);
    expect(publica.stderr).toMatch(/pública/);

    const ausente = emitir([
      '--plan', '1m',
      '--clave', join(DIR, 'no-existe.jwk'),
      '--salida', join(DIR, 'z.lic'),
    ]);
    expect(ausente.status).toBe(1);
    expect(ausente.stderr).toMatch(/No existe la clave privada/);
  });
});

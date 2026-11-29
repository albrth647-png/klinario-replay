import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';

import { describe, expect, test } from 'vitest';

import { toBase64Url } from '../src/license/base64url';
import { canonicalJson, type JsonValue } from '../src/license/canonical';
import { LicenseError, verifyToken } from '../src/license/token';
import type { TokenPayload } from '../src/license/types';

const AHORA = 1_800_000_000;
const DIA = 86_400;

function par(): { privada: KeyObject; publica: JsonWebKey } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return {
    privada: privateKey,
    publica: publicKey.export({ format: 'jwk' }) as JsonWebKey,
  };
}

function payload(extra: Partial<TokenPayload> = {}): TokenPayload {
  return {
    v: 1,
    pid: 'klr-2026-11-0001',
    plan: '3m',
    days: 90,
    issuedAt: AHORA - 100,
    notBefore: AHORA - 100,
    expiresAt: AHORA + 90 * DIA,
    hwid: '',
    pays: [
      {
        net: 'bep20',
        txid: `0x${'a'.repeat(64)}`,
        amount: '25470000000000000000',
        at: AHORA - 200,
      },
    ],
    ...extra,
  };
}

function tokenDesdeTexto(texto: string, privada: KeyObject, firmaEnDer = false): string {
  const bytes = Buffer.from(texto, 'utf8');
  const firma = sign('sha256', bytes, {
    key: privada,
    dsaEncoding: firmaEnDer ? 'der' : 'ieee-p1363',
  });
  return `KLR1.${toBase64Url(bytes)}.${toBase64Url(firma)}`;
}

function firmar(contenido: TokenPayload, privada: KeyObject, firmaEnDer = false): string {
  return tokenDesdeTexto(canonicalJson(contenido as unknown as JsonValue), privada, firmaEnDer);
}

async function codigoDe(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof LicenseError) return error.code;
    throw error;
  }
  throw new Error('se esperaba un LicenseError');
}

describe('verifyToken', () => {
  test('acepta un token correcto y devuelve el payload', async () => {
    const { privada, publica } = par();
    const contenido = payload({ hwid: 'equipo-1' });
    const resultado = await verifyToken(firmar(contenido, privada), {
      pubkey: publica,
      now: AHORA,
      hwid: 'equipo-1',
    });
    expect(resultado).toEqual(contenido);
  });

  test('conserva la versión de motor opcional', async () => {
    const { privada, publica } = par();
    const contenido = payload({ motor: 3 });
    const resultado = await verifyToken(firmar(contenido, privada), {
      pubkey: publica,
      now: AHORA,
    });
    expect(resultado.motor).toBe(3);
    expect(resultado).toEqual(contenido);
  });

  test('rechaza una versión de motor fuera de rango', async () => {
    const { privada, publica } = par();
    const token = firmar(payload({ motor: 0 }), privada);
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA }))).toBe('CONTENIDO');
  });

  test('tolera espacios alrededor del token', async () => {
    const { privada, publica } = par();
    const token = firmar(payload(), privada);
    await expect(
      verifyToken(`  ${token}\n`, { pubkey: publica, now: AHORA }),
    ).resolves.toBeTruthy();
  });

  test('una licencia portátil no comprueba el equipo', async () => {
    const { privada, publica } = par();
    await expect(
      verifyToken(firmar(payload(), privada), { pubkey: publica, now: AHORA, hwid: 'otro' }),
    ).resolves.toBeTruthy();
  });

  test('rechaza otro equipo', async () => {
    const { privada, publica } = par();
    const token = firmar(payload({ hwid: 'equipo-1' }), privada);
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA, hwid: 'equipo-2' }))).toBe(
      'EQUIPO',
    );
  });

  test('rechaza un token atado a equipo si el llamador no pasa hwid', async () => {
    const { privada, publica } = par();
    const token = firmar(payload({ hwid: 'equipo-1' }), privada);
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA }))).toBe('EQUIPO');
  });

  test('rechaza un payload alterado', async () => {
    const { privada, publica } = par();
    const token = firmar(payload(), privada);
    const [prefijo, cuerpo, firma] = token.split('.');
    const alterado = Buffer.from(cuerpo as string, 'base64url').toString('utf8').replace('0001', '0002');
    const nuevo = `KLR1.${toBase64Url(Buffer.from(alterado, 'utf8'))}.${firma}`;
    expect(prefijo).toBe('KLR1');
    expect(await codigoDe(verifyToken(nuevo, { pubkey: publica, now: AHORA }))).toBe('FIRMA');
  });

  test('rechaza un token firmado con otra clave', async () => {
    const { publica } = par();
    const otra = par();
    const token = firmar(payload(), otra.privada);
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA }))).toBe('FIRMA');
  });

  test('rechaza una firma DER (la trampa del formato)', async () => {
    const { privada, publica } = par();
    const token = firmar(payload(), privada, true);
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA }))).toBe('FIRMA');
  });

  test('rechaza una clave pública inválida', async () => {
    const { privada } = par();
    const token = firmar(payload(), privada);
    expect(await codigoDe(verifyToken(token, { pubkey: { kty: 'EC' }, now: AHORA }))).toBe('FIRMA');
  });

  test('rechaza un token vencido', async () => {
    const { privada, publica } = par();
    const token = firmar(payload(), privada);
    expect(
      await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA + 90 * DIA })),
    ).toBe('VENCIDO');
  });

  test('rechaza un token que aún no rige', async () => {
    const { privada, publica } = par();
    // El vencimiento se mueve con el inicio: la duración declarada no cambia.
    const token = firmar(payload({ notBefore: AHORA + 10, expiresAt: AHORA + 10 + 90 * DIA }), privada);
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA }))).toBe('NO_VIGENTE');
  });

  test('rechaza una versión distinta', async () => {
    const { privada, publica } = par();
    const token = firmar(payload({ v: 2 as unknown as 1 }), privada);
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA }))).toBe('VERSION');
  });

  test('rechaza formatos incorrectos', async () => {
    const { publica } = par();
    for (const malo of ['', 'KLR1.solo-dos', 'XXX.abc.def', 'KLR1.abc.def.ghi']) {
      expect(await codigoDe(verifyToken(malo, { pubkey: publica }))).toBe('FORMATO');
    }
    expect(await codigoDe(verifyToken('KLR1.ab+.def', { pubkey: publica }))).toBe('FORMATO');
  });

  test('rechaza un payload que no es JSON', async () => {
    const { privada, publica } = par();
    const token = tokenDesdeTexto('no-json', privada);
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA }))).toBe('CONTENIDO');
  });

  test('rechaza un payload no canónico aunque la firma sea válida', async () => {
    const { privada, publica } = par();
    const texto = JSON.stringify({ ...payload(), b: 1 }, null, 0);
    const token = tokenDesdeTexto(texto, privada);
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA }))).toBe('FORMATO');
  });

  test('rechaza payloads con contenido inválido', async () => {
    const { privada, publica } = par();
    const casos: Array<[TokenPayload, string]> = [
      [{ ...payload(), plan: '9m' as TokenPayload['plan'] }, 'CONTENIDO'],
      [{ ...payload(), days: 0 }, 'CONTENIDO'],
      [{ ...payload(), days: 4000 }, 'CONTENIDO'],
      [{ ...payload(), pid: '' }, 'CONTENIDO'],
      [{ ...payload(), expiresAt: payload().notBefore }, 'CONTENIDO'],
      [{ ...payload(), hwid: 7 as unknown as string }, 'CONTENIDO'],
      [{ ...payload(), pays: 'nada' as unknown as TokenPayload['pays'] }, 'CONTENIDO'],
      [
        {
          ...payload(),
          pays: [{ net: 'erc20' as never, txid: 'x', amount: '1', at: AHORA }],
        },
        'CONTENIDO',
      ],
      [{ ...payload(), pays: [{ net: 'trc20', txid: '', amount: '1', at: AHORA }] }, 'CONTENIDO'],
      [
        {
          ...payload(),
          pays: [{ net: 'trc20', txid: 'x', amount: '9.99', at: AHORA }],
        },
        'CONTENIDO',
      ],
      [
        {
          ...payload(),
          pays: [{ net: 'trc20', txid: 'x', amount: '1', at: -1 }],
        },
        'CONTENIDO',
      ],
    ];

    for (const [contenido, esperado] of casos) {
      expect(await codigoDe(verifyToken(firmar(contenido, privada), { pubkey: publica, now: AHORA })))
        .toBe(esperado);
    }
  });

  test('rechaza un pago que no es objeto', async () => {
    const { privada, publica } = par();
    const contenido = { ...payload(), pays: [null] } as unknown as TokenPayload;
    expect(await codigoDe(verifyToken(firmar(contenido, privada), { pubkey: publica, now: AHORA })))
      .toBe('CONTENIDO');
  });

  test('rechaza un payload que no es objeto y una versión ausente', async () => {
    const { privada, publica } = par();
    const array = tokenDesdeTexto('[1,2]', privada);
    expect(await codigoDe(verifyToken(array, { pubkey: publica, now: AHORA }))).toBe('CONTENIDO');

    const sinVersion = firmaSinVersion(privada);
    expect(await codigoDe(verifyToken(sinVersion, { pubkey: publica, now: AHORA }))).toBe(
      'CONTENIDO',
    );
  });
});

function firmaSinVersion(privada: KeyObject): string {
  const { v: _v, ...resto } = payload();
  return tokenDesdeTexto(canonicalJson(resto as unknown as JsonValue), privada);
}

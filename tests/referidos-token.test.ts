import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';

import { describe, expect, test } from 'vitest';

import { toBase64Url } from '../src/license/base64url';
import { canonicalJson, type JsonValue } from '../src/license/canonical';
import { diasExtraReferido } from '../src/license/plans';
import { LicenseError, verifyToken } from '../src/license/token';
import { resumenToken } from '../src/license/token-resumen';
import type { TokenPayload } from '../src/license/types';
import { generar } from '../src/referidos/codigo.ts';

const AHORA = 1_800_000_000;
const DIA = 86_400;

function par(): { privada: KeyObject; publica: JsonWebKey } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return { privada: privateKey, publica: publicKey.export({ format: 'jwk' }) as JsonWebKey };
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
    pays: [{ net: 'bep20', txid: `0x${'a'.repeat(64)}`, amount: '25470000000000000000', at: AHORA - 200 }],
    ...extra,
  };
}

function firmar(contenido: TokenPayload, privada: KeyObject): string {
  const bytes = Buffer.from(canonicalJson(contenido as unknown as JsonValue), 'utf8');
  const firma = sign('sha256', bytes, { key: privada, dsaEncoding: 'ieee-p1363' });
  return `KLR1.${toBase64Url(bytes)}.${toBase64Url(firma)}`;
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

describe('token con campos de referido', () => {
  test('un token con ref, dias_extra y codigo_propio verifica y los devuelve', async () => {
    const { privada, publica } = par();
    const ref = generar();
    const propio = generar();
    const extra = diasExtraReferido('3m');

    const resultado = await verifyToken(
      firmar(
        payload({
          ref,
          dias_extra: extra,
          codigo_propio: propio,
          expiresAt: AHORA + (90 + extra) * DIA,
        }),
        privada,
      ),
      { pubkey: publica, now: AHORA },
    );

    expect(resultado.ref).toBe(ref);
    expect(resultado.dias_extra).toBe(extra);
    expect(resultado.codigo_propio).toBe(propio);
  });

  test('los 10 dias extra de un plan de 3 meses son 9, y un mes da 3', () => {
    expect(diasExtraReferido('3m')).toBe(9);
    expect(diasExtraReferido('1m')).toBe(3);
    expect(diasExtraReferido('12m')).toBe(36);
  });

  test('un token viejo, sin esos campos, sigue verificando', async () => {
    const { privada, publica } = par();
    const resultado = await verifyToken(firmar(payload(), privada), { pubkey: publica, now: AHORA });

    expect(resultado.ref).toBeUndefined();
    expect(resultado.dias_extra).toBeUndefined();
    expect(resultado.codigo_propio).toBeUndefined();
  });

  test('un ref con el checksum roto se rechaza', async () => {
    const { privada, publica } = par();
    const token = firmar(payload({ ref: 'KL-AAAAAA-Z' }), privada);
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA }))).toBe('CONTENIDO');
  });

  test('no se puede regalar mas del 10 % del plan', async () => {
    const { privada, publica } = par();
    const token = firmar(
      payload({ dias_extra: 45, expiresAt: AHORA + (90 + 45) * DIA }),
      privada,
    );
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA }))).toBe('CONTENIDO');
  });

  test('un vencimiento que no cubre los dias declarados se rechaza', async () => {
    const { privada, publica } = par();
    const token = firmar(payload({ dias_extra: 9 }), privada); // vence como si no hubiera extra
    expect(await codigoDe(verifyToken(token, { pubkey: publica, now: AHORA }))).toBe('CONTENIDO');
  });

  test('el resumen expone los dias totales y los dos codigos', () => {
    const ref = generar();
    const propio = generar();
    const r = resumenToken(payload({ ref, dias_extra: 9, codigo_propio: propio }));

    expect(r.dias).toBe(90);
    expect(r.diasExtra).toBe(9);
    expect(r.diasTotales).toBe(99);
    expect(r.ref).toBe(ref);
    expect(r.codigoPropio).toBe(propio);
  });

  test('sin campos de referido el resumen no inventa codigos', () => {
    const r = resumenToken(payload());
    expect(r.diasExtra).toBe(0);
    expect(r.diasTotales).toBe(90);
    expect(r.ref).toBeUndefined();
    expect(r.codigoPropio).toBeUndefined();
  });
});

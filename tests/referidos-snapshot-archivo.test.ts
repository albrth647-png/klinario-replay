import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';

import { describe, expect, test } from 'vitest';

import { toBase64Url } from '../src/license/base64url';
import { canonicalJson } from '../src/license/canonical';
import { generar } from '../src/referidos/codigo';
import { snapshotDe, type Snapshot } from '../src/referidos/snapshot';
import type { Evento } from '../src/referidos/libro';
import { acumuladoDe, leerAcumulado, leerSnapshot } from '../src/referidos/snapshot-archivo';

const TS = 1_800_000_000;
const CODIGO = generar();

function par(): { privada: KeyObject; publica: JsonWebKey } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return { privada: privateKey, publica: publicKey.export({ format: 'jwk' }) as JsonWebKey };
}

function eventos(): Evento[] {
  return [
    {
      tipo: 'devengo',
      id: 'de1',
      ts: TS,
      codigo: CODIGO,
      txid: `0x${'a'.repeat(64)}`,
      payer: `0x${'1'.repeat(40)}`,
      red: 'bep20',
      plan: '3m',
      moneda: 'usdt',
      usdt: 6,
    },
    { tipo: 'vesting', id: 've1', ts: TS, ref: 'de1' },
  ];
}

function archivo(contenido: Snapshot, privada: KeyObject): string {
  const bytes = Buffer.from(canonicalJson(contenido as never), 'utf8');
  const firma = sign('sha256', bytes, { key: privada, dsaEncoding: 'ieee-p1363' });
  return `KLRSNP1.${toBase64Url(new Uint8Array(bytes))}.${toBase64Url(new Uint8Array(firma))}`;
}

describe('acumulado firmado (.klrsnap)', () => {
  test('un archivo del código propio se acepta y trae el saldo', async () => {
    const { privada, publica } = par();
    const snapshot = snapshotDe(CODIGO, eventos(), TS);

    const revision = await leerSnapshot(archivo(snapshot, privada), {
      codigo: CODIGO,
      pubkey: publica,
    });

    expect(revision.ok).toBe(true);
    if (!revision.ok) return;
    expect(revision.snapshot.codigo).toBe(CODIGO);
    expect(revision.snapshot.saldo.disponible_usdt).toBe(6);
  });

  test('si se toca el contenido, la firma deja de cuadrar', async () => {
    const { privada, publica } = par();
    const snapshot = snapshotDe(CODIGO, eventos(), TS);
    const texto = archivo(snapshot, privada);

    const partes = texto.split('.');
    const bytes = Buffer.from(partes[1] as string, 'base64url');
    const payload = JSON.parse(bytes.toString('utf8')) as Snapshot;
    payload.saldo.disponible_usdt = 999;
    const alterado = `KLRSNP1.${toBase64Url(new Uint8Array(Buffer.from(JSON.stringify(payload), 'utf8')))}.${partes[2]}`;

    const revision = await leerSnapshot(alterado, { pubkey: publica });
    expect(revision).toEqual({ ok: false, motivo: 'firma' });
  });

  test('el acumulado de otro código se rechaza', async () => {
    const { privada, publica } = par();
    const snapshot = snapshotDe(CODIGO, eventos(), TS);

    const revision = await leerSnapshot(archivo(snapshot, privada), {
      codigo: generar(),
      pubkey: publica,
    });
    expect(revision).toEqual({ ok: false, motivo: 'codigo_ajeno' });
  });

  test('lo que no tiene el prefijo KLRSNP1 es formato inválido', async () => {
    expect(await leerSnapshot('no-es-un-snapshot')).toEqual({ ok: false, motivo: 'formato' });
  });

  test('leerAcumulado acepta lo guardado y rechaza una edición a mano', () => {
    const snapshot = snapshotDe(CODIGO, eventos(), TS);
    const guardado = acumuladoDe(snapshot);
    expect(leerAcumulado(guardado)?.saldo.disponible_usdt).toBe(6);

    expect(leerAcumulado({ ...guardado, codigo: 42 })).toBeNull();
    expect(
      leerAcumulado({ ...guardado, saldo: { ...guardado.saldo, disponible_usdt: 'mucho' } }),
    ).toBeNull();
  });
});

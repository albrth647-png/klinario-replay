import { describe, expect, it } from 'vitest';
import { resumenToken } from '../src/license/token-resumen';
import type { TokenPayload } from '../src/license/types';

const PAGO = { net: 'bep20' as const, txid: `0x${'a'.repeat(64)}`, amount: '1', at: 100 };

function payload(extra: Partial<TokenPayload> = {}): TokenPayload {
  return {
    v: 1,
    pid: 'pedido-1',
    plan: '3m',
    days: 90,
    issuedAt: 1000,
    notBefore: 1100,
    expiresAt: 9000,
    hwid: '',
    pays: [PAGO],
    ...extra,
  };
}

describe('resumenToken', () => {
  it('marca portátil cuando hwid está vacío', () => {
    const r = resumenToken(payload());
    expect(r.portatil).toBe(true);
    expect(r.pagos).toBe(1);
    expect(r.redes).toEqual(['bep20']);
  });

  it('expone hwid y las tres fechas', () => {
    const r = resumenToken(payload({ hwid: 'equipo-1', issuedAt: 10, notBefore: 20, expiresAt: 30 }));
    expect(r).toMatchObject({
      hwid: 'equipo-1',
      issuedAt: 10,
      notBefore: 20,
      expiresAt: 30,
      portatil: false,
    });
  });

  it('cuenta redes únicas aunque haya pagos repetidos', () => {
    const r = resumenToken(
      payload({
        pays: [PAGO, { ...PAGO, net: 'trc20', txid: 'b'.repeat(64) }, PAGO],
      }),
    );
    expect(r.redes.sort()).toEqual(['bep20', 'trc20']);
  });

  it('sin pagos devuelve cero', () => {
    const r = resumenToken(payload({ pays: [] }));
    expect(r.pagos).toBe(0);
    expect(r.redes).toEqual([]);
  });
});

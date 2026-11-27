import { describe, expect, test } from 'vitest';

import { comprobantePago } from '../src/referidos/comprobante.ts';

const TXID = `0x${'a'.repeat(64)}`;
const PAYER = `0x${'b'.repeat(40)}`;

describe('comprobante de compra', () => {
  test('lleva lo que hace falta para emitir con --ref', () => {
    const texto = comprobantePago({
      codigo: 'KL-BXV1YM-N',
      txid: TXID,
      payer: PAYER,
      plan: '3m',
      net: 'bep20',
      hwid: 'AB12-CD34',
    });

    expect(texto).toContain('KL-BXV1YM-N');
    expect(texto).toContain(TXID);
    expect(texto).toContain('BEP-20');
    expect(texto).toContain('AB12-CD34');
    expect(texto).toContain(`Desde: ${PAYER}`);
    expect(texto).toContain('25,47 USDT');
    // El 10 % de 90 días son 9; el total es 99.
    expect(texto).toContain('9 (quedan 99 en total)');
  });

  test('sin código lo dice en vez de dejar el campo vacío', () => {
    const texto = comprobantePago({ codigo: '', txid: TXID, payer: PAYER, plan: '1m', net: 'trc20', hwid: 'AB12-CD34' });
    expect(texto).toContain('Código de referido: ninguno');
    expect(texto).toContain('TRC-20');
    expect(texto).not.toContain('Días extra');
  });

  test('el precio sale con coma y dos decimales, como en el resto de la app', () => {
    const texto = comprobantePago({ codigo: '', txid: TXID, payer: PAYER, plan: '12m', net: 'bep20', hwid: 'X' });
    expect(texto).toContain('77,92 USDT');
  });
});

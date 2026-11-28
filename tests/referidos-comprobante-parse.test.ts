import { describe, expect, test } from 'vitest';

import { comprobantePago } from '../src/referidos/comprobante.ts';
import { leerComprobante, queFalta } from '../src/referidos/comprobante-parse.ts';

const TXID = `0x${'a'.repeat(64)}`;
const PAYER = `0x${'b'.repeat(40)}`;

describe('leer comprobante', () => {
  test('recupera lo que escribió el comprador', () => {
    const texto = comprobantePago({
      codigo: 'KL-BXV1YM-N',
      txid: TXID,
      payer: PAYER,
      plan: '3m',
      net: 'bep20',
      hwid: 'AB12-CD34',
    });

    expect(leerComprobante(texto)).toEqual({
      plan: '3m',
      net: 'bep20',
      txid: TXID,
      payer: PAYER,
      codigo: 'KL-BXV1YM-N',
      hwid: 'AB12-CD34',
    });
  });

  test('"ninguno" no es un código y no es un problema', () => {
    const texto = comprobantePago({ codigo: '', txid: TXID, payer: PAYER, plan: '1m', net: 'bep20', hwid: 'X' });
    const leido = leerComprobante(texto);
    expect(leido.codigo).toBeUndefined();
    expect(leido.problema).toBeUndefined();
  });

  test('un checksum roto se rechaza con motivo', () => {
    const texto = `Plan: 3 meses\nRed: BEP-20\nTXID: ${TXID}\nDesde: ${PAYER}\nCódigo de referido: KL-AAAAAA-Z`;
    expect(leerComprobante(texto).problema).toBe('codigo_invalido: checksum');
  });

  test('acepta direcciones T… de TRC-20, que no son 0x', () => {
    const texto = comprobantePago({
      codigo: '',
      txid: 'f'.repeat(64),
      payer: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf',
      plan: '6m',
      net: 'trc20',
      hwid: 'X',
    });
    const leido = leerComprobante(texto);
    expect(leido).toMatchObject({ net: 'trc20', plan: '6m' });
    expect(leido.problema).toBeUndefined();
  });

  test('un TXID de la red equivocada se rechaza', () => {
    const texto = `Plan: 3 meses\nRed: TRC-20\nTXID: ${TXID}\nDesde: TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf`;
    expect(leerComprobante(texto).problema).toBe('txid_invalido');
  });

  test('dice qué falta cuando el mensaje viene mocho', () => {
    expect(leerComprobante('hola').problema).toBe('plan_desconocido');
    expect(leerComprobante('Plan: 3 meses').problema).toBe('red_desconocida');
    expect(leerComprobante(`Plan: 3 meses\nRed: BEP-20`).problema).toBe('sin_txid');
    expect(leerComprobante(`Plan: 3 meses\nRed: BEP-20\nTXID: ${TXID}`).problema).toBe('sin_payer');
    expect(queFalta('sin_payer')).toContain('Desde');
  });

  test('un plan que no existe no se inventa', () => {
    expect(leerComprobante('Plan: 24 meses\nRed: BEP-20').problema).toBe('plan_desconocido');
  });
});

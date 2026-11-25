import { describe, expect, test } from 'vitest';

import { DIRECCIONES } from '../src/license/config';

describe('direcciones de cobro', () => {
  test('la TRC-20 es una dirección base58 de 34 caracteres', () => {
    expect(DIRECCIONES.trc20).toBe('TKfYKV9XQAzNDUBAHPzawYvb9fnTpnoJzi');
    expect(DIRECCIONES.trc20).toMatch(/^T[1-9A-HJ-NP-Za-km-z]{33}$/);
  });

  test('la BEP-20 es una dirección 0x de 20 bytes', () => {
    expect(DIRECCIONES.bep20).toBe('0xe44B1391AbbcDF7579265B93AaA024810a5ECdcb');
    expect(DIRECCIONES.bep20).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });
});

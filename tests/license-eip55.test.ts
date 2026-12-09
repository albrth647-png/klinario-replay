import { describe, expect, test } from 'vitest';

import { conChecksum, esChecksumValido } from '../src/shared/pago/eip55.ts';

describe('checksum EIP-55', () => {
  test('la dirección canónica del contrato de USDT es válida', () => {
    expect(esChecksumValido('0x55d398326f99059ff775485246999027b3197955')).toBe(true);
  });

  test('una dirección en minúsculas se acepta (sin información de checksum)', () => {
    expect(esChecksumValido('0x55d398326f99059ff775485246999027b3197955'.toLowerCase())).toBe(true);
  });

  test('un solo carácter cambiado en una dirección con checksum se detecta', () => {
    // Cambiamos el último dígito de una dirección con checksum mixto.
    const con = conChecksum('0x55d398326f99059ff775485246999027b3197955');
    const rota = con.slice(0, -1) + (con.endsWith('5') ? '6' : '5');
    expect(esChecksumValido(rota)).toBe(false);
  });

  test('una dirección generada con conChecksum verifica (ida y vuelta)', () => {
    for (const base of [
      '0x8ba1f109551bd432803012645ac136ddd64dba72',
      '0x55d398326f99059ff775485246999027b3197955',
      '0x000000000000000000000000000000000000dEaD'.toLowerCase(),
    ]) {
      const con = conChecksum(base);
      expect(esChecksumValido(con)).toBe(true);
      expect(conChecksum(con)).toBe(con);
    }
  });

  test('conChecksum devuelve una dirección con mayúsculas mixtas', () => {
    const resultado = conChecksum('0x55d398326f99059ff775485246999027b3197955');
    expect(resultado).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(resultado).not.toBe(resultado.toLowerCase());
  });

  test('una dirección que no es hex se rechaza', () => {
    expect(esChecksumValido('0xZZZZ')).toBe(false);
    expect(esChecksumValido('no-es-una-direccion')).toBe(false);
  });
});

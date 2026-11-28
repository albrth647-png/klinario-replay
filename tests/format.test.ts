import { describe, expect, test } from 'vitest';

import { formatDate, formatMoney, formatPrice, formatSigned } from '../src/features/journal/model';

// Los formatos usan es-ES: coma decimal y punto de miles.
describe('formatPrice', () => {
  test('usa coma decimal y los decimales pedidos', () => {
    expect(formatPrice(1.2345, 4)).toBe('1,2345');
    expect(formatPrice(61000.5)).toBe('61.000,50');
  });

  test('en español no agrupa los números de cuatro cifras (regla de CLDR)', () => {
    expect(formatPrice(1234.5)).toBe('1234,50');
    expect(formatPrice(12345.5)).toBe('12.345,50');
  });

  test('rellena con ceros a la derecha', () => {
    expect(formatPrice(2, 3)).toBe('2,000');
  });
});

describe('formatSigned', () => {
  test('pone el signo solo cuando es positivo', () => {
    expect(formatSigned(1.5)).toBe('+1,50');
    expect(formatSigned(-1.5)).toBe('-1,50');
    expect(formatSigned(0)).toBe('0,00');
  });

  test('respeta los decimales indicados', () => {
    expect(formatSigned(12.345, 1)).toBe('+12,3');
  });
});

describe('formatMoney', () => {
  test('antepone el dólar y el signo negativo delante', () => {
    expect(formatMoney(1234.5)).toBe('$1234,50');
    expect(formatMoney(-1234.5)).toBe('-$1234,50');
    expect(formatMoney(0)).toBe('$0,00');
    expect(formatMoney(12345.5)).toBe('$12.345,50');
  });

  test('siempre con dos decimales', () => {
    expect(formatMoney(5)).toBe('$5,00');
  });
});

describe('formatDate', () => {
  test('devuelve una fecha legible y no vacía', () => {
    const texto = formatDate(Date.UTC(2024, 0, 2, 10, 30));
    expect(texto).toBeTruthy();
    // El año va a dos cifras, como lo pide el propio formateador.
    expect(texto).toMatch(/\d{2}\/\d{2}\/24/);
    expect(texto).toMatch(/10[:.]30/);
  });

  test('no revienta con una marca inválida', () => {
    expect(typeof formatDate(Number.NaN)).toBe('string');
  });
});

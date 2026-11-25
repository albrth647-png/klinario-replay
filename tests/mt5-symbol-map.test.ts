import { describe, expect, test } from 'vitest';

import { canonicalSymbol } from '../src/data/sources/mt5';

describe('canonicalSymbol', () => {
  test('quita el sufijo tras un punto', () => {
    expect(canonicalSymbol('EURUSD.a')).toBe('EURUSD');
  });

  test('quita un sufijo de una sola letra minúscula', () => {
    expect(canonicalSymbol('EURUSDm')).toBe('EURUSD');
  });

  test('deja intactos los símbolos sin sufijo', () => {
    expect(canonicalSymbol('BTCUSDT')).toBe('BTCUSDT');
    expect(canonicalSymbol('XAUUSD')).toBe('XAUUSD');
    expect(canonicalSymbol('US30')).toBe('US30');
  });

  test('tolera espacios y minúsculas', () => {
    expect(canonicalSymbol('  eurusd.a ')).toBe('EURUSD');
  });
});
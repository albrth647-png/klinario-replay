import { describe, expect, test } from 'vitest';

import { fromBase64Url, toBase64Url } from '../src/license/base64url';
import { canonicalJson, type JsonValue } from '../src/license/canonical';

describe('canonicalJson', () => {
  test('ordena las claves y no deja espacios', () => {
    expect(canonicalJson({ b: 2, a: 1 })).toBe('{"a":1,"b":2}');
    expect(canonicalJson({ z: { y: 1, x: 2 }, a: [] })).toBe('{"a":[],"z":{"x":2,"y":1}}');
  });

  test('respeta el orden de los arrays', () => {
    expect(canonicalJson(['b', 'a'])).toBe('["b","a"]');
    expect(canonicalJson([3, 1, 2])).toBe('[3,1,2]');
  });

  test('serializa booleanos, nulos y enteros negativos', () => {
    expect(canonicalJson({ a: true, b: false, c: null, d: -7 })).toBe(
      '{"a":true,"b":false,"c":null,"d":-7}',
    );
  });

  test('escapa las cadenas como JSON', () => {
    expect(canonicalJson('a"b\\c')).toBe('"a\\"b\\\\c"');
  });

  test('rechaza números no enteros', () => {
    expect(() => canonicalJson(1.5)).toThrow(/enteros/);
    expect(() => canonicalJson(Number.NaN)).toThrow(/enteros/);
  });

  test('rechaza texto no ASCII', () => {
    expect(() => canonicalJson('café')).toThrow(/ASCII/);
  });

  test('rechaza campos sin valor y tipos no soportados', () => {
    expect(() => canonicalJson({ a: undefined } as unknown as JsonValue)).toThrow(/sin valor/);
    expect(() => canonicalJson((() => 1) as unknown as JsonValue)).toThrow(/no soportado/);
  });
});

describe('base64url', () => {
  test('codifica sin relleno ni caracteres de URL reservados', () => {
    const bytes = Uint8Array.from([0xfb, 0xff, 0xbf]);
    expect(toBase64Url(bytes)).toBe('-_-_');
  });

  test('ida y vuelta con cualquier longitud', () => {
    for (const largo of [0, 1, 2, 3, 4, 31, 32, 64]) {
      const bytes = Uint8Array.from({ length: largo }, (_, i) => (i * 37 + 11) % 256);
      expect(Array.from(fromBase64Url(toBase64Url(bytes)))).toEqual(Array.from(bytes));
    }
  });

  test('rechaza longitudes y caracteres inválidos', () => {
    expect(() => fromBase64Url('abcde')).toThrow(/longitud/);
    expect(() => fromBase64Url('ab+c')).toThrow(/carácter/);
    expect(() => fromBase64Url('ab/d')).toThrow(/carácter/);
  });
});

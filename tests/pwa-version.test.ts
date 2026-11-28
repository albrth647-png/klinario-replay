import { describe, expect, test } from 'vitest';

import {
  TOKEN_PRECACHE,
  TOKEN_VERSION,
  crearPrecache,
  crearVersion,
  inyectarPrecache,
  inyectarVersion,
} from '../tools/pwa-version';

describe('versión automática del service worker', () => {
  test('combina la versión del paquete con el sello de build', () => {
    const ahora = new Date('2026-11-27T18:20:30.123Z');
    expect(crearVersion('1.0.0', ahora)).toBe('1.0.0-20261127182030123');
  });

  test('permite forzar una versión para CI', () => {
    const ahora = new Date('2026-11-27T18:20:30.123Z');
    expect(crearVersion('1.0.0', ahora, '  canal-pruebas  ')).toBe('canal-pruebas');
  });

  test('inyecta el token en todas sus apariciones', () => {
    const codigo = `const a = '${TOKEN_VERSION}';\nconst b = '${TOKEN_VERSION}';`;
    expect(inyectarVersion(codigo, '1.0.0-abc')).toBe("const a = '1.0.0-abc';\nconst b = '1.0.0-abc';");
  });

  test('deja intacto un código sin token', () => {
    expect(inyectarVersion('const VERSION = "1.0.0";', '1.0.0-abc')).toBe(
      'const VERSION = "1.0.0";',
    );
  });
});

describe('precache del build', () => {
  test('normaliza rutas, elimina duplicados y ordena', () => {
    expect(crearPrecache(['assets/b.js', './assets/a.js', 'assets/a.js', 'index.html'])).toBe(
      '["./assets/a.js","./assets/b.js","./index.html"]',
    );
  });

  test('sustituye el token del service worker', () => {
    expect(inyectarPrecache(`const SHELL = ${TOKEN_PRECACHE};`, ['index.html'])).toBe(
      'const SHELL = ["./index.html"];',
    );
  });
});

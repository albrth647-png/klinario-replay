import { describe, expect, test } from 'vitest';

import {
  ALFABETO,
  LARGO_CUERPO,
  checksumDe,
  formatear,
  generar,
  normalizar,
  validar,
} from '../src/referidos/codigo.ts';

describe('codigo de referido', () => {
  test('genera codigos validos y unicos en una tirada de 1000', () => {
    const vistos = new Set<string>();
    for (let i = 0; i < 1000; i += 1) {
      const codigo = generar();
      expect(validar(codigo)).toEqual({ ok: true, codigo });
      vistos.add(codigo);
    }
    // 32^6 combinaciones: en 1000 tiradas una colision es improbable pero no imposible.
    expect(vistos.size).toBeGreaterThan(995);
  });

  test('el formato es KL-CUERPO-CHECK y el alfabeto excluye I, L, O y U', () => {
    const codigo = generar();
    expect(codigo).toMatch(/^KL-[0-9A-Z]{6}-[0-9A-Z]$/);
    expect(ALFABETO).not.toMatch(/[ILOU]/);
    expect(LARGO_CUERPO).toBe(6);
  });

  test('acepta minusculas, espacios y guiones de mas', () => {
    const codigo = generar();
    const sucio = `  ${codigo.toLowerCase().replace(/-/g, ' ')}  `;
    expect(validar(sucio)).toEqual({ ok: true, codigo });
  });

  test('tolera los caracteres confundibles I, L y O', () => {
    const cuerpo = '7F3A2C';
    const check = checksumDe(cuerpo);
    // Se dicta por telefono: I por 1, O por 0.
    const dictado = `KL-${cuerpo}${check}`.replace(/1/g, 'I').replace(/0/g, 'O');
    const esperado = `KL-${cuerpo}-${check}`;
    expect(validar(dictado)).toEqual({ ok: true, codigo: esperado });
  });

  test('normaliza antes de comparar y no toca el prefijo KL', () => {
    expect(normalizar('kl-7f3a2c-q')).toBe('KL7F3A2CQ');
  });

  test('rechaza un checksum incorrecto', () => {
    const cuerpo = '7F3A2C';
    const bueno = checksumDe(cuerpo);
    const otro = ALFABETO[(ALFABETO.indexOf(bueno) + 1) % ALFABETO.length] as string;
    expect(validar(`KL-${cuerpo}-${otro}`)).toMatchObject({ ok: false, motivo: 'checksum' });
  });

  test('rechaza longitudes y prefijos incorrectos', () => {
    expect(validar('')).toMatchObject({ ok: false, motivo: 'vacio' });
    expect(validar('   ')).toMatchObject({ ok: false, motivo: 'vacio' });
    expect(validar('XX-7F3A2C-Q')).toMatchObject({ ok: false, motivo: 'formato' });
    expect(validar('KL-7F3A-Q')).toMatchObject({ ok: false, motivo: 'formato' });
    expect(validar('KL-7F3A2CQ9')).toMatchObject({ ok: false, motivo: 'formato' });
  });

  test('rechaza la U, que no existe en el alfabeto', () => {
    expect(validar('KL-7F3A2U-Q')).toMatchObject({ ok: false, motivo: 'caracteres' });
  });

  test('genera sin Z pero lee la Z legada como alias de 0 (N-004)', () => {
    // Con módulo 31, `Z` (31) y `0` (0) son congruentes: un `.lic` o snapshot
    // emitido antes de excluirla valida igual, porque `(i+1)·31 ≡ 0 (mod 31)`.
    expect(validar('KL-00000Z-0')).toEqual({ ok: true, codigo: 'KL-00000Z-0' });
    expect(checksumDe('00000Z')).toBe('0');
    for (let i = 0; i < 200; i += 1) {
      expect(generar().split('-')[1] as string).not.toContain('Z');
    }
  });

  test('detecta las 6 sustituciones de un caracter y las 5 transposiciones adyacentes', () => {
    const cuerpo = '7F3A2C';
    const check = checksumDe(cuerpo);

    // `Z` no es un símbolo del cuerpo (vale 31 ≡ 0 mod 31); se prueba aparte.
    const simbolos = ALFABETO.replace('Z', '');
    for (let i = 0; i < cuerpo.length; i += 1) {
      for (const otro of simbolos) {
        if (otro === cuerpo[i]) continue;
        const roto = cuerpo.slice(0, i) + otro + cuerpo.slice(i + 1);
        // Un unico caracter cambiado nunca debe producir un checksum valido.
        expect(checksumDe(roto)).not.toBe(check);
      }
    }

    for (let i = 0; i < cuerpo.length - 1; i += 1) {
      const a = cuerpo[i] as string;
      const b = cuerpo[i + 1] as string;
      if (a === b) continue;
      const cambiado = cuerpo.slice(0, i) + b + a + cuerpo.slice(i + 2);
      expect(checksumDe(cambiado)).not.toBe(check);
    }
  });

  test('formatear reconstruye el mismo codigo que generar', () => {
    const cuerpo = 'ABCDEF';
    expect(validar(formatear(cuerpo))).toEqual({ ok: true, codigo: `KL-${cuerpo}-${checksumDe(cuerpo)}` });
  });
});

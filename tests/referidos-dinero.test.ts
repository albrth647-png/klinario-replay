import { describe, expect, test } from 'vitest';

import { aUnidadesMinimas, alcanzaUmbral, comisionUsdt } from '../src/referidos/dinero.ts';

describe('dinero en USDT enteros', () => {
  test('la comision del 20 % se redondea al alza y da enteros (legacy; Fase 4 la sustituye por nivel)', () => {
    // 9,99 -> 1,998 -> 2 | 19,99 -> 3,998 -> 4 | 29,99 -> 5,998 -> 6
    expect(comisionUsdt('pulso')).toBe(2);
    expect(comisionUsdt('precision')).toBe(4);
    expect(comisionUsdt('arsenal')).toBe(6);
  });

  test('ninguna comision es fraccionaria ni menor que el 20 % exacto', () => {
    for (const plan of ['pulso', 'precision', 'arsenal'] as const) {
      const centavos = { pulso: 999, precision: 1999, arsenal: 2999 }[plan];
      const comision = comisionUsdt(plan);
      expect(Number.isInteger(comision)).toBe(true);
      // 20 % exacto, en centavos: comision*100 >= centavos/5
      expect(comision * 100).toBeGreaterThanOrEqual(centavos / 5);
      // y nunca mas de un USDT por encima
      expect(comision * 100 - centavos / 5).toBeLessThan(100);
    }
  });

  test('convierte USDT enteros a unidades minimas de 18 decimales', () => {
    expect(aUnidadesMinimas(10)).toBe(10_000_000_000_000_000_000n);
    expect(aUnidadesMinimas(2)).toBe(2_000_000_000_000_000_000n);
    expect(aUnidadesMinimas(0)).toBe(0n);
  });

  test('rechaza importes no enteros o negativos', () => {
    expect(() => aUnidadesMinimas(1.5)).toThrow();
    expect(() => aUnidadesMinimas(-1)).toThrow();
  });

  test('el umbral de pago es 10 USDT', () => {
    expect(alcanzaUmbral(9)).toBe(false);
    expect(alcanzaUmbral(10)).toBe(true);
    expect(alcanzaUmbral(12)).toBe(true);
  });
});

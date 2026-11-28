import { describe, expect, test } from 'vitest';

import { aUnidadesMinimas, alcanzaUmbral, comisionUsdt } from '../src/referidos/dinero.ts';

describe('dinero en USDT enteros', () => {
  test('la comision del 20 % se redondea al alza y da enteros', () => {
    // 9,99 -> 1,998 -> 2 | 25,47 -> 5,094 -> 6 | 44,96 -> 8,992 -> 9 | 77,92 -> 15,584 -> 16
    expect(comisionUsdt('1m')).toBe(2);
    expect(comisionUsdt('3m')).toBe(6);
    expect(comisionUsdt('6m')).toBe(9);
    expect(comisionUsdt('12m')).toBe(16);
  });

  test('ninguna comision es fraccionaria ni menor que el 20 % exacto', () => {
    for (const plan of ['1m', '3m', '6m', '12m'] as const) {
      const centavos = { '1m': 999, '3m': 2547, '6m': 4496, '12m': 7792 }[plan];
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

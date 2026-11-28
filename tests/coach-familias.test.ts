import { describe, expect, test } from 'vitest';

import type { Firma } from '../src/coach/tipos';
import { familiaDe, rejilla } from '../src/coach/familias';

function firma(tipo: Firma['tipo']): Firma {
  return {
    tipo,
    dir: 'alcista',
    toques: 3,
    pendienteATR: 0.4,
    ancla: 'P1',
    desvio: 0.1,
    span: 0.5,
    texto: `${tipo}|dir=alcista`,
  };
}

describe('familias de estrategia', () => {
  test('cada firma cae en una familia del §7', () => {
    expect(familiaDe(firma('TEND'))).toBe('F1');
    expect(familiaDe(firma('CANA'))).toBe('F2');
    expect(familiaDe(firma('HORI'))).toBe('F3');
    expect(familiaDe(firma('RANG'))).toBe('F5');
  });

  test('el abanico queda fuera de la v1', () => {
    expect(familiaDe(firma('ABAN'))).toBe('F4');
    expect(rejilla('F4')).toEqual([]);
  });

  test('cada familia respeta el límite de 120 combinaciones', () => {
    expect(rejilla('F1')).toHaveLength(72);
    expect(rejilla('F2')).toHaveLength(27);
    expect(rejilla('F3')).toHaveLength(27);
    expect(rejilla('F5')).toHaveLength(27);
    for (const familia of ['F1', 'F2', 'F3', 'F5'] as const) {
      expect(rejilla(familia).length).toBeLessThanOrEqual(120);
    }
  });

  test('la rejilla es determinista y sin duplicados', () => {
    for (const familia of ['F1', 'F2', 'F3', 'F5'] as const) {
      const grid = rejilla(familia);
      expect(rejilla(familia)).toEqual(grid);
      const claves = new Set(grid.map((p) => `${p.entrada}|${p.stop}|${p.salida}`));
      expect(claves.size).toBe(grid.length);
      for (const p of grid) {
        expect(p.familia).toBe(familia);
        expect(p.entrada.length).toBeGreaterThan(0);
        expect(p.stop.length).toBeGreaterThan(0);
        expect(p.salida.length).toBeGreaterThan(0);
      }
    }
  });

  test('la rejilla contiene exactamente los valores del §7.1', () => {
    const f1 = rejilla('F1');
    expect(new Set(f1.map((p) => p.entrada))).toEqual(
      new Set(['toque', 'cierre_tras_ruptura', 'retest']),
    );
    expect(new Set(f1.map((p) => p.stop))).toEqual(
      new Set(['ultimo_pivote', '0.5 ATR', '0.8 ATR', '1.0 ATR']),
    );
    expect(new Set(f1.map((p) => p.salida))).toEqual(
      new Set(['R 1.0', 'R 1.5', 'R 2.0', 'R 3.0', 'raya_opuesta', 'perder_raya']),
    );
  });
});

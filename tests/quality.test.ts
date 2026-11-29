import { describe, expect, test } from 'vitest';

import { qualityNote } from '../src/shared/quality';

const LIMPIO = { gaps: 0, duplicates: 0, invalid: 0, outOfOrder: false };

describe('qualityNote', () => {
  test('sin incidencias lo dice explícitamente', () => {
    const nota = qualityNote(LIMPIO);
    expect(nota.startsWith(' · ')).toBe(true);
    expect(nota).not.toMatch(/\d/);
  });

  test('suma cada incidencia con su plural', () => {
    const nota = qualityNote({ gaps: 2, duplicates: 1, invalid: 3, outOfOrder: true });
    expect(nota).toContain('2');
    expect(nota).toContain('1');
    expect(nota).toContain('3');
    // Cuatro incidencias => cuatro fragmentos separados por coma.
    expect(nota.split(',').length).toBeGreaterThanOrEqual(4);
  });

  test('una sola incidencia no arrastra las demás', () => {
    const soloHuecos = qualityNote({ ...LIMPIO, gaps: 1 });
    const soloDuplicados = qualityNote({ ...LIMPIO, duplicates: 1 });
    expect(soloHuecos).not.toBe(soloDuplicados);
    expect(soloHuecos.split(',').length).toBe(1);
  });

  test('el desorden no necesita cifra', () => {
    const nota = qualityNote({ ...LIMPIO, outOfOrder: true });
    expect(nota).not.toMatch(/\d/);
  });
});

import { describe, expect, test } from 'vitest';

import { analizarCoach, type OperacionCerrada } from '../src/coach/coach';

function ops(resultado: OperacionCerrada['resultado'], n: number): OperacionCerrada[] {
  return Array.from({ length: n }, () => ({ resultado }));
}

describe('analizarCoach', () => {
  test('con menos de 5 operaciones no inventa veredicto', () => {
    const a = analizarCoach(ops('ganada', 4));
    expect(a.estado).toBe('sin_muestra');
    expect(a.insight).toBeNull();
    expect(a.accion).toContain('1');
    expect(a.motivos).toContain('pocas_operaciones');
  });

  test('con 5 operaciones se activa en confianza orientativa', () => {
    const a = analizarCoach(ops('ganada', 5));
    expect(a.estado).toBe('orientativa');
    expect(a.confianza).toBe('orientativa');
    expect(a.insight).not.toBeNull();
    expect(a.accion).not.toBeNull();
  });

  test('la confianza sube con la muestra', () => {
    expect(analizarCoach(ops('ganada', 10)).confianza).toBe('provisional');
    expect(analizarCoach(ops('ganada', 30)).confianza).toBe('razonable');
    expect(analizarCoach(ops('ganada', 100)).confianza).toBe('consolidada');
  });

  test('es determinista: misma entrada, misma salida', () => {
    const entrada = [...ops('ganada', 6), ...ops('perdida', 4)];
    expect(analizarCoach(entrada)).toEqual(analizarCoach(entrada));
  });

  test('con más pérdidas que ganadas manda revisar el diario', () => {
    const a = analizarCoach([...ops('ganada', 1), ...ops('perdida', 4)]);
    expect(a.insight).toContain('Ganaste 1');
    expect(a.accion).toMatch(/revisa las pérdidas/i);
    expect(a.motivos).toContain('muestra_suficiente');
    expect(a.motivos).not.toContain('sin_perdidas');
  });

  test('con muestra empatada pide más datos y no ordena operar', () => {
    const entrada = [...ops('ganada', 5), ...ops('perdida', 5)];
    const a = analizarCoach(entrada);
    expect(a.accion).toMatch(/más muestra/i);
    expect(a.accion).not.toMatch(/compra|vende|abre|cierra posición/i);
  });
});

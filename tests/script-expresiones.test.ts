import { describe, expect, test } from 'vitest';
import { ErrorExpresion, evaluar } from '../src/script/expresiones';

const vars = {
  open: 100,
  high: 102,
  low: 99,
  close: 101,
  prev_close: 99.5,
  prev_open: 99.8,
  entrada: 101.2,
  stop: 99.9,
  ema30: 100.6,
  atr14: 1.4,
};

describe('script · expresiones', () => {
  test('respeta la precedencia y la asociatividad', () => {
    expect(evaluar('2 + 3 * 4', {})).toBe(14);
    expect(evaluar('(2 + 3) * 4', {})).toBe(20);
    expect(evaluar('10 - 2 - 3', {})).toBe(5);
    expect(evaluar('16 / 4 / 2', {})).toBe(2);
    expect(evaluar('-2 * 3', {})).toBe(-6);
    expect(evaluar('--2', {})).toBe(2);
  });

  test('evalúa las comparaciones a 1 o 0', () => {
    expect(evaluar('close > open', vars)).toBe(1);
    expect(evaluar('close < open', vars)).toBe(0);
    expect(evaluar('close >= 101', vars)).toBe(1);
    expect(evaluar('low <= 99', vars)).toBe(1);
    expect(evaluar('close == 101', vars)).toBe(1);
    expect(evaluar('close != 101', vars)).toBe(0);
  });

  test('combina con &&, || y !', () => {
    expect(evaluar('close > open && close > prev_close', vars)).toBe(1);
    expect(evaluar('close < open || close > prev_close', vars)).toBe(1);
    expect(evaluar('close < open && close > prev_close', vars)).toBe(0);
    expect(evaluar('!0', {})).toBe(1);
    expect(evaluar('!1', {})).toBe(0);
    expect(evaluar('!(close < open)', vars)).toBe(1);
  });

  test('evalúa el stop y el objetivo del contrato', () => {
    // El stop nunca queda por debajo del mínimo de la vela en un largo: manda el mínimo.
    expect(evaluar('min(low, entrada - 1.2*atr14)', vars)).toBe(99);
    expect(evaluar('max(high, entrada + 1.2*atr14)', vars)).toBeCloseTo(102.88, 10);
    expect(evaluar('entrada + 2*(entrada - stop)', vars)).toBeCloseTo(103.8, 10);
  });

  test('tolera espacios, saltos de línea y decimales', () => {
    expect(evaluar('  close\n>\topen  ', vars)).toBe(1);
    expect(evaluar('1.5 + .5', {})).toBe(2);
    expect(evaluar('1e2', {})).toBe(100);
  });

  test('una variable desconocida es un error, no un cero', () => {
    expect(() => evaluar('close > ema99', vars)).toThrow(ErrorExpresion);
    expect(() => evaluar('close > ema99', vars)).toThrow(/ema99/);
  });

  test('una expresión incompleta es un error', () => {
    for (const rota of ['', '   ', 'close >', '(close', 'min(close)', 'close open', '1 + * 2']) {
      expect(() => evaluar(rota, vars), rota).toThrow(ErrorExpresion);
    }
  });

  test('el error dice dónde falla', () => {
    try {
      evaluar('close > nope', vars);
      throw new Error('debería haber lanzado');
    } catch (error) {
      expect(error).toBeInstanceOf(ErrorExpresion);
      expect((error as ErrorExpresion).posicion).toBe(8);
    }
  });
});

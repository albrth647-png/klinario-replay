import { describe, expect, test } from 'vitest';

import {
  aplicarPago,
  ajustarReloj,
  calcularEntitlement,
  RegistryError,
  yaUsado,
} from '../src/license/entitlement';
import type { LicenseRegistry } from '../src/license/store';

const DIA = 86_400;
const AHORA = 1_800_000_000;

function registro(overrides: Partial<LicenseRegistry> = {}): LicenseRegistry {
  return {
    v: 1,
    usados: [],
    maxVisto: AHORA,
    firstRun: AHORA,
    derecho: null,
    ...overrides,
  };
}

describe('ajustarReloj', () => {
  test('usa la fecha real si el reloj no retrocedió', () => {
    const r = registro({ maxVisto: AHORA - 100 });
    expect(ajustarReloj(r, AHORA)).toEqual({ ahora: AHORA, alterado: false });
  });

  test('usa maxVisto si el reloj retrocedió más de un día', () => {
    const r = registro({ maxVisto: AHORA });
    expect(ajustarReloj(r, AHORA - 2 * DIA)).toEqual({ ahora: AHORA, alterado: true });
  });

  test('tolera diferencias de hasta un día', () => {
    const r = registro({ maxVisto: AHORA });
    expect(ajustarReloj(r, AHORA - DIA)).toEqual({ ahora: AHORA - DIA, alterado: false });
  });
});

describe('calcularEntitlement', () => {
  test('prueba activa da todo', () => {
    const r = registro({ firstRun: AHORA - 1 * DIA });
    const e = calcularEntitlement(r, AHORA);
    expect(e.estado).toBe('prueba');
    expect(e.puedeReplay).toBe(true);
    expect(e.puedeDescargar).toBe(true);
    expect(e.puedeExportar).toBe(true);
    expect(e.coachVisible).toBe(true);
    expect(e.diasRestantes).toBe(6);
  });

  test('prueba vencida pasa a lectura', () => {
    const r = registro({ firstRun: AHORA - 10 * DIA });
    const e = calcularEntitlement(r, AHORA);
    expect(e.estado).toBe('lectura');
    expect(e.puedeReplay).toBe(false);
    expect(e.puedeDescargar).toBe(false);
    expect(e.puedeExportar).toBe(false);
    expect(e.coachVisible).toBe(false);
    expect(e.puedeImportar).toBe(true);
  });

  test('licencia vigente da todo', () => {
    const r = registro({ derecho: { expiresAt: AHORA + 5 * DIA, plan: '1m' } });
    const e = calcularEntitlement(r, AHORA);
    expect(e.estado).toBe('licencia');
    expect(e.puedeReplay).toBe(true);
    expect(e.diasRestantes).toBe(5);
  });

  test('licencia vencida pasa a lectura', () => {
    const r = registro({ derecho: { expiresAt: AHORA - 1 * DIA, plan: '1m' } });
    const e = calcularEntitlement(r, AHORA);
    expect(e.estado).toBe('lectura');
    expect(e.puedeReplay).toBe(false);
  });

  test('reloj alterado alarga la prueba', () => {
    const r = registro({ firstRun: AHORA, maxVisto: AHORA });
    const e = calcularEntitlement(r, AHORA - 2 * DIA);
    expect(e.estado).toBe('prueba');
    expect(e.expiresAt).toBe(AHORA + 7 * DIA);
  });

  test('licencia vencida con firstRun dentro de la prueba sigue en lectura', () => {
    const r = registro({
      firstRun: AHORA - 2 * DIA,
      derecho: { expiresAt: AHORA - 1 * DIA, plan: '1m' },
    });
    const e = calcularEntitlement(r, AHORA);
    expect(e.estado).toBe('lectura');
  });
});

describe('aplicarPago', () => {
  test('extiende desde el vencimiento actual si no venció', () => {
    const r = registro({ derecho: { expiresAt: AHORA + 10 * DIA, plan: '1m' } });
    const nuevo = aplicarPago(r, { txid: 'tx1' }, '3m', AHORA);
    expect(nuevo.derecho?.expiresAt).toBe(AHORA + 10 * DIA + 90 * DIA);
    expect(nuevo.usados).toEqual(['tx1']);
  });

  test('extiende desde ahora si ya venció', () => {
    const r = registro({ derecho: { expiresAt: AHORA - 5 * DIA, plan: '1m' } });
    const nuevo = aplicarPago(r, { txid: 'tx2' }, '1m', AHORA);
    expect(nuevo.derecho?.expiresAt).toBe(AHORA + 30 * DIA);
  });

  test('prueba sin licencia empieza desde ahora', () => {
    const r = registro({ firstRun: AHORA - 1 * DIA });
    const nuevo = aplicarPago(r, { txid: 'tx3' }, '6m', AHORA);
    expect(nuevo.derecho?.expiresAt).toBe(AHORA + 180 * DIA);
  });

  test('rechaza un TXID repetido', () => {
    const r = registro({ usados: ['tx1'] });
    expect(() => aplicarPago(r, { txid: 'tx1' }, '1m', AHORA)).toThrow(RegistryError);
    try {
      aplicarPago(r, { txid: 'tx1' }, '1m', AHORA);
    } catch (e) {
      expect((e as RegistryError).code).toBe('YA_USADO');
    }
  });

  test('actualiza maxVisto si el reloj retrocedió', () => {
    const r = registro({ maxVisto: AHORA, firstRun: AHORA - 1 * DIA });
    const nuevo = aplicarPago(r, { txid: 'tx4' }, '1m', AHORA - 2 * DIA);
    expect(nuevo.maxVisto).toBe(AHORA);
  });

  test('yaUsado refleja la lista', () => {
    const r = registro({ usados: ['a', 'b'] });
    expect(yaUsado(r, 'a')).toBe(true);
    expect(yaUsado(r, 'z')).toBe(false);
  });
});

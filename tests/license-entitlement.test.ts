import { describe, expect, test } from 'vitest';

import {
  aplicarPago,
  aplicarToken,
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
  test('la licencia como gate ha desaparecido: siempre vigente', () => {
    const r = registro({ codigoPropio: 'KL-7F3A2C-Q', derecho: { expiresAt: AHORA + 5 * DIA, plan: '1m', motor: 2 } });
    const e = calcularEntitlement(r, AHORA);
    expect(e.estado).toBe('licencia');
    expect(e.puedeReplay).toBe(true);
    expect(e.puedeDescargar).toBe(true);
    expect(e.puedeExportar).toBe(true);
    expect(e.puedeImportar).toBe(true);
    expect(e.coachVisible).toBe(true);
    expect(e.codigoPropio).toBe('KL-7F3A2C-Q');
    expect(e.motor).toBe(2);
  });

  test('sin código guardado el campo queda ausente', () => {
    const e = calcularEntitlement(registro(), AHORA);
    expect('codigoPropio' in e).toBe(false);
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

describe('aplicarPago R2 y registro rico', () => {
  test('base = max(at del bloque, ahora, vencimiento actual)', () => {
    const r = registro({ derecho: { expiresAt: AHORA + 10 * DIA, plan: '1m' } });
    const nuevo = aplicarPago(
      r,
      { txid: '0xABC', net: 'bep20', at: AHORA + 20 * DIA, amount: '1' },
      '1m',
      AHORA,
    );
    expect(nuevo.derecho?.expiresAt).toBe(AHORA + 50 * DIA);
    expect(nuevo.usados).toEqual(['0xabc']);
    expect(nuevo.pagos?.[0]).toEqual({
      net: 'bep20',
      txid: '0xabc',
      amount: '1',
      at: AHORA + 20 * DIA,
      plan: '1m',
      expiresAt: AHORA + 50 * DIA,
    });
  });

  test('el vencimiento actual manda si es mayor que at y ahora', () => {
    const r = registro({ derecho: { expiresAt: AHORA + 10 * DIA, plan: '1m' } });
    const nuevo = aplicarPago(
      r,
      { txid: 'tx9', net: 'trc20', at: AHORA + 1 * DIA },
      '1m',
      AHORA,
    );
    expect(nuevo.derecho?.expiresAt).toBe(AHORA + 40 * DIA);
  });

  test('anti-replay ignora mayúsculas y el prefijo net:', () => {
    const r = registro({ usados: ['trc20:ABC'] });
    expect(yaUsado(r, 'abc')).toBe(true);
    expect(() => aplicarPago(r, { txid: 'ABC' }, '1m', AHORA)).toThrow(RegistryError);
  });
});

describe('aplicarToken', () => {
  test('conserva el motor firmado en el derecho', () => {
    const nuevo = aplicarToken(
      registro(),
      { expiresAt: AHORA + 30 * DIA, plan: '1m', motor: 3 },
      AHORA,
    );
    expect(nuevo.derecho?.motor).toBe(3);
  });

  test('registra los pays del token en usados y pagos', () => {
    const r = registro();
    const nuevo = aplicarToken(
      r,
      {
        expiresAt: AHORA + 30 * DIA,
        plan: '1m',
        pays: [{ net: 'trc20', txid: 'TX1', amount: '9990000', at: AHORA }],
      },
      AHORA,
    );
    expect(nuevo.usados).toEqual(['tx1']);
    expect(nuevo.pagos).toHaveLength(1);
    expect(nuevo.pagos?.[0].txid).toBe('tx1');
  });

  test('rechaza un token que reusa un pago ya registrado', () => {
    const r = registro({ usados: ['tx1'] });
    expect(() =>
      aplicarToken(
        r,
        {
          expiresAt: AHORA + 30 * DIA,
          plan: '1m',
          pays: [{ net: 'trc20', txid: 'tx1', amount: '1', at: AHORA }],
        },
        AHORA,
      ),
    ).toThrow(RegistryError);
  });
});

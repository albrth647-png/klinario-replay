import { describe, expect, test } from 'vitest';

import type { Geometria } from '../src/coach/tipos';
import { firmaDe, hashFirma, type BucketsFirma } from '../src/coach/firma';

function geo(over: Partial<Geometria> = {}): Geometria {
  return {
    id: 'd',
    tipo: 'trendLine',
    anclas: [
      { bar: 5, precio: 100.3, time: 1 },
      { bar: 25, precio: 102.3, time: 2 },
    ],
    pendienteATR: 0.42,
    toques: 3,
    barrasToque: [5, 15, 25],
    desvio: 0.08,
    span: 20,
    atr: 0.227,
    anchoATR: 0,
    bordeAlto: null,
    bordeBajo: null,
    intencion: null,
    valida: true,
    motivo: null,
    ...over,
  };
}

const TOTAL = 40;

describe('firma: formato y buckets', () => {
  test('produce la tupla estable del §6.1', () => {
    const firma = firmaDe(geo(), TOTAL);
    expect(firma).not.toBeNull();
    expect(firma!.texto).toBe('TEND|dir=alcista|toques=3|pend=+0.40|ancla=P1|desv=0.10|span=0.50');
    expect(firma!.tipo).toBe('TEND');
    expect(firma!.dir).toBe('alcista');
    expect(firma!.toques).toBe(3);
    expect(firma!.pendienteATR).toBeCloseTo(0.4, 10);
    expect(firma!.desvio).toBeCloseTo(0.1, 10);
    expect(firma!.span).toBeCloseTo(0.5, 10);
  });

  test('dos pendientes en el mismo bucket dan la misma firma', () => {
    expect(firmaDe(geo({ pendienteATR: 0.44 }), TOTAL)!.texto).toBe(
      firmaDe(geo({ pendienteATR: 0.4 }), TOTAL)!.texto,
    );
    expect(firmaDe(geo({ pendienteATR: 0.44 }), TOTAL)!.texto).not.toBe(
      firmaDe(geo({ pendienteATR: 0.56 }), TOTAL)!.texto,
    );
  });

  test('marca la dirección bajista y la lateral', () => {
    expect(firmaDe(geo({ pendienteATR: -0.42 }), TOTAL)!.texto).toContain('dir=bajista');
    expect(firmaDe(geo({ pendienteATR: -0.42 }), TOTAL)!.texto).toContain('pend=-0.40');
    expect(firmaDe(geo({ tipo: 'horizontalLine', pendienteATR: 0 }), TOTAL)!.texto).toContain(
      'HORI|dir=lateral',
    );
  });

  test('un bucket que redondea a cero no se escribe como −0.00', () => {
    const firma = firmaDe(geo({ pendienteATR: -0.01 }), TOTAL)!;
    expect(firma.pendienteATR).toBe(0);
    expect(firma.texto).toContain('pend=0.00');
    expect(firma.texto).not.toContain('-0.00');
  });

  test('agrupa los toques por encima de ocho', () => {
    const firma = firmaDe(geo({ toques: 12, barrasToque: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }), TOTAL);
    expect(firma!.toques).toBe(8);
    expect(firma!.texto).toContain('toques=8+');
  });

  test('el ancla se numera desde el toque más reciente', () => {
    const firma = firmaDe(geo({ barrasToque: [2, 9, 20], anclas: [{ bar: 5, precio: 1, time: 1 }, { bar: 20, precio: 2, time: 2 }] }), TOTAL);
    expect(firma!.ancla).toBe('P1');
    const vieja = firmaDe(geo({ barrasToque: [2, 9, 20], anclas: [{ bar: 2, precio: 1, time: 1 }, { bar: 4, precio: 2, time: 2 }] }), TOTAL);
    expect(vieja!.ancla).toBe('P3');
  });

  test('los tipos de intención no tienen firma de familia', () => {
    expect(firmaDe(geo({ tipo: 'riskReward', valida: true }), TOTAL)).toBeNull();
    expect(firmaDe(geo({ tipo: 'arrow', valida: true }), TOTAL)).toBeNull();
  });

  test('una geometría descartada no tiene firma', () => {
    expect(firmaDe(geo({ valida: false, motivo: 'dibujo_vertical' }), TOTAL)).toBeNull();
  });

  test('sin toques el ancla es una mecha y la dirección no se inventa', () => {
    const firma = firmaDe(geo({ toques: 0, barrasToque: [], pendienteATR: 0 }), TOTAL);
    expect(firma).not.toBeNull();
    expect(firma!.ancla).toBe('mecha');
    expect(firma!.toques).toBe(0);
    expect(firma!.texto).toContain('dir=lateral');
    expect(firma!.texto).toContain('toques=0');
  });
});

describe('hash de la firma', () => {
  test('es SHA-256 y determinista', async () => {
    const texto = 'TEND|dir=alcista|toques=3|pend=+0.40|ancla=P1|desv=0.10|span=0.50';
    const a = await hashFirma(texto);
    const b = await hashFirma(texto);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashFirma(`${texto} `)).not.toBe(a);
  });
});

describe('buckets exportados', () => {
  test('son los del §6.1', () => {
    const buckets: BucketsFirma = {
      pendiente: 0.1,
      desvio: 0.05,
      span: 0.05,
      alesc: 0.05,
    };
    expect(buckets).toEqual({ pendiente: 0.1, desvio: 0.05, span: 0.05, alesc: 0.05 });
  });
});

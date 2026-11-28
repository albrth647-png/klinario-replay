import { describe, expect, test } from 'vitest';

import { permisosDe } from '../src/license/gates';
import { calcularEntitlement, type Entitlement } from '../src/license/entitlement';
import type { LicenseRegistry } from '../src/license/store';

function derecho(over: Partial<Entitlement> = {}): Entitlement {
  return {
    estado: 'prueba',
    expiresAt: 0,
    diasRestantes: 7,
    puedeReplay: true,
    puedeDescargar: true,
    puedeExportar: true,
    puedeImportar: true,
    coachVisible: true,
    ...over,
  };
}

describe('permisosDe', () => {
  test('sin derecho legible todo lo premium queda cerrado', () => {
    const p = permisosDe(null);
    expect(p.replay).toBe(false);
    expect(p.descargar).toBe(false);
    expect(p.exportar).toBe(false);
    expect(p.coachVisible).toBe(false);
    expect(p.lectura).toBe(true);
  });

  test('la prueba y la licencia abren todo', () => {
    for (const estado of ['prueba', 'licencia'] as const) {
      const p = permisosDe(derecho({ estado }));
      expect(p).toMatchObject({
        replay: true,
        descargar: true,
        exportar: true,
        coachVisible: true,
        lectura: false,
      });
    }
  });

  test('el modo lectura cierra replay, descarga, exportación y coach', () => {
    const p = permisosDe(
      derecho({
        estado: 'lectura',
        puedeReplay: false,
        puedeDescargar: false,
        puedeExportar: false,
        coachVisible: false,
      }),
    );
    expect(p).toMatchObject({
      replay: false,
      descargar: false,
      exportar: false,
      coachVisible: false,
      lectura: true,
    });
  });

  test('un registro corrupto acaba en modo lectura, nunca en licencia', () => {
    const ahora = 1_800_000_000;
    const corrupto: LicenseRegistry = {
      v: 1,
      usados: [],
      maxVisto: ahora,
      firstRun: ahora - 40 * 86_400,
      // Vencimiento ilegible: cualquier comparación con él es falsa.
      derecho: { expiresAt: Number.NaN, plan: '1m' },
    };
    const e = calcularEntitlement(corrupto, ahora);
    expect(e.estado).toBe('lectura');
    expect(permisosDe(e)).toMatchObject({
      replay: false,
      descargar: false,
      exportar: false,
      coachVisible: false,
      lectura: true,
    });
  });

  test('un derecho incompleto no abre nada por accidente', () => {
    const p = permisosDe({ estado: 'licencia' } as Entitlement);
    expect(p.replay).toBe(false);
    expect(p.descargar).toBe(false);
    expect(p.exportar).toBe(false);
    expect(p.coachVisible).toBe(false);
    expect(p.lectura).toBe(false);
  });
});

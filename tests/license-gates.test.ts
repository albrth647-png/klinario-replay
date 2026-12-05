import { describe, expect, test } from 'vitest';

import { permisosDe } from '../src/pago/gates';
import type { Entitlement } from '../src/pago/entitlement';

describe('permisosDe', () => {
  test('la licencia como gate ha desaparecido: todo está disponible', () => {
    for (const derecho of [null, { estado: 'lectura' } as Entitlement, { estado: 'prueba' } as Entitlement]) {
      const p = permisosDe(derecho);
      expect(p).toMatchObject({
        replay: true,
        descargar: true,
        exportar: true,
        coachVisible: true,
        lectura: false,
      });
    }
  });
});

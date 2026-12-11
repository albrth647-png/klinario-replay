import { describe, expect, test } from 'vitest';

import { montoEsperado, PLANES } from '../src/shared/pago/plans';
import type { Net, PlanId } from '../src/shared/pago/types';

const DOC: Record<PlanId, { trc20: string; bep20: string }> = {
  pulso: { trc20: '9990000', bep20: '9990000000000000000' },
  precision: { trc20: '19990000', bep20: '19990000000000000000' },
  arsenal: { trc20: '29990000', bep20: '29990000000000000000' },
};

describe('planes', () => {
  test('los montos coinciden con la tabla de planes por nivel', () => {
    for (const plan of Object.keys(DOC) as PlanId[]) {
      for (const net of ['trc20', 'bep20'] as Net[]) {
        expect(montoEsperado(plan, net).toString()).toBe(DOC[plan][net]);
      }
    }
  });

  test('los días son los del plan', () => {
    expect(PLANES.pulso.dias).toBe(30);
    expect(PLANES.precision.dias).toBe(30);
    expect(PLANES.arsenal.dias).toBe(30);
  });

});

import { describe, expect, test } from 'vitest';

import { montoEsperado, PLANES } from '../src/shared/pago/plans';
import type { Net, PlanId } from '../src/shared/pago/types';

const DOC: Record<PlanId, { trc20: string; bep20: string }> = {
  '1m': { trc20: '9990000', bep20: '9990000000000000000' },
  '3m': { trc20: '25470000', bep20: '25470000000000000000' },
  '6m': { trc20: '44960000', bep20: '44960000000000000000' },
  '12m': { trc20: '77920000', bep20: '77920000000000000000' },
};

describe('planes', () => {
  test('los montos coinciden con la tabla del §8', () => {
    for (const plan of Object.keys(DOC) as PlanId[]) {
      for (const net of ['trc20', 'bep20'] as Net[]) {
        expect(montoEsperado(plan, net).toString()).toBe(DOC[plan][net]);
      }
    }
  });

  test('los días son los del plan', () => {
    expect(PLANES['1m'].dias).toBe(30);
    expect(PLANES['3m'].dias).toBe(90);
    expect(PLANES['6m'].dias).toBe(180);
    expect(PLANES['12m'].dias).toBe(365);
  });

});

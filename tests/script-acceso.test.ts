import { describe, expect, test } from 'vitest';

import { tieneScript } from '../src/script/acceso';

describe('script · acceso (desbloqueado)', () => {
  test('el script está disponible sin derecho', () => {
    expect(tieneScript(null)).toBe(true);
  });

  test('el script está disponible con cualquier derecho', () => {
    expect(tieneScript({})).toBe(true);
  });
});

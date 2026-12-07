import { describe, expect, test } from 'vitest';

import {
  atestiguar,
  datosDelDispositivo,
  firmar,
  hayAtestacion,
} from '../src/identidad/atestacion';

describe('identidad: puente de atestación', () => {
  test('en web no hay atestación', () => {
    expect(hayAtestacion()).toBe(false);
  });

  test('sin APK las llamadas devuelven null en vez de reventar', async () => {
    const challenge = new Uint8Array(32).fill(7);

    await expect(atestiguar(challenge)).resolves.toBeNull();
    await expect(firmar(challenge)).resolves.toBeNull();
    await expect(datosDelDispositivo()).resolves.toBeNull();
  });
});

import 'fake-indexeddb/auto';

import { describe, expect, test } from 'vitest';

import { aplicarToken } from '../src/license/entitlement';
import { cargarRegistro, guardarRegistro, registroVacio, type LicenseRegistry } from '../src/license/store';

const AHORA = 1_800_000_000;

function registro(extra: Partial<LicenseRegistry> = {}): LicenseRegistry {
  return { ...registroVacio(AHORA), ...extra };
}

describe('codigo propio del comprador', () => {
  test('aplicarToken guarda el codigo_propio del .lic', () => {
    const nuevo = aplicarToken(
      registro(),
      { expiresAt: AHORA + 90 * 86_400, plan: '3m', codigo_propio: 'KL-7F3A2C-Q' },
      AHORA,
    );
    expect(nuevo.codigoPropio).toBe('KL-7F3A2C-Q');
  });

  test('un token sin codigo propio no borra el que ya habia', () => {
    const conCodigo = registro({ codigoPropio: 'KL-7F3A2C-Q' });
    const nuevo = aplicarToken(conCodigo, { expiresAt: AHORA + 30 * 86_400, plan: '1m' }, AHORA);
    expect(nuevo.codigoPropio).toBe('KL-7F3A2C-Q');
  });

  test('un token con otro codigo no pisa el que el usuario ya compartio', () => {
    const conCodigo = registro({ codigoPropio: 'KL-7F3A2C-Q' });
    const nuevo = aplicarToken(
      conCodigo,
      { expiresAt: AHORA + 90 * 86_400, plan: '3m', codigo_propio: 'KL-BXV1YM-N' },
      AHORA,
    );
    expect(nuevo.codigoPropio).toBe('KL-7F3A2C-Q');
  });

  test('el registro lo conserva tras guardar y volver a cargar', async () => {
    const conCodigo = registro({
      codigoPropio: 'KL-7F3A2C-Q',
      derecho: { expiresAt: AHORA + 90 * 86_400, plan: '3m' },
    });
    await guardarRegistro(conCodigo);
    const leido = await cargarRegistro(AHORA);
    expect(leido.codigoPropio).toBe('KL-7F3A2C-Q');
  });

  test('sin codigo guardado el campo queda ausente, no vacio', async () => {
    await guardarRegistro(registro());
    const leido = await cargarRegistro(AHORA);
    expect(leido.codigoPropio).toBeUndefined();
    expect('codigoPropio' in leido).toBe(false);
  });
});

import { describe, expect, test } from 'vitest';

import { crearHwid, HWID_CLAVE } from '../src/features/pago/hwid';

function almacen(inicial: string | null = null) {
  const datos = new Map<string, string>();
  if (inicial !== null) datos.set(HWID_CLAVE, inicial);
  return {
    getItem: (clave: string) => datos.get(clave) ?? null,
    setItem: (clave: string, valor: string) => {
      datos.set(clave, valor);
    },
    datos,
  };
}

describe('hwid', () => {
  test('genera 32 hex y lo persiste', () => {
    const a = almacen();
    const id = crearHwid(a);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(a.datos.get(HWID_CLAVE)).toBe(id);
  });

  test('reutiliza el valor guardado', () => {
    const a = almacen('0123456789abcdef0123456789abcdef');
    expect(crearHwid(a)).toBe('0123456789abcdef0123456789abcdef');
  });

  test('ignora un valor guardado inválido', () => {
    const a = almacen('no-es-hex');
    const id = crearHwid(a);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(id).not.toBe('no-es-hex');
  });

  test('sin almacén sigue siendo estable en memoria', () => {
    expect(crearHwid(null)).toBe(crearHwid(null));
  });
});

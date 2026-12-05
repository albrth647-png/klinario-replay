import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, test, vi } from 'vitest';
import { setMeta } from '../src/data/db';

vi.mock('../src/identidad/atestacion', () => ({
  hayAtestacion: () => true,
  atestiguar: vi.fn(async () => ({ alias: 'a', cadena: ['CERT'], nivel: 'tee' as const })),
  datosDelDispositivo: vi.fn(async () => ({
    ssaid: 'ssaid-1',
    sdk: 30,
    fabricante: 'X',
    modelo: 'Y',
  })),
}));

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

const { verificarConPanel, leerIdentidad, necesitaReatestiguar, CLAVE_IDENTIDAD } =
  await import('../src/identidad/panel');

describe('identidad · panel', () => {
  beforeEach(async () => {
    fetchMock.mockReset();
    await setMeta(CLAVE_IDENTIDAD, null);
  });

  test('registra el equipo cuando el panel responde bien', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ nonce: 'bm9uY2U' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          clave: 'abc123',
          pubkey: 'PUB',
          nivel: 'tee',
          huellaHoja: 'AA:BB',
          compartidas: [],
        }),
      });

    const resultado = await verificarConPanel('http://panel.test');
    expect(resultado.ok).toBe(true);
    if (resultado.ok) {
      expect(resultado.identidad.clave).toBe('abc123');
      expect(resultado.identidad.pubkey).toBe('PUB');
      expect(resultado.identidad.ssaid).toBe('ssaid-1');
    }

    const guardada = await leerIdentidad();
    expect(guardada?.clave).toBe('abc123');
  });

  test('devuelve motivo si el panel rechaza la atestación', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ nonce: 'bm9uY2U' }) })
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ ok: false, motivo: 'raiz-no-confiable' }),
      });

    const resultado = await verificarConPanel('http://panel.test');
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.motivo).toBe('raiz-no-confiable');
  });

  test('devuelve motivo si el nonce no se puede obtener', async () => {
    fetchMock.mockRejectedValueOnce(new Error('red caída'));
    const resultado = await verificarConPanel('http://panel.test');
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.motivo).toBe('red caída');
  });

  test('necesita re-atestiguar si no hay identidad guardada', async () => {
    expect(await necesitaReatestiguar()).toBe(true);
  });
});

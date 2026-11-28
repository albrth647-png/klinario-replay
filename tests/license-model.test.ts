import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { crearBus } from '../src/app/bus';
import type { Hechos } from '../src/app/events';
import type { AppCtx, EstadoApp } from '../src/app/ports';
import { crearStore } from '../src/app/state';
import {
  derechoVigente,
  leerEstado,
  permisosVigentes,
  refrescarDerecho,
} from '../src/features/license/model';
import type { Entitlement } from '../src/license/entitlement';
import { borrarRegistro } from '../src/license/store';

function derecho(over: Partial<Entitlement> = {}): Entitlement {
  return {
    estado: 'licencia',
    expiresAt: 1_900_000_000,
    diasRestantes: 30,
    puedeReplay: true,
    puedeDescargar: true,
    puedeExportar: true,
    puedeImportar: true,
    coachVisible: true,
    ...over,
  };
}

function contexto(): AppCtx {
  const estado = crearStore<EstadoApp>({
    dataset: null,
    derecho: null,
    vista: 'inicio',
    pendingCorporate: [],
  });
  const bus = crearBus<Hechos>();
  return { estado, bus } as unknown as AppCtx;
}

beforeEach(async () => {
  await borrarRegistro();
});

describe('modelo de licencia', () => {
  test('sin derecho, todo lo premium queda cerrado', () => {
    const ctx = contexto();
    expect(derechoVigente(() => ctx)).toBeNull();
    expect(permisosVigentes(() => ctx)).toMatchObject({
      replay: false,
      descargar: false,
      exportar: false,
      coachVisible: false,
      lectura: true,
    });
  });

  test('con derecho vigente, los permisos salen de él', () => {
    const ctx = contexto();
    ctx.estado.set({ derecho: derecho() });
    expect(permisosVigentes(() => ctx)).toMatchObject({
      replay: true,
      descargar: true,
      exportar: true,
      coachVisible: true,
      lectura: false,
    });
  });

  test('refrescar guarda el derecho y emite license:changed', async () => {
    const ctx = contexto();
    const oyente = vi.fn();
    ctx.bus.on('license:changed', oyente);

    await refrescarDerecho(() => ctx);

    expect(oyente).toHaveBeenCalledTimes(1);
    expect(oyente.mock.calls[0][0].derecho.estado).toBe('prueba');
    expect(ctx.estado.get().derecho?.estado).toBe('prueba');
  });

  test('leerEstado devuelve el entitlement calculado', async () => {
    const e = await leerEstado();
    expect(e.estado).toBe('prueba');
    expect(e.diasRestantes).toBeGreaterThan(0);
  });
});

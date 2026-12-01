import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../src/features/license/view', () => ({
  estadoLicencia: vi.fn(async () => ({ estado: 'lectura' })),
  abrirLicencia: vi.fn(async (_onCambio?: () => void) => null),
}));

import type { Entitlement } from '../src/license/entitlement';
import * as vista from '../src/features/license/view';
import { crearLicencia } from '../src/features/license/orchestrator';
import { ctxFalso, instalarGlobales, type NodoFalso } from './ayuda/fakes';

type Espias = Record<string, ReturnType<typeof vi.fn>>;

function licencia(estado: Entitlement['estado'], extra: Partial<Entitlement> = {}): Entitlement {
  return { estado, ...extra } as Entitlement;
}

describe('licencia', () => {
  let entorno: ReturnType<typeof instalarGlobales>;

  beforeEach(() => {
    entorno = instalarGlobales();
    vi.mocked(vista.estadoLicencia).mockReset();
    vi.mocked(vista.estadoLicencia).mockResolvedValue(licencia('lectura'));
    vi.mocked(vista.abrirLicencia).mockReset();
    vi.mocked(vista.abrirLicencia).mockResolvedValue(null);
  });

  afterEach(() => {
    entorno.quitar();
    vi.restoreAllMocks();
  });

  test('la vista de licencia pinta prueba, licencia y lectura', async () => {
    const ctx = ctxFalso();
    const lic = crearLicencia(() => ctx);
    const estadoEl = entorno.doc.getElementById('licViewEstado') as unknown as NodoFalso;
    const detalleEl = entorno.doc.getElementById('licViewDetalle') as unknown as NodoFalso;

    vi.mocked(vista.estadoLicencia).mockResolvedValue(licencia('prueba', { diasRestantes: 4 }));
    await lic.renderVista();
    expect(estadoEl.textContent).not.toBe('');
    expect(detalleEl.textContent).toContain('4');

    vi.mocked(vista.estadoLicencia).mockResolvedValue(licencia('licencia', { expiresAt: 1_900_000_000 }));
    await lic.renderVista();
    expect(estadoEl.textContent).not.toBe('');

    vi.mocked(vista.estadoLicencia).mockResolvedValue(licencia('lectura'));
    await lic.renderVista();
    expect(estadoEl.textContent).not.toBe('');
  });

  test('si la lectura falla, la vista muestra el modo local sin romperse', async () => {
    const ctx = ctxFalso();
    vi.mocked(vista.estadoLicencia).mockRejectedValue(new Error('registro roto'));

    await crearLicencia(() => ctx).renderVista();

    expect(
      (entorno.doc.getElementById('licViewEstado') as unknown as NodoFalso).textContent,
    ).not.toBe('');
    expect(
      (entorno.doc.getElementById('licViewDetalle') as unknown as NodoFalso).textContent,
    ).not.toBe('');
  });

  test('sin los nodos de la vista no intenta pintar', async () => {
    const ctx = ctxFalso();
    vi.spyOn(entorno.doc, 'getElementById').mockReturnValue(null);

    await expect(crearLicencia(() => ctx).renderVista()).resolves.toBeUndefined();
    expect(vista.estadoLicencia).not.toHaveBeenCalled();
  });

  test('abrir la licencia relee el derecho y emite license:changed', async () => {
    const ctx = ctxFalso();
    const hechos: Array<Entitlement | null> = [];
    ctx.bus.on('license:changed', (dato) => hechos.push(dato.derecho));
    vi.mocked(vista.estadoLicencia).mockResolvedValue(licencia('licencia', { expiresAt: 1_900_000_000 }));
    // El mock de `abrirLicencia` invoca el callback que recibe, como haría la
    // vista real tras un pago verificado.
    vi.mocked(vista.abrirLicencia).mockImplementation(async (onCambio?: () => void) => {
      onCambio?.();
      return null;
    });
    const lic = crearLicencia(() => ctx);

    await lic.abrir();

    await vi.waitFor(() => expect(hechos).toHaveLength(1));
    expect(ctx.estado.get().derecho?.estado).toBe('licencia');
  });

  test('un fallo al releer deja modo lectura, nunca acceso total', async () => {
    const ctx = ctxFalso();
    ctx.estado.set({ derecho: licencia('licencia', { expiresAt: 1_900_000_000 }) });
    vi.mocked(vista.estadoLicencia).mockRejectedValue(new Error('sin registro'));
    vi.mocked(vista.abrirLicencia).mockImplementation(async (onCambio?: () => void) => {
      onCambio?.();
      return null;
    });
    const lic = crearLicencia(() => ctx);

    await lic.abrir();

    await vi.waitFor(() => expect(ctx.estado.get().derecho).toBeNull());
    expect(lic.derecho()).toBeNull();
  });

  test('la API delega en el modelo y en el diálogo', async () => {
    const ctx = ctxFalso();
    const ent = licencia('prueba', { diasRestantes: 2 });
    ctx.estado.set({ derecho: ent });
    const lic = crearLicencia(() => ctx);

    expect(lic.derecho()).toBe(ent);
    expect(lic.permisos()).toBeDefined();
    await expect(lic.estado()).resolves.toBeDefined();
    await lic.refrescar();
    expect(ctx.bus.oyentes('license:changed')).toBe(0);
    await lic.abrir();

    expect(vista.abrirLicencia).toHaveBeenCalled();
  });
});

import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, test, vi } from 'vitest';

/**
 * F-002: `verificarYRegistrar` guardaba el pendiente fuera del `try`, así que un
 * rechazo de `setMeta` dejaba el mensaje en «esperando…», el botón «Cancelar»
 * visible y el `AbortController` sin limpiar. El test hace fallar el guardado y
 * comprueba que la UI vuelve a su estado reposado.
 */
const fallo = vi.hoisted(() => ({ alGuardar: false, borrar: false, yaUsado: false }));

vi.mock('../src/data/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/data/db')>();
  return {
    ...real,
    async setMeta(clave: string, valor: unknown): Promise<void> {
      if (fallo.alGuardar) throw new Error('cuota agotada');
      if (fallo.borrar && valor === null) throw new Error('cuota agotada');
      return real.setMeta(clave, valor);
    },
  };
});

vi.mock('../src/license/chain', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/license/chain')>();
  return {
    ...real,
    async verificarPago(...args: Parameters<typeof real.verificarPago>) {
      if (fallo.yaUsado) {
        throw new real.ChainError('YA_USADO', 'Esta transacción ya se usó en este equipo');
      }
      return real.verificarPago(...args);
    },
  };
});

const { abrirLicencia } = await import('../src/features/license/view.ts');

type Oyente = (ev?: unknown) => unknown;

type NodoFalso = {
  hidden: boolean;
  textContent: string;
  value: string;
  title: string;
  style: Record<string, string>;
  oyentes: Record<string, Oyente>;
  addEventListener: (tipo: string, fn: Oyente) => void;
  setAttribute: (nombre: string, valor: string) => void;
  removeAttribute: (nombre: string) => void;
  focus: () => void;
};

function crearNodo(): NodoFalso {
  const nodo: NodoFalso = {
    hidden: false,
    textContent: '',
    value: '',
    title: '',
    style: {},
    oyentes: {},
    addEventListener(tipo, fn) {
      nodo.oyentes[tipo] = fn;
    },
    setAttribute() {},
    removeAttribute() {},
    focus() {},
  };
  return nodo;
}

/**
 * DOM mínimo: solo lo que toca el diálogo de licencia. `nodo(selector)` crea el
 * nodo la primera vez y lo reutiliza, como haría `querySelector` con el marcado.
 */
function instalarDom(): (selector: string) => NodoFalso {
  const nodos = new Map<string, NodoFalso>();
  const nodo = (selector: string): NodoFalso => {
    const existente = nodos.get(selector);
    if (existente) return existente;
    const nuevo = crearNodo();
    nodos.set(selector, nuevo);
    return nuevo;
  };

  const dialogo = {
    id: '',
    className: '',
    innerHTML: '',
    open: false,
    addEventListener() {},
    querySelector: (selector: string) => nodo(selector),
    querySelectorAll: () => [],
    showModal() {
      dialogo.open = true;
    },
    close() {
      dialogo.open = false;
    },
    remove() {},
  };

  vi.stubGlobal('document', {
    body: {
      appendChild() {},
      contains: () => false,
    },
    createElement: () => dialogo,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  });
  vi.stubGlobal('location', {
    href: 'https://klinario.test/',
    origin: 'https://klinario.test',
    pathname: '/',
  });

  return nodo;
}

describe('licencia: el pendiente no deja la UI colgada', () => {
  beforeEach(() => {
    fallo.alGuardar = false;
    fallo.borrar = false;
    fallo.yaUsado = false;
  });

  test('si falla el guardado del pendiente, «Cancelar» se oculta y el mensaje cambia', async () => {
    const nodo = instalarDom();
    // El diálogo lee los selectores al construirse (`actualizarDatos`): se
    // rellenan antes para que el marcado falso tenga un plan y una red válidos.
    nodo('#licPlan').value = '1m';
    nodo('#licNet').value = 'bep20';
    await abrirLicencia();

    nodo('#licTxid').value = `0x${'a'.repeat(64)}`;

    fallo.alGuardar = true;
    nodo('#licVerificar').oyentes.click?.();

    // El rechazo es inmediato: dos vueltas de macrotarea bastan.
    await new Promise((resolver) => setTimeout(resolver, 500));

    expect(nodo('#licCancelar').hidden).toBe(true);
    expect(nodo('#licMsg').textContent).toBe('cuota agotada');
  });

  test('si falla la limpieza del pendiente tras YA_USADO, el mensaje final igual se escribe', async () => {
    const nodo = instalarDom();
    nodo('#licPlan').value = '1m';
    nodo('#licNet').value = 'bep20';
    await abrirLicencia();

    nodo('#licTxid').value = `0x${'b'.repeat(64)}`;
    fallo.yaUsado = true;
    fallo.borrar = true;
    nodo('#licVerificar').oyentes.click?.();

    await new Promise((resolver) => setTimeout(resolver, 500));

    expect(nodo('#licCancelar').hidden).toBe(true);
    expect(nodo('#licMsg').textContent).toContain('ya se usó');
  });
});

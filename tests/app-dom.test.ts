import { describe, expect, test, vi } from 'vitest';

import { crearNodos, porId, texto } from '../src/app/dom';

function docFalso(): { getElementById: (id: string) => unknown; ids: string[] } {
  const ids: string[] = [];
  return {
    ids,
    getElementById(id: string) {
      ids.push(id);
      return { id } as unknown as HTMLElement;
    },
  };
}

describe('porId', () => {
  test('resuelve el nodo contra el documento dado', () => {
    const doc = docFalso();
    expect(porId('chart', doc as unknown as Document).id).toBe('chart');
  });
});

describe('texto', () => {
  test('escribe texto plano', () => {
    const nodo = { textContent: '' };
    texto(nodo, 'EURUSD');
    expect(nodo.textContent).toBe('EURUSD');
  });

  test('no interpreta marcado: lo deja literal', () => {
    const nodo = { textContent: '' };
    texto(nodo, '<img src=x onerror=alert(1)>');
    expect(nodo.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  test('ignora un nodo ausente en vez de lanzar', () => {
    expect(() => texto(null, 'nada')).not.toThrow();
    expect(() => texto(undefined, 'nada')).not.toThrow();
  });
});

describe('crearNodos', () => {
  test('resuelve los ids del marcado estático', () => {
    const doc = docFalso();
    const nodos = crearNodos(doc as unknown as Document);
    expect(nodos.chart).toEqual({ id: 'chart' } as unknown as HTMLElement);
    expect(nodos.file).toEqual({ id: 'file' } as unknown as HTMLElement);
    expect(nodos.cmdkList).toEqual({ id: 'cmdkList' } as unknown as HTMLElement);
    expect(doc.ids).toContain('btnPick');
    expect(doc.ids).toContain('dlForm');
  });

  test('no repite consultas: una por nodo al arrancar', () => {
    const doc = docFalso();
    const getElementById = vi.spyOn(doc, 'getElementById');
    crearNodos(doc as unknown as Document);
    const llamadas = getElementById.mock.calls.length;
    expect(llamadas).toBe(new Set(doc.ids).size);
  });
});

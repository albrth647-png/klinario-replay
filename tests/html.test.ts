import { describe, expect, test } from 'vitest';

import { escapeAttr, escapeHtml } from '../src/shared/html';

describe('escapeHtml', () => {
  test('escapa los caracteres peligrosos', () => {
    expect(escapeHtml('<img src=x onerror=alert(1)>')).toBe(
      '&lt;img src=x onerror=alert(1)&gt;',
    );
    expect(escapeHtml(`a&b"c'd`)).toBe('a&amp;b&quot;c&#39;d');
  });

  test('devuelve cadena vacía para null/undefined', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
  });

  test('convierte números y otros tipos a texto', () => {
    expect(escapeHtml(42)).toBe('42');
  });

  test('no altera texto seguro', () => {
    expect(escapeHtml('EURUSD 1.0850')).toBe('EURUSD 1.0850');
  });

  test('un símbolo malicioso no puede cerrar la etiqueta ni el atributo', () => {
    const simbolo = '"><img src=x onerror=alert(1)>';
    const enTexto = `<b>${escapeHtml(simbolo)}</b>`;
    const enAtributo = `<button data-sym="${escapeAttr(simbolo)}">`;
    expect(enTexto).not.toContain('<img');
    expect(escapeAttr(simbolo)).not.toContain('"');
    expect(enTexto).toBe('<b>&quot;&gt;&lt;img src=x onerror=alert(1)&gt;</b>');
    expect(enAtributo).toBe(
      '<button data-sym="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;">',
    );
  });
});

describe('escapeAttr', () => {
  test('escapa igual que el texto, incluidas comillas', () => {
    expect(escapeAttr(`EURUSD'"><`)).toBe('EURUSD&#39;&quot;&gt;&lt;');
  });
});

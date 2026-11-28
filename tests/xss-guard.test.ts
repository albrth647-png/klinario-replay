import { readFileSync } from 'node:fs';

import { describe, expect, test } from 'vitest';

/**
 * Guarda estática de los sumideros HTML de `main.ts`.
 *
 * `main.ts` pinta con `innerHTML` y no tiene DOM en los tests, así que el
 * riesgo real es que una plantilla nueva olvide escapar un dato externo
 * (símbolo importado, nombre remoto, campo del puente MT5). Aquí se fija cada
 * sumidero conocido: si alguien vuelve a interpolar el valor en crudo, el test
 * falla y el E2E de `tools/verificar.py` ya no es la única red.
 */
const FUENTE = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');

const SUMIDEROS: Array<{ nombre: string; crudo: string; escapado: string }> = [
  {
    nombre: 'símbolo en la ficha del activo',
    crudo: '${t(\'ops.instrumento\')} · ${spec.symbol}</p>',
    escapado: "${t('ops.instrumento')} · ${escapeHtml(spec.symbol)}</p>",
  },
  {
    nombre: 'moneda de la ficha',
    crudo: '${sessionLabel(spec)} · ${spec.currency}</p>',
    escapado: '${sessionLabel(spec)} · ${escapeHtml(spec.currency)}</p>',
  },
  {
    nombre: 'valor editable de la ficha',
    crudo: 'value="${spec[key]}"',
    escapado: 'value="${escapeAttr(spec[key])}"',
  },
  {
    nombre: 'moneda del portfolio',
    crudo: '<span>${c}→${accountCurrency}</span>',
    escapado:
      '<span>${escapeHtml(c)}→${escapeHtml(accountCurrency)}</span>',
  },
  {
    nombre: 'tipo de cambio guardado',
    crudo: 'value="${fxRates[c] ?? \'\'}"',
    escapado: 'value="${escapeAttr(fxRates[c] ?? \'\')}"',
  },
  {
    nombre: 'motivo de cierre',
    crudo: '<span class="tag">${t.reason}</span>',
    escapado: '<span class="tag">${escapeHtml(t.reason)}</span>',
  },
  {
    nombre: 'símbolo en la biblioteca',
    crudo: '<b>${d.symbol}</b>',
    escapado: '<b>${escapeHtml(d.symbol)}</b>',
  },
  {
    nombre: 'símbolo en el borrado de la biblioteca',
    crudo: 'data-del="${d.symbol}"',
    escapado: 'data-del="${escapeAttr(d.symbol)}"',
  },
  {
    nombre: 'licencia del dataset',
    crudo: 'title="${d.license.name}',
    escapado: 'title="${escapeAttr(d.license.name)}',
  },
  {
    nombre: 'resultado remoto de descarga',
    crudo: 'data-symbol="${item.symbol}"',
    escapado: 'data-symbol="${escapeAttr(item.symbol)}"',
  },
  {
    nombre: 'etiqueta remota de descarga',
    crudo: '<span>${item.label}</span>',
    escapado: '<span>${escapeHtml(item.label)}</span>',
  },
  {
    nombre: 'URL del puente MT5',
    crudo: 'value="${cfg?.bridgeUrl',
    escapado: 'value="${escapeAttr(cfg?.bridgeUrl',
  },
  {
    nombre: 'credenciales del puente MT5',
    crudo: 'value="${cfg?.login',
    escapado: 'value="${escapeAttr(cfg?.login',
  },
  {
    nombre: 'símbolos del bróker en el paso 2',
    crudo: 'data-sym="${s}"',
    escapado: 'data-sym="${escapeAttr(s)}"',
  },
  {
    nombre: 'símbolo del bróker en la descarga',
    crudo: '<span>${sym}</span>',
    escapado: '<span>${escapeHtml(sym)}</span>',
  },
  {
    nombre: 'tarjeta de inicio',
    crudo: '<h2>${c.title}</h2>',
    escapado: '<h2>${escapeHtml(c.title)}</h2>',
  },
  {
    nombre: 'etiqueta del buscador rápido',
    crudo: '">${it.label}<small>',
    escapado: '">${escapeHtml(it.label)}<small>',
  },
];

describe('sumideros HTML de main.ts', () => {
  for (const { nombre, crudo, escapado } of SUMIDEROS) {
    test(`${nombre} escapa el dato`, () => {
      expect(FUENTE).not.toContain(crudo);
      expect(FUENTE).toContain(escapado);
    });
  }

  test('main.ts usa el helper compartido', () => {
    expect(FUENTE).toContain("from './shared/html'");
  });
});

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

/**
 * Guarda estática de los sumideros HTML de `src/`.
 *
 * El código que pinta con `innerHTML` no tiene DOM en los tests, y con el
 * refactor cambia de archivo (ahora en las vistas de `features`). Por
 * eso la guarda mira **todo** `src/` y fija cada sumidero conocido por su
 * fragmento crudo y su fragmento escapado: si una plantilla vuelve a
 * interpolar un dato externo sin escapar, falla aquí y no solo en el E2E.
 */
function archivosFuente(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((ruta) => ruta.endsWith('.ts'))
    .map((ruta) => join(dir, ruta));
}

const FUENTES = archivosFuente('src');
const TODO = FUENTES.map((ruta) => readFileSync(ruta, 'utf8')).join('\n');

const SUMIDEROS: Array<{ nombre: string; crudo: string; escapado: string }> = [
  {
    nombre: 'símbolo en la ficha del activo',
    crudo: "${t('ops.instrumento')} · ${spec.symbol}</p>",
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
    escapado: '<span>${escapeHtml(c)}→${escapeHtml(accountCurrency)}</span>',
  },
  {
    nombre: 'tipo de cambio guardado',
    crudo: "value=\"${fxRates[c] ?? ''}\"",
    escapado: "value=\"${escapeAttr(fxRates[c] ?? '')}\"",
  },
  {
    nombre: 'motivo de cierre',
    crudo: '<span class="tag">${trade.reason}</span>',
    escapado: '<span class="tag">${escapeHtml(trade.reason)}</span>',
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
    // Tras S5-1 las credenciales nunca se interpolan en el HTML: los campos
    // de login y contraseña se renderizan vacíos a propósito.
    nombre: 'credenciales del puente MT5',
    crudo: 'value="${cfg?.login',
    escapado: 'id="mt5Password" type="password" value=""',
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
  {
    // S5-12: statCard interpolaba label y value sin escapar; hoy son textos
    // propios (i18n y números formateados), pero la tarjeta no debe fiarse.
    nombre: 'tarjeta estadística del diario (etiqueta)',
    crudo: '<span>${label}</span>',
    escapado: '<span>${escapeHtml(label)}</span>',
  },
  {
    nombre: 'tarjeta estadística del diario (valor)',
    crudo: 'strong class="${tone ?? \'\'}">${value}</strong>',
    escapado: 'strong class="${tone ?? \'\'}">${escapeHtml(value)}</strong>',
  },
];

describe('sumideros HTML', () => {
  for (const { nombre, crudo, escapado } of SUMIDEROS) {
    test(`${nombre} escapa el dato`, () => {
      expect(TODO).not.toContain(crudo);
      expect(TODO).toContain(escapado);
    });
  }

  test('el HTML que pinta la app usa el helper compartido', () => {
    expect(TODO).toMatch(/from '\.{1,2}(\/\.\.)*\/shared\/html'/);
  });
});

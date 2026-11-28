import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

/**
 * Guarda de la Fase 4: la app no recarga la página para cambiar de datos.
 *
 * La única recarga legítima es la del service worker al aplicar una versión
 * nueva (`src/pwa/actualizacion.ts`), que no tiene nada que ver con el flujo
 * de datasets. Si alguien vuelve a meter un `location.reload()` en una feature,
 * este test lo caza aunque el E2E no llegue a esa rama.
 */
const PERMITIDOS = new Set(['pwa/actualizacion.ts']);

function fuentes(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((ruta) => ruta.endsWith('.ts'))
    .map((ruta) => ruta.split('\\').join('/'));
}

describe('sin recargas de página', () => {
  test('solo el service worker puede recargar', () => {
    const infractores = fuentes('src')
      .filter((ruta) => !PERMITIDOS.has(ruta))
      .filter((ruta) => readFileSync(join('src', ruta), 'utf8').includes('location.reload'));

    expect(infractores).toEqual([]);
  });
});

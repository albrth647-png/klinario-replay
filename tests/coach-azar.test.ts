import { describe, expect, test } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  bootstrapConfianza,
  canonico,
  hashCanonico,
  hashTexto,
  mulberry32,
  semilla,
} from '../src/coach/azar';

describe('azar: PRNG', () => {
  test('la misma semilla da la misma secuencia', () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    for (let k = 0; k < 20; k++) expect(a()).toBe(b());
  });

  test('semillas distintas dan secuencias distintas', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    expect(a()).not.toBe(b());
  });

  test('siempre devuelve números en [0, 1)', () => {
    const rng = mulberry32(7);
    for (let k = 0; k < 1000; k++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('azar: semilla y hash', () => {
  test('la semilla es estable y de 32 bits', () => {
    const s = semilla('1|datos|dibujo|aleatorio');
    expect(s).toBe(semilla('1|datos|dibujo|aleatorio'));
    expect(Number.isInteger(s)).toBe(true);
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThan(2 ** 32);
  });

  test('la semilla son los primeros 32 bits de SHA-256', () => {
    const texto = 'motor|datos|dibujo|bootstrap';
    expect(semilla(texto)).toBe(Number.parseInt(hashTexto(texto).slice(0, 8), 16) >>> 0);
  });

  test('textos distintos dan semillas distintas', () => {
    expect(semilla('a')).not.toBe(semilla('b'));
  });
});

describe('azar: JSON canónico', () => {
  test('ordena las claves sin importar el orden de inserción', () => {
    expect(canonico({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } })).toBe(
      canonico({ a: { c: [3, { e: 5, f: 4 }], d: 2 }, b: 1 }),
    );
  });

  test('el hash canónico coincide con el mismo contenido reordenado', () => {
    expect(hashCanonico({ x: 1, y: 2 })).toBe(hashCanonico({ y: 2, x: 1 }));
  });

  test('el hash cambia si cambia un valor', () => {
    expect(hashCanonico({ x: 1 })).not.toBe(hashCanonico({ x: 2 }));
  });

  test('conserva el orden de los arrays', () => {
    expect(canonico([2, 1])).not.toBe(canonico([1, 2]));
  });
});

describe('azar: bootstrap', () => {
  test('todas positivas da confianza 1', () => {
    expect(bootstrapConfianza([1, 2, 3, 4, 5], 200, mulberry32(1))).toBe(1);
  });

  test('todas negativas da confianza 0', () => {
    expect(bootstrapConfianza([-1, -2, -3], 200, mulberry32(1))).toBe(0);
  });

  test('sin valores no hay confianza', () => {
    expect(bootstrapConfianza([], 200, mulberry32(1))).toBe(0);
  });

  test('es reproducible y queda entre 0 y 1', () => {
    const valores = [2, -1, 0.5, -0.5, 1.5, -2];
    const a = bootstrapConfianza(valores, 500, mulberry32(99));
    const b = bootstrapConfianza(valores, 500, mulberry32(99));
    expect(a).toBe(b);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
  });
});

describe('azar: prohibición de Math.random', () => {
  test('ningún módulo del coach usa Math.random', () => {
    const dir = join(__dirname, '..', 'src', 'coach');
    const archivos = readdirSync(dir).filter((f) => f.endsWith('.ts'));
    const llamada = /Math\s*\.\s*random\s*\(/;
    const culpables = archivos.filter((f) => llamada.test(readFileSync(join(dir, f), 'utf8')));
    expect(culpables).toEqual([]);
  });
});

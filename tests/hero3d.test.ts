import { describe, expect, test } from 'vitest';

import { crearParticulas, crearVelas, proyectar, suavizar } from '../src/brand/scene';

describe('crearVelas', () => {
  test('produce la cantidad pedida y siempre con mechas válidas', () => {
    const velas = crearVelas(12);
    expect(velas).toHaveLength(12);
    for (const v of velas) {
      expect(v.mechaAlta).toBeGreaterThanOrEqual(Math.max(v.abierto, v.cerrado));
      expect(v.mechaBaja).toBeLessThanOrEqual(Math.min(v.abierto, v.cerrado));
      expect(v.ancho).toBeGreaterThan(0);
    }
  });

  test('es determinista: misma semilla, misma escena', () => {
    expect(crearVelas(8, 42)).toEqual(crearVelas(8, 42));
    expect(crearVelas(8, 42)).not.toEqual(crearVelas(8, 43));
  });

  test('ordena las velas de izquierda a derecha', () => {
    const velas = crearVelas(10);
    for (let i = 1; i < velas.length; i++) {
      expect(velas[i]!.x).toBeGreaterThan(velas[i - 1]!.x);
    }
  });
});

describe('proyectar', () => {
  test('el origen cae a la derecha del centro para dejar sitio al titular', () => {
    const p = proyectar(0, 0, 0, 800, 400, 0);
    expect(p.x).toBeGreaterThan(400);
    expect(p.y).toBeCloseTo(200, 5);
  });

  test('lo que está más lejos se proyecta más pequeño', () => {
    const cerca = proyectar(0, 0, -0.5, 800, 400, 0);
    const lejos = proyectar(0, 0, 1.5, 800, 400, 0);
    expect(cerca.escala).toBeGreaterThan(lejos.escala);
  });

  test('un punto más alto se dibuja más arriba en pantalla', () => {
    const bajo = proyectar(0, -0.5, 0, 800, 400, 0);
    const alto = proyectar(0, 0.5, 0, 800, 400, 0);
    expect(alto.y).toBeLessThan(bajo.y);
  });

  test('el giro desplaza la escena sin romper la proyección', () => {
    const recto = proyectar(1, 0, 0, 800, 400, 0);
    const girado = proyectar(1, 0, 0, 800, 400, 0.5);
    expect(girado.x).not.toBeCloseTo(recto.x, 3);
    expect(Number.isFinite(girado.y)).toBe(true);
  });
});

describe('suavizar', () => {
  test('acota la entrada entre 0 y 1', () => {
    expect(suavizar(-2)).toBe(0);
    expect(suavizar(2)).toBe(1);
  });

  test('es monótona y simétrica en el punto medio', () => {
    expect(suavizar(0.25)).toBeLessThan(suavizar(0.75));
    expect(suavizar(0.5)).toBeCloseTo(0.5, 6);
  });
});

describe('crearParticulas', () => {
  test('crea la cantidad pedida dentro del volumen de la escena', () => {
    const particulas = crearParticulas(20);
    expect(particulas).toHaveLength(20);
    for (const p of particulas) {
      expect(p.x).toBeGreaterThanOrEqual(-1.4);
      expect(p.x).toBeLessThanOrEqual(1.4);
      expect(p.radio).toBeGreaterThan(0);
      expect(p.velocidad).toBeGreaterThan(0);
    }
  });

  test('es determinista', () => {
    expect(crearParticulas(5, 9)).toEqual(crearParticulas(5, 9));
  });
});

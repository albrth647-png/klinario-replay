/**
 * Matemática de la escena del hero: proyección en perspectiva, serie de velas,
 * partículas y curva de avance del haz. Vive aparte del renderizador para poder
 * probarse sin un canvas real.
 */

export interface Vela {
  x: number;
  abierto: number;
  cerrado: number;
  mechaAlta: number;
  mechaBaja: number;
  ancho: number;
  z: number;
}

export interface Proyeccion {
  x: number;
  y: number;
  escala: number;
  profundidad: number;
}

export interface Particula {
  x: number;
  y: number;
  z: number;
  radio: number;
  velocidad: number;
  fase: number;
}

const FOCO = 3.2;
const CAMARA = 4.6;

/** Generador congruencial: la escena es idéntica en cada arranque. */
function generador(semilla: number): () => number {
  let estado = semilla >>> 0;
  return () => {
    estado = (estado * 1664525 + 1013904223) >>> 0;
    return estado / 4294967296;
  };
}

/**
 * Proyecta un punto del espacio de la escena a píxeles. El centro se desplaza a
 * la derecha para dejar el lado izquierdo libre al titular.
 */
export function proyectar(
  x: number,
  y: number,
  z: number,
  ancho: number,
  alto: number,
  giro: number,
): Proyeccion {
  const cos = Math.cos(giro);
  const sin = Math.sin(giro);
  const rx = x * cos - z * sin;
  const rz = x * sin + z * cos;
  const escala = FOCO / (CAMARA + rz);
  // En móvil el gráfico baja a la franja inferior para no pelear con el texto;
  // en escritorio se centra a la derecha y gana tamaño.
  const compacto = ancho < 560;
  // Escalas independientes: el ancho encaja la serie completa y el alto llena
  // el banner, sin que las velas se salgan por los lados.
  const unidadX = compacto ? ancho * 0.48 : Math.min(ancho * 0.34, alto * 0.7);
  const unidadY = compacto ? alto * 0.62 : alto * 0.68;
  return {
    x: ancho * (compacto ? 0.5 : 0.66) + rx * escala * unidadX,
    y: alto * 0.5 - y * escala * unidadY + rz * escala * unidadY * 0.16,
    escala,
    profundidad: rz,
  };
}

/** Serie alcista con retrocesos: el aspecto de un gráfico real, no de ruido. */
export function crearVelas(cantidad = 34, semilla = 20261126): Vela[] {
  const azar = generador(semilla);
  const velas: Vela[] = [];
  const paso = 3.3 / cantidad;
  let nivel = -0.6;

  for (let i = 0; i < cantidad; i++) {
    nivel += 0.04 + (azar() - 0.45) * 0.2;
    nivel = Math.max(-0.8, Math.min(0.85, nivel));
    const amplitud = 0.07 + azar() * 0.17;
    const abierto = nivel;
    const cerrado = nivel + (azar() - 0.42) * amplitud;
    const alto = Math.max(abierto, cerrado);
    const bajo = Math.min(abierto, cerrado);

    velas.push({
      x: -1.65 + i * paso,
      abierto,
      cerrado,
      mechaAlta: alto + azar() * 0.1,
      mechaBaja: bajo - azar() * 0.1,
      ancho: paso * 0.58,
      z: ((i % 3) - 1) * 0.05 + azar() * 0.02,
    });
    nivel = cerrado;
  }
  return velas;
}

export function crearParticulas(cantidad = 34, semilla = 771): Particula[] {
  const azar = generador(semilla);
  const particulas: Particula[] = [];
  for (let i = 0; i < cantidad; i++) {
    particulas.push({
      x: -1.4 + azar() * 2.8,
      y: -0.8 + azar() * 1.9,
      z: -0.5 + azar() * 1.6,
      radio: 0.5 + azar() * 1.6,
      velocidad: 0.02 + azar() * 0.06,
      fase: azar() * Math.PI * 2,
    });
  }
  return particulas;
}

/** Curva suave para que el haz acelere y frene como un replay de verdad. */
export function suavizar(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

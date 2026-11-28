/**
 * Firma geométrica: convierte una `Geometria` en una tupla estable y comparable.
 *
 * Los números se agrupan en buckets (§6.2) para que dos personas que dibujan
 * «lo mismo» —con los extremos a unos píxeles de distancia— obtengan la misma
 * firma, y para que la firma no cambie con el zoom ni con la temporalidad.
 *
 * Módulo puro: sin DOM, sin red y sin `Math.random`.
 */

import type { Firma, Geometria, TipoFirma } from './tipos';

/** Ancho de cada bucket, en las unidades del §6.1. */
export const BUCKETS = {
  pendiente: 0.1,
  desvio: 0.05,
  span: 0.05,
  alesc: 0.05,
} as const;

export type BucketsFirma = typeof BUCKETS;

const TIPO_FIRMA: Record<string, TipoFirma> = {
  trendLine: 'TEND',
  parallelChannel: 'CANA',
  horizontalLine: 'HORI',
  rectangle: 'RANG',
};

function aBucket(valor: number, paso: number): number {
  const bruto = Math.round(valor / paso) * paso;
  const limpio = Object.is(bruto, -0) ? 0 : bruto;
  return Number(limpio.toFixed(10));
}

function direccion(pendienteATR: number): Firma['dir'] {
  if (pendienteATR > 0) return 'alcista';
  if (pendienteATR < 0) return 'bajista';
  return 'lateral';
}

function conSigno(valor: number): string {
  const texto = valor.toFixed(2);
  return valor > 0 ? `+${texto}` : texto;
}

function toquesTexto(toques: number): string {
  return toques >= 8 ? '8+' : String(toques);
}

/**
 * Qué pivote sirvió de ancla, numerado desde el toque más reciente: `P1` es el
 * último toque, `P4` el cuarto. Se toma el toque más cercano a la última ancla
 * del dibujo; si la línea no toca ningún pivote, el ancla es una mecha.
 */
function anclaDe(geo: Geometria): string {
  if (!geo.barrasToque.length) return 'mecha';

  const referencia = Math.max(...geo.anclas.map((a) => a.bar));
  let cercano = 0;
  let mejorDistancia = Number.POSITIVE_INFINITY;
  geo.barrasToque.forEach((bar, indice) => {
    const distancia = Math.abs(bar - referencia);
    if (distancia < mejorDistancia) {
      mejorDistancia = distancia;
      cercano = indice;
    }
  });

  let puesto = 0;
  const ordenadas = geo.barrasToque
    .map((bar, indice) => ({ bar, indice }))
    .sort((a, b) => b.bar - a.bar);
  for (let i = 0; i < ordenadas.length; i++) {
    if (ordenadas[i]!.indice === cercano) {
      puesto = i + 1;
      break;
    }
  }
  return `P${Math.min(Math.max(puesto, 1), 4)}`;
}

/**
 * Firma de un dibujo, o `null` si el dibujo no tiene familia: geometría
 * descartada, tipo fuera del vocabulario o herramienta de intención
 * (`riskReward` y `arrow` se validan por su regla declarada, §7.6).
 */
export function firmaDe(geo: Geometria, totalBarras: number): Firma | null {
  if (!geo.valida) return null;
  const tipo = TIPO_FIRMA[geo.tipo];
  if (!tipo) return null;

  const dir = direccion(geo.pendienteATR);
  const pendienteATR = aBucket(geo.pendienteATR, BUCKETS.pendiente);
  const desvio = aBucket(geo.desvio, BUCKETS.desvio);
  const span = aBucket(geo.span / Math.max(1, totalBarras), BUCKETS.span);
  const toques = Math.min(geo.toques, 8);
  const ancla = anclaDe(geo);

  const texto = [
    tipo,
    `dir=${dir}`,
    `toques=${toquesTexto(geo.toques)}`,
    `pend=${conSigno(pendienteATR)}`,
    `ancla=${ancla}`,
    `desv=${desvio.toFixed(2)}`,
    `span=${span.toFixed(2)}`,
  ].join('|');

  return { tipo, dir, toques, pendienteATR, ancla, desvio, span, texto };
}

/** SHA-256 en hexadecimal de la firma, para comparar sin guardar el texto. */
export async function hashFirma(texto: string): Promise<string> {
  const datos = new TextEncoder().encode(texto);
  const digest = await crypto.subtle.digest('SHA-256', datos);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

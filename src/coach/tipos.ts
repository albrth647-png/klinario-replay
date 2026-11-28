import type { AnchorPoint } from '@tradecanvas/commons';

export const TIPOS_ACEPTADOS = [
  'trendLine',
  'horizontalLine',
  'parallelChannel',
  'rectangle',
  'riskReward',
  'arrow',
] as const;

export type TipoAceptado = (typeof TIPOS_ACEPTADOS)[number];

export function esTipoAceptado(tipo: string): tipo is TipoAceptado {
  return (TIPOS_ACEPTADOS as readonly string[]).includes(tipo);
}

export type MotivoDescarte =
  | 'tipo_no_aceptado'
  | 'anclas_insuficientes'
  | 'anclas_mismo_tiempo'
  | 'fuera_de_rango'
  | 'sin_barras'
  | 'dibujo_vertical'
  | 'dibujo_sin_toques'
  | 'dibujo_forzado'
  | 'rango_invalido'
  | 'geometria_no_implementada';

export type DibujoEntrada = {
  id: string;
  type: string;
  anchors: AnchorPoint[];
  /** Ajustes propios de la herramienta (por ejemplo `rewardRatio`). */
  options?: Record<string, unknown>;
};

export type AnclaMapeada = {
  bar: number;
  precio: number;
  time: number;
};

/** Lo que el dibujo declara querer hacer, sin inferencia (§7.6). */
export type IntencionDibujo =
  | {
      clase: 'riesgoBeneficio';
      entrada: number;
      stop: number;
      objetivo: number;
      direccion: 'larga' | 'corta';
      ratio: number;
    }
  | {
      clase: 'flecha';
      desde: number;
      hasta: number;
      direccion: 'larga' | 'corta';
    };

export type Geometria = {
  id: string;
  tipo: string;
  anclas: AnclaMapeada[];
  pendienteATR: number;
  toques: number;
  barrasToque: number[];
  desvio: number;
  /** Separación entre anclas, en barras. */
  span: number;
  atr: number;
  /** Anchura del canal en ATR (solo `parallelChannel`); 0 en el resto. */
  anchoATR: number;
  /** Bordes del rango (solo `rectangle`); `null` en el resto. */
  bordeAlto: number | null;
  bordeBajo: number | null;
  intencion: IntencionDibujo | null;
  valida: boolean;
  motivo: MotivoDescarte | null;
};

/** Familias de estrategia del §7. */
export type Familia = 'F1' | 'F2' | 'F3' | 'F4' | 'F5';

/** Tipo normalizado que encabeza la firma (§6.1). */
export type TipoFirma = 'TEND' | 'CANA' | 'HORI' | 'RANG' | 'ABAN';

export type Firma = {
  tipo: TipoFirma;
  dir: 'alcista' | 'bajista' | 'lateral';
  toques: number;
  pendienteATR: number;
  ancla: string;
  desvio: number;
  span: number;
  /** Forma estable y comparable: `TEND|dir=...|toques=...|...` */
  texto: string;
};

/** Una combinación concreta de la rejilla de una familia. */
export type ParametrosEstrategia = {
  familia: Familia;
  entrada: string;
  stop: string;
  salida: string;
};

/** Dibujo tal y como lo entrega el chart (subconjunto que usa el coach). */
export type DibujoChart = {
  id: string;
  type: string;
  anchors: AnchorPoint[];
  options?: Record<string, unknown>;
  meta?: Record<string, unknown>;
};

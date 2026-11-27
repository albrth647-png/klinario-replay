import type { Net } from '../types';

/** Pago comprobado contra la cadena. `amount` va en unidades mínimas. */
export type PagoVerificado = {
  net: Net;
  txid: string;
  amount: bigint;
  /** Segundos Unix del bloque que contiene la transacción. */
  at: number;
  from: string;
};

/** `fetch` inyectable: los tests no tocan la red. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type OpcionesCadena = {
  fetch?: FetchLike;
  /** Dirección de cobro; por defecto, la del binario. */
  direccion?: string;
  /** TXID ya usados en este equipo (normalizados); rechaza `YA_USADO`. */
  usados?: readonly string[];
  /** Reintentos mientras falta finalidad (`FALTA_FINALIDAD`). */
  maxIntentos?: number;
  /** Espera base entre reintentos, ms. */
  esperaMs?: number;
  /** `sleep` inyectable para tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Cancelación. */
  signal?: AbortSignal;
};

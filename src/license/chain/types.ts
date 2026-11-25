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
};

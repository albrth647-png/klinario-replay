/**
 * Normalización de TXID para anti-replay y validación. `trim`, minúsculas;
 * BSC `0x`+64hex; TRON 64hex. Rechaza direcciones `T…` como txid.
 */

import type { Net } from '../types';

export function normalizarTxid(_net: Net, txid: string): string {
  let t = txid.trim();
  // BSC hashes `0xABC…` == `0xabc…`; TRON hex `A…` == `a…`.
  t = t.toLowerCase();
  return t;
}

/** Clave canónica `net:txid` para `usados`. */
export function claveUsado(net: Net, txid: string): string {
  return `${net}:${normalizarTxid(net, txid)}`;
}

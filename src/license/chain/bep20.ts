/**
 * Verificación de un pago USDT BEP-20.
 *
 * BSC tiene finalidad determinista (BEP-126), así que se compara el bloque de
 * la transacción con el bloque `finalized`. Nada de "15 confirmaciones".
 * Todo monto se maneja como `BigInt`: 18 decimales no caben en un `Number`.
 */

import { DIRECCIONES } from '../config.ts';
import { ChainError } from './errors.ts';
import { hexABigInt, normalizaHex, ultimos40 } from './hex.ts';
import type { FetchLike, OpcionesCadena, PagoVerificado } from './types.ts';

export const CONTRATO_BEP20 = '0x55d398326f99059fF775485246999027B3197955';
export const URL_BSC = 'https://bsc-dataseed.bnbchain.org';

const CONTRATO = normalizaHex(CONTRATO_BEP20);
const TEMA_TRANSFER = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

type LogBsc = { address?: string; topics?: string[]; data?: string };

type Recibo = {
  status?: string;
  blockNumber?: string;
  logs?: LogBsc[];
} | null;

type Bloque = { number?: string; timestamp?: string } | null;

type RespuestaRpc<T> = { result?: T; error?: { message?: string } };

export async function verificarBep20(
  txid: string,
  esperado: bigint,
  opciones: OpcionesCadena = {},
): Promise<PagoVerificado> {
  const fetchRed = opciones.fetch ?? fetch;
  const signal = opciones.signal;

  if (signal?.aborted) {
    throw new ChainError('RED', 'Verificación cancelada');
  }

  const recibo = await rpc<Recibo>(fetchRed, 'eth_getTransactionReceipt', [txid], signal);

  if (!recibo) {
    throw new ChainError('NO_ENCONTRADA', 'La transacción no existe en BSC');
  }
  if (recibo.status !== '0x1') {
    throw new ChainError('FALLO', 'La transacción no terminó con éxito');
  }
  if (!recibo.blockNumber) {
    throw new ChainError('RESPUESTA', 'El recibo no trae el número de bloque');
  }

  const finalizado = await rpc<Bloque>(fetchRed, 'eth_getBlockByNumber', ['finalized', false], signal);
  if (!finalizado?.number) {
    throw new ChainError('RESPUESTA', 'El nodo no devolvió el bloque finalizado');
  }

  try {
    if (BigInt(recibo.blockNumber) > BigInt(finalizado.number)) {
      throw new ChainError('FALTA_FINALIDAD', 'La transacción todavía no está finalizada');
    }
  } catch (error) {
    if (error instanceof ChainError) throw error;
    throw new ChainError('RESPUESTA', 'Los números de bloque no son enteros hex');
  }

  const delContrato = (recibo.logs ?? []).filter(
    (log) =>
      normalizaHex(log.address) === CONTRATO &&
      normalizaHex(log.topics?.[0]) === TEMA_TRANSFER,
  );

  if (delContrato.length === 0) {
    throw new ChainError('CONTRATO_MAL', 'La transacción no contiene un Transfer del USDT de BSC');
  }

  const destinoEsperado = ultimos40(opciones.direccion ?? DIRECCIONES.bep20);
  const pago = delContrato.find((log) => ultimos40(log.topics?.[2]) === destinoEsperado);

  if (!pago) {
    throw new ChainError('DESTINO_MAL', 'El pago se envió a otra dirección');
  }

  let amount: bigint;
  try {
    amount = hexABigInt(pago.data);
  } catch {
    throw new ChainError('RESPUESTA', 'El monto del pago no es un entero hex');
  }

  if (amount < esperado) {
    throw new ChainError('MONTO_BAJO', 'El monto recibido es menor que el precio del plan');
  }

  const bloque = await rpc<Bloque>(fetchRed, 'eth_getBlockByNumber', [recibo.blockNumber, false], signal);
  if (!bloque?.timestamp) {
    throw new ChainError('RESPUESTA', 'El bloque no trae la fecha');
  }

  let at: number;
  try {
    at = Number(BigInt(bloque.timestamp));
  } catch {
    throw new ChainError('RESPUESTA', 'La fecha del bloque no es un entero hex');
  }

  return {
    net: 'bep20',
    txid,
    amount,
    at,
    from: ultimos40(pago.topics?.[1]),
  };
}

async function rpc<T>(
  fetchRed: FetchLike,
  method: string,
  params: unknown[],
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    throw new ChainError('RED', 'Verificación cancelada');
  }

  let respuesta: Response;
  try {
    respuesta = await fetchRed(URL_BSC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw new ChainError('RED', 'Verificación cancelada');
    }
    throw new ChainError('RED', 'No se pudo conectar con el nodo de BSC');
  }

  if (!respuesta.ok) {
    throw new ChainError('RED', `El nodo de BSC respondió ${respuesta.status}`);
  }

  let datos: RespuestaRpc<T>;
  try {
    datos = (await respuesta.json()) as RespuestaRpc<T>;
  } catch {
    throw new ChainError('RESPUESTA', 'El nodo de BSC devolvió una respuesta ilegible');
  }

  if (datos.error) {
    throw new ChainError('RED', datos.error.message ?? 'El nodo de BSC devolvió un error');
  }

  return datos.result as T;
}

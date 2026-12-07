/**
 * Verificación de un pago USDT TRC-20.
 *
 * Solo se acredita con la transacción **solidificada**: se consulta
 * `walletsolidity/gettransactioninfobyid` y, si no aparece, se distingue entre
 * "todavía no está final" y "no existe" con el endpoint normal. Nunca se
 * acredita con la transacción solo incluida.
 */

import { DIRECCIONES } from '../config.ts';
import { tronDireccionHex } from './base58.ts';
import { ChainError } from './errors.ts';
import { hexABigInt, normalizaHex, ultimos40 } from './hex.ts';
import type { FetchLike, OpcionesCadena, PagoVerificado } from './types.ts';

export const CONTRATO_TRC20 = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
export const URL_TRON = 'https://api.trongrid.io';

const CONTRATO_HEX = tronDireccionHex(CONTRATO_TRC20);
const TEMA_TRANSFER = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

type LogTron = { address?: string; topics?: string[]; data?: string };

type InfoTron = {
  id?: string;
  blockNumber?: number;
  blockTimeStamp?: number;
  receipt?: { result?: string };
  log?: LogTron[];
};

export async function verificarTrc20(
  txid: string,
  esperado: bigint,
  opciones: OpcionesCadena = {},
): Promise<PagoVerificado> {
  const fetchRed = opciones.fetch ?? fetch;
  const signal = opciones.signal;

  if (signal?.aborted) {
    throw new ChainError('RED', 'Verificación cancelada');
  }

  const solido = await rpc<InfoTron>(fetchRed, 'walletsolidity/gettransactioninfobyid', { value: txid }, signal);

  if (!solido?.id) {
    const incluido = await rpc<InfoTron>(fetchRed, 'wallet/gettransactioninfobyid', { value: txid }, signal);
    if (!incluido?.id) {
      throw new ChainError('NO_ENCONTRADA', 'La transacción no existe en TRON');
    }
    throw new ChainError('FALTA_FINALIDAD', 'La transacción existe pero todavía no está solidificada');
  }

  if (solido.receipt?.result !== 'SUCCESS') {
    throw new ChainError('FALLO', 'La transacción no terminó con éxito');
  }

  const delContrato = (solido.log ?? []).filter(
    (log) =>
      ultimos40(log.address) === ultimos40(CONTRATO_HEX) &&
      normalizaHex(log.topics?.[0]) === TEMA_TRANSFER,
  );

  if (delContrato.length === 0) {
    throw new ChainError('CONTRATO_MAL', 'La transacción no contiene un Transfer del USDT de TRON');
  }

  const destinoEsperado = ultimos40(direccionHex(opciones.direccion ?? DIRECCIONES.trc20));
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

  if (!solido.blockTimeStamp || solido.blockTimeStamp <= 0) {
    throw new ChainError('RESPUESTA', 'La transacción no trae la fecha del bloque');
  }

  return {
    net: 'trc20',
    txid,
    amount,
    at: Math.floor(solido.blockTimeStamp / 1000),
    from: ultimos40(pago.topics?.[1]),
  };
}

function direccionHex(direccion: string): string {
  try {
    return tronDireccionHex(direccion);
  } catch {
    throw new ChainError('FORMATO', 'La dirección de cobro TRC-20 no es válida');
  }
}

async function rpc<T>(
  fetchRed: FetchLike,
  ruta: string,
  cuerpo: unknown,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    throw new ChainError('RED', 'Verificación cancelada');
  }

  let respuesta: Response;
  try {
    respuesta = await fetchRed(`${URL_TRON}/${ruta}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal,
    });
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw new ChainError('RED', 'Verificación cancelada');
    }
    throw new ChainError('RED', 'No se pudo conectar con TronGrid');
  }

  if (!respuesta.ok) {
    throw new ChainError('RED', `TronGrid respondió ${respuesta.status}`);
  }

  try {
    return (await respuesta.json()) as T;
  } catch {
    throw new ChainError('RESPUESTA', 'TronGrid devolvió una respuesta ilegible');
  }
}

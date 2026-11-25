/**
 * Punto de entrada de la verificación en cadena: valida el formato del TXID,
 * calcula el monto mínimo del plan y despacha a la red correcta.
 */

import { montoEsperado } from '../plans';
import type { Net, PlanId } from '../types';
import { verificarBep20 } from './bep20';
import { ChainError } from './errors';
import { verificarTrc20 } from './trc20';
import type { OpcionesCadena, PagoVerificado } from './types';

const HASH_TRON = /^[0-9a-fA-F]{64}$/;
const HASH_BSC = /^0x[0-9a-fA-F]{64}$/;

export { ChainError } from './errors';
export type { ChainErrorCode } from './errors';
export type { OpcionesCadena, PagoVerificado } from './types';

export async function verificarPago(
  net: Net,
  txid: string,
  plan: PlanId,
  opciones: OpcionesCadena = {},
): Promise<PagoVerificado> {
  const hash = txid.trim();
  const esperado = montoEsperado(plan, net);

  if (net === 'trc20') {
    if (!HASH_TRON.test(hash)) {
      throw new ChainError('FORMATO', 'El TXID no es un hash de TRON');
    }
    return verificarTrc20(hash, esperado, opciones);
  }

  if (!HASH_BSC.test(hash)) {
    throw new ChainError('FORMATO', 'El TXID no es un hash de BSC');
  }
  return verificarBep20(hash, esperado, opciones);
}

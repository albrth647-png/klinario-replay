/**
 * Punto de entrada de la verificación en cadena: valida el formato del TXID,
 * normaliza, calcula el monto mínimo del plan, comprueba anti-replay y despacha
 * a la red correcta. Reintenta mientras falta finalidad.
 */

import { montoEsperado } from '../plans.ts';
import type { Net, PlanId } from '../types.ts';
import { verificarBep20 } from './bep20.ts';
import { ChainError } from './errors.ts';
import { verificarTrc20 } from './trc20.ts';
import type { OpcionesCadena, PagoVerificado } from './types.ts';

const HASH_TRON = /^[0-9a-f]{64}$/;
const HASH_BSC = /^0x[0-9a-f]{64}$/;

export { ChainError } from './errors.ts';
export type { ChainErrorCode } from './errors.ts';
export type { OpcionesCadena, PagoVerificado } from './types.ts';
export { normalizarTxid } from './normalizar.ts';

import { normalizarTxid, claveUsado } from './normalizar.ts';

const sleepPorDefecto = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** `trim`, `0x`+lower BSC, TRON hex lower; rechaza `T…` como txid. */
function normalizarPorRed(net: Net, txid: string): string {
  return normalizarTxid(net, txid);
}

function formatoValido(net: Net, hash: string): boolean {
  return net === 'trc20' ? HASH_TRON.test(hash) : HASH_BSC.test(hash);
}

async function verificarUnaVez(
  net: Net,
  hash: string,
  esperado: bigint,
  opciones: OpcionesCadena,
): Promise<PagoVerificado> {
  if (net === 'trc20') return verificarTrc20(hash, esperado, opciones);
  return verificarBep20(hash, esperado, opciones);
}

/**
 * Verifica un pago. `opciones.usados` rechaza `YA_USADO`. En `FALTA_FINALIDAD`
 * reintenta con backoff hasta `maxIntentos` (TRON ~1 min; BSC ~15 s por defecto
 * en UI; aquí `maxIntentos`/`esperaMs` configurables).
 */
export async function verificarPago(
  net: Net,
  txid: string,
  plan: PlanId,
  opciones: OpcionesCadena = {},
): Promise<PagoVerificado> {
  const hash = normalizarPorRed(net, txid);
  const esperado = montoEsperado(plan, net);

  if (!formatoValido(net, hash)) {
    throw new ChainError('FORMATO', net === 'trc20' ? 'El TXID no es un hash de TRON' : 'El TXID no es un hash de BSC');
  }

  const clave = claveUsado(net, hash);
  const usados = (opciones.usados ?? []).map((u) => u.trim().toLowerCase());
  if (usados.includes(clave) || usados.includes(hash)) {
    throw new ChainError('YA_USADO', 'Esta transacción ya se usó en este equipo');
  }

  const maxIntentos = Math.max(1, opciones.maxIntentos ?? 1);
  const esperaMs = opciones.esperaMs ?? 0;
  const sleep = opciones.sleep ?? sleepPorDefecto;

  let ultimo: ChainError | null = null;
  for (let intento = 1; intento <= maxIntentos; intento += 1) {
    if (opciones.signal?.aborted) throw new ChainError('RED', 'Verificación cancelada');
    try {
      const pago = await verificarUnaVez(net, hash, esperado, opciones);
      if (opciones.signal?.aborted) {
        throw new ChainError('RED', 'Verificación cancelada');
      }
      return { ...pago, txid: pago.txid };
    } catch (error) {
      if (error instanceof ChainError && error.code === 'FALTA_FINALIDAD' && intento < maxIntentos) {
        ultimo = error;
        await sleep(esperaMs);
        continue;
      }
      throw error;
    }
  }
  throw ultimo ?? new ChainError('FALTA_FINALIDAD', 'La transacción todavía no está finalizada');
}

/**
 * Lector del comprobante que el comprador pega en el chat.
 *
 * El vendedor no debería teclear a mano plan, red, TXID y código: cada tecla es
 * una venta que se atribuye al código equivocado. Esto convierte el mensaje en
 * los campos del libro, y dice **qué** falta en vez de fallar en silencio.
 *
 * Módulo puro. No valida contra la cadena: eso lo hace el libro y `auditar`.
 */

import { PLANES } from '../license/plans.ts';
import type { Net, PlanId } from '../license/types.ts';
import { validar } from './codigo.ts';

export type ComprobanteLeido = {
  plan?: PlanId;
  net?: Net;
  txid?: string;
  payer?: string;
  codigo?: string;
  hwid?: string;
  /** Motivo por el que no se puede cobrar, si es que lo hay. */
  problema?: string;
};

const PLANES_POR_TEXTO: Readonly<Record<string, PlanId>> = {
  '1 mes': '1m',
  '3 meses': '3m',
  '6 meses': '6m',
  '12 meses': '12m',
  '1m': '1m',
  '3m': '3m',
  '6m': '6m',
  '12m': '12m',
};

/** TRC-20 usa direcciones `T…` de base58, no `0x…`. */
const PAYER_TRC20 = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const PAYER_BEP20 = /^0x[0-9a-fA-F]{40}$/;

export function leerComprobante(texto: string): ComprobanteLeido {
  const campos = new Map<string, string>();
  for (const linea of texto.split(/\r?\n/)) {
    const corte = linea.indexOf(':');
    if (corte <= 0) continue;
    const clave = linea.slice(0, corte).trim().toLowerCase();
    const valor = linea.slice(corte + 1).trim();
    // El primero gana: si alguien pega dos comprobantes, se cobre el primero.
    if (clave !== '' && valor !== '' && !campos.has(clave)) campos.set(clave, valor);
  }

  const crudo = (clave: string): string | undefined => campos.get(clave);
  const resultado: ComprobanteLeido = {};

  const planTexto = crudo('plan')?.replace(/\s*\(.*$/, '').trim().toLowerCase();
  const plan = planTexto === undefined ? undefined : PLANES_POR_TEXTO[planTexto];
  if (plan !== undefined) resultado.plan = plan;

  const redTexto = crudo('red')?.toUpperCase().replace(/\s/g, '');
  const net: Net | undefined = redTexto === 'BEP-20' ? 'bep20' : redTexto === 'TRC-20' ? 'trc20' : undefined;
  if (net !== undefined) resultado.net = net;

  const txid = crudo('txid')?.replace(/\s/g, '');
  if (txid !== undefined) resultado.txid = txid;

  const payer = crudo('desde') ?? crudo('payer');
  if (payer !== undefined) resultado.payer = payer;

  const hwid = crudo('equipo');
  if (hwid !== undefined) resultado.hwid = hwid;

  const codigoTexto = crudo('código de referido') ?? crudo('codigo de referido');
  if (codigoTexto !== undefined && codigoTexto.toLowerCase() !== 'ninguno') {
    const revision = validar(codigoTexto);
    if (!revision.ok) return { ...resultado, problema: `codigo_invalido: ${revision.motivo}` };
    resultado.codigo = revision.codigo;
  }

  if (resultado.plan === undefined) return { ...resultado, problema: 'plan_desconocido' };
  if (resultado.net === undefined) return { ...resultado, problema: 'red_desconocida' };
  if (resultado.txid === undefined) return { ...resultado, problema: 'sin_txid' };
  if (resultado.payer === undefined) return { ...resultado, problema: 'sin_payer' };

  const patronTxid = resultado.net === 'bep20' ? /^0x[0-9a-fA-F]{64}$/ : /^[0-9a-fA-F]{64}$/;
  if (!patronTxid.test(resultado.txid)) return { ...resultado, problema: 'txid_invalido' };

  const patronPayer = resultado.net === 'bep20' ? PAYER_BEP20 : PAYER_TRC20;
  if (!patronPayer.test(resultado.payer)) return { ...resultado, problema: 'payer_invalido' };

  return resultado;
}

/** Texto de ayuda cuando el comprobante viene incompleto. */
export function queFalta(problema: string): string {
  if (problema === 'plan_desconocido') return `el plan debe ser uno de: ${Object.values(PLANES).map((p) => p.meses).join(', ')} meses`;
  if (problema === 'red_desconocida') return 'la red debe ser BEP-20 o TRC-20';
  if (problema === 'sin_txid') return 'falta la línea TXID';
  if (problema === 'sin_payer') return 'falta la línea Desde (la dirección que pagó)';
  if (problema === 'txid_invalido') return 'el TXID no tiene el formato de esa red';
  if (problema === 'payer_invalido') return 'la dirección que pagó no tiene el formato de esa red';
  return problema;
}

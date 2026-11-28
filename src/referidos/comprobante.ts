/**
 * Comprobante de compra: el mensaje que el comprador envía al vendedor.
 *
 * La app activa la licencia sola, pero los días del referido **no** puede
 * sumarlos ella: si lo hiciera, cualquiera se inventaría un código con checksum
 * válido y tendría 10 % gratis siempre. Los suma el emisor, que sí puede mirar
 * el libro. Por eso el comprobante tiene que llevar código, plan, red y equipo:
 * es todo lo que hace falta para emitir el `.lic` con `--ref` en un paso.
 *
 * Módulo puro: solo compone texto.
 */

import { PLANES, diasExtraReferido, precioUsdt } from '../license/plans.ts';
import type { Net, PlanId } from '../license/types.ts';

export type DatosComprobante = {
  /** Código de quien recomendó; vacío si la compra no vino de nadie. */
  codigo: string;
  txid: string;
  /** Dirección que pagó: el libro la necesita para no pagar dos veces al mismo. */
  payer: string;
  plan: PlanId;
  net: Net;
  hwid: string;
};

export function comprobantePago(datos: DatosComprobante): string {
  const plan = PLANES[datos.plan];
  const precio = precioUsdt(datos.plan).replace('.', ',');
  const extra = diasExtraReferido(datos.plan);
  const etiqueta = plan.meses === 1 ? '1 mes' : `${plan.meses} meses`;

  const lineas = [
    'Compra de Klinario Replay',
    `Plan: ${etiqueta} (${precio} USDT)`,
    `Red: ${datos.net === 'bep20' ? 'BEP-20' : 'TRC-20'}`,
    `TXID: ${datos.txid}`,
    `Desde: ${datos.payer}`,
  ];

  if (datos.codigo !== '') {
    lineas.push(`Código de referido: ${datos.codigo}`);
    lineas.push(`Días extra que corresponden: ${extra} (quedan ${plan.dias + extra} en total)`);
  } else {
    lineas.push('Código de referido: ninguno');
  }

  lineas.push(`Equipo: ${datos.hwid}`);
  lineas.push('', 'Este mensaje, junto al TXID, es lo que necesita el vendedor para emitir la licencia.');

  return lineas.join('\n');
}

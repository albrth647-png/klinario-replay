/**
 * Nodo BSC falso para las pruebas del CLI de referidos.
 *
 * El libro verifica cada venta en la cadena (F-001) y una prueba no puede
 * depender de internet: el test lanza el CLI con
 * `NODE_OPTIONS=--import <este archivo>` y así el proceso hijo ve un nodo que
 * responde a `eth_getTransactionReceipt` / `eth_getBlockByNumber` como si el
 * pago existiera. No se carga nunca en la app ni en el CLI real.
 */
import { DIRECCIONES } from '../../src/license/config.ts';

const CONTRATO_BEP20 = '0x55d398326f99059ff775485246999027b3197955';
const TEMA_TRANSFER = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

/** Tema de 32 bytes con la dirección al final, como en un log ERC-20. */
function tema(direccion) {
  return `0x${'0'.repeat(24)}${direccion.replace(/^0x/i, '').toLowerCase()}`;
}

/** 1 000 000 USDT en unidades mínimas: cubre cualquier plan de la tabla. */
const MONTO = `0x${(10n ** 24n).toString(16)}`;
const PAYER = `0x${'1'.repeat(40)}`;

const RESPUESTAS = {
  eth_getTransactionReceipt: () => ({
    status: '0x1',
    blockNumber: '0x100',
    logs: [
      {
        address: CONTRATO_BEP20,
        topics: [TEMA_TRANSFER, tema(PAYER), tema(DIRECCIONES.bep20)],
        data: MONTO,
      },
    ],
  }),
  eth_getBlockByNumber: (params) => {
    const [bloque] = params ?? [];
    return bloque === 'finalized' ? { number: '0x200' } : { number: bloque, timestamp: '0x66000000' };
  },
};

globalThis.fetch = async (_url, init = {}) => {
  let cuerpo = {};
  try {
    cuerpo = JSON.parse(init.body ?? '{}');
  } catch {
    cuerpo = {};
  }

  const responder = RESPUESTAS[cuerpo.method];
  const result = responder === undefined ? null : responder(cuerpo.params);

  return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};

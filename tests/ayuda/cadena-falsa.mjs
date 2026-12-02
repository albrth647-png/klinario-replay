/**
 * Nodo BSC falso para las pruebas del CLI de referidos.
 *
 * El libro verifica cada venta en la cadena (F-001) y una prueba no puede
 * depender de internet: el test lanza el CLI con
 * `NODE_OPTIONS=--import <este archivo>` y así el proceso hijo ve un nodo que
 * responde a `eth_getTransactionReceipt` / `eth_getBlockByNumber` como si el
 * pago existiera. No se carga nunca en la app ni en el CLI real.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DIRECCIONES } from '../../src/license/config.ts';

const CONTRATO_BEP20 = '0x55d398326f99059ff775485246999027b3197955';
const TEMA_TRANSFER = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

/** Tema de 32 bytes con la dirección al final, como en un log ERC-20. */
function tema(direccion) {
  return `0x${'0'.repeat(24)}${direccion.replace(/^0x/i, '').toLowerCase()}`;
}

/** 1 000 000 USDT en unidades mínimas: cubre cualquier plan de la tabla. */
const MONTO = `0x${(10n ** 24n).toString(16)}`;

/** Permite que una prueba declare el monto exacto que "pagó" el nodo. */
function unidades(variable, porDefecto) {
  const valor = process.env[variable];
  if (valor === undefined || valor === '') return porDefecto;
  return `0x${BigInt(valor).toString(16)}`;
}
const PAYER = `0x${'1'.repeat(40)}`;

/** Dirección de cobro que el dueño le puso al libro en `--dir`; si no hay, la del binario. */
function destinoSalida() {
  const i = process.argv.indexOf('--dir');
  if (i === -1) return DIRECCIONES.bep20;
  try {
    const texto = readFileSync(join(process.argv[i + 1], 'referidores.jsonl'), 'utf8');
    for (const linea of texto.split('\n')) {
      if (linea.trim() === '') continue;
      const referidor = JSON.parse(linea);
      if (typeof referidor.direccion === 'string' && referidor.direccion.trim() !== '') {
        return referidor.direccion.trim();
      }
    }
  } catch {
    // sin libro: se paga a la dirección del binario
  }
  return DIRECCIONES.bep20;
}

const RESPUESTAS = {
  eth_getTransactionReceipt: () => ({
    status: '0x1',
    blockNumber: '0x100',
    logs: [
      {
        address: CONTRATO_BEP20,
        topics: [TEMA_TRANSFER, tema(PAYER), tema(DIRECCIONES.bep20)],
        data: unidades('KLR_MONTO_UNIDADES', MONTO),
      },
      // Los pagos salientes del libro van a la dirección del referidor: el
      // nodo falso paga a la que tenga el libro, como haría el dueño.
      {
        address: CONTRATO_BEP20,
        topics: [TEMA_TRANSFER, tema(PAYER), tema(process.env.KLR_SALIDA_DIRECCION ?? destinoSalida())],
        data: unidades('KLR_SALIDA_UNIDADES', MONTO),
      },
    ],
  }),
  eth_getBlockByNumber: (params) => {
    const [bloque] = params ?? [];
    return bloque === 'finalized' ? { number: '0x200' } : { number: bloque, timestamp: '0x66000000' };
  },
};

globalThis.fetch = async (_url, init = {}) => {
  if (process.env.KLR_COLGADO === '1') {
    // Nodo que acepta la conexión y nunca responde: solo el timeout lo corta.
    return new Promise((_, rechazar) => {
      init.signal?.addEventListener('abort', () => {
        rechazar(Object.assign(new Error('abortado'), { name: 'AbortError' }));
      });
    });
  }
  const retraso = Number(process.env.KLR_RETRASO_MS ?? 0);
  if (retraso > 0) await new Promise((seguir) => setTimeout(seguir, retraso));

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

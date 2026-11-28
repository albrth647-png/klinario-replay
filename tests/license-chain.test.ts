import { type ChainErrorCode, ChainError } from '../src/license/chain/errors';
import {
  CONTRATO_BEP20,
  URL_BSC,
  verificarBep20,
} from '../src/license/chain/bep20';
import { CONTRATO_TRC20, URL_TRON, verificarTrc20 } from '../src/license/chain/trc20';
import { verificarPago } from '../src/license/chain/index';
import { DIRECCIONES } from '../src/license/config';
import { tronDireccionHex } from '../src/license/chain/base58';
import { ultimos40, temaDireccion } from '../src/license/chain/hex';

import { describe, expect, test } from 'vitest';

const TXID_TRON = 'a'.repeat(64);
const TXID_BSC = `0x${'b'.repeat(64)}`;
const AHORA = 1_800_000_000;

const CONTRATO_TRON_HEX = tronDireccionHex(CONTRATO_TRC20).slice(2);
const DESTINO_TRON_HEX = tronDireccionHex(DIRECCIONES.trc20);
const OTRO_HEX = tronDireccionHex(DIRECCIONES.trc20).replace(/^41/, '41').replace(/.$/, '9');

function respuesta(datos: unknown, init: { ok?: boolean; status?: number } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => datos,
  } as Response;
}

function fetchSecuencia(respuestas: Response[]) {
  let i = 0;
  return async () => respuestas[i++] ?? respuesta({});
}

function logTron(monto: bigint, overrides: { address?: string; to?: string; contract?: string } = {}) {
  return {
    address: overrides.contract ?? CONTRATO_TRON_HEX,
    topics: [
      'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
      temaDireccion(`41${'c'.repeat(40)}`),
      temaDireccion(overrides.to ?? DESTINO_TRON_HEX),
    ],
    data: monto.toString(16),
  };
}

function infoTron(overrides: Partial<Record<string, unknown>> = {}, monto = 9990000n) {
  return {
    id: TXID_TRON,
    blockNumber: 100,
    blockTimeStamp: AHORA * 1000,
    receipt: { result: 'SUCCESS' },
    log: [logTron(monto)],
    ...overrides,
  };
}

describe('verificarTrc20', () => {
  test('acepta un pago solidificado a la dirección de cobro', async () => {
    const f = fetchSecuencia([respuesta(infoTron())]);
    const pago = await verificarTrc20(TXID_TRON, 9990000n, { fetch: f });

    expect(pago.net).toBe('trc20');
    expect(pago.amount).toBe(9990000n);
    expect(pago.at).toBe(AHORA);
    expect(pago.from).toBe('c'.repeat(40));
  });

  test('acepta el address de 40 hex que devuelve TronGrid', async () => {
    const info = infoTron();
    info.log = [
      logTron(9990000n, {
        contract: 'a614f803b6fd780986a42c78ec9c7f77e6ded13c',
      }),
    ];
    const f = fetchSecuencia([respuesta(info)]);
    const pago = await verificarTrc20(TXID_TRON, 9990000n, { fetch: f });

    expect(pago.amount).toBe(9990000n);
  });

  test('pasa la señal de cancelación al fetch de TRON', async () => {
    const control = new AbortController();
    let recibida: AbortSignal | undefined;
    const f = async (_url: string, init?: RequestInit) => {
      recibida = init?.signal ?? undefined;
      return respuesta(infoTron());
    };

    await verificarTrc20(TXID_TRON, 9990000n, { fetch: f, signal: control.signal });

    expect(recibida).toBe(control.signal);
  });

  test('no acredita si se cancela después de la respuesta', async () => {
    const control = new AbortController();
    const f = async () => {
      control.abort();
      return respuesta(infoTron());
    };

    await expect(
      verificarPago('trc20', TXID_TRON, '1m', { fetch: f, signal: control.signal }),
    ).rejects.toMatchObject({ code: 'RED' });
  });

  test('rechaza si la transacción no está solidificada', async () => {
    const f = fetchSecuencia([respuesta({}), respuesta({ id: TXID_TRON })]);
    await expect(verificarTrc20(TXID_TRON, 9990000n, { fetch: f })).rejects.toMatchObject({
      code: 'FALTA_FINALIDAD',
    });
  });

  test('rechaza si no existe', async () => {
    const f = fetchSecuencia([respuesta({}), respuesta({})]);
    await expect(verificarTrc20(TXID_TRON, 9990000n, { fetch: f })).rejects.toMatchObject({
      code: 'NO_ENCONTRADA',
    });
  });

  test('rechaza un recibo sin éxito', async () => {
    const f = fetchSecuencia([respuesta(infoTron({ receipt: { result: 'FAILED' } }))]);
    await expect(verificarTrc20(TXID_TRON, 9990000n, { fetch: f })).rejects.toMatchObject({
      code: 'FALLO',
    });
  });

  test('rechaza otro contrato', async () => {
    const f = fetchSecuencia([
      respuesta(infoTron({}, 9990000n) as any),
    ]);
    // Rebuild with wrong contract address
    const info = infoTron();
    info.log = [logTron(9990000n, { contract: '41' + 'b'.repeat(40) })];
    const f2 = fetchSecuencia([respuesta(info)]);
    await expect(verificarTrc20(TXID_TRON, 9990000n, { fetch: f2 })).rejects.toMatchObject({
      code: 'CONTRATO_MAL',
    });
  });

  test('rechaza otro destino', async () => {
    const info = infoTron();
    info.log = [logTron(9990000n, { to: '41' + 'd'.repeat(40) })];
    const f = fetchSecuencia([respuesta(info)]);
    await expect(verificarTrc20(TXID_TRON, 9990000n, { fetch: f })).rejects.toMatchObject({
      code: 'DESTINO_MAL',
    });
  });

  test('rechaza monto insuficiente', async () => {
    const info = infoTron();
    info.log = [logTron(9990000n - 1n)];
    const f = fetchSecuencia([respuesta(info)]);
    await expect(verificarTrc20(TXID_TRON, 9990000n, { fetch: f })).rejects.toMatchObject({
      code: 'MONTO_BAJO',
    });
  });

  test('acepta si paga de más', async () => {
    const info = infoTron();
    info.log = [logTron(10000000n)];
    const f = fetchSecuencia([respuesta(info)]);
    const pago = await verificarTrc20(TXID_TRON, 9990000n, { fetch: f });
    expect(pago.amount).toBe(10000000n);
  });

  test('rechaza monto no numérico y fecha ausente', async () => {
    const info = infoTron();
    info.log = [
      {
        address: CONTRATO_TRON_HEX,
        topics: [
          'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
          temaDireccion(`41${'c'.repeat(40)}`),
          temaDireccion(DESTINO_TRON_HEX),
        ],
        data: 'xyz',
      },
    ];
    const f = fetchSecuencia([respuesta(info)]);
    await expect(verificarTrc20(TXID_TRON, 9990000n, { fetch: f })).rejects.toMatchObject({
      code: 'RESPUESTA',
    });

    const info2 = infoTron();
    info2.blockTimeStamp = 0;
    const f2 = fetchSecuencia([respuesta(info2)]);
    await expect(verificarTrc20(TXID_TRON, 9990000n, { fetch: f2 })).rejects.toMatchObject({
      code: 'RESPUESTA',
    });
  });

  test('propaga error HTTP y de parseo', async () => {
    const f = fetchSecuencia([respuesta({}, { ok: false, status: 429 })]);
    await expect(verificarTrc20(TXID_TRON, 9990000n, { fetch: f })).rejects.toMatchObject({
      code: 'RED',
    });

    const f2 = fetchSecuencia([{ ok: true, status: 200, json: async () => { throw new Error('boom'); } } as unknown as Response]);
    await expect(verificarTrc20(TXID_TRON, 9990000n, { fetch: f2 })).rejects.toMatchObject({
      code: 'RESPUESTA',
    });
  });

  test('propaga un error de red', async () => {
    const f = async () => {
      throw new Error('sin red');
    };
    await expect(verificarTrc20(TXID_TRON, 9990000n, { fetch: f })).rejects.toMatchObject({
      code: 'RED',
    });
  });
});

// --- BEP-20 ---

const DESTINO_BEP = ultimos40(DIRECCIONES.bep20);
const MONTO_BEP = 9990000000000000000n;

function logBsc(monto: bigint, overrides: { address?: string; to?: string } = {}) {
  return {
    address: overrides.address ?? CONTRATO_BEP20,
    topics: [
      'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
      temaDireccion(`0x${'c'.repeat(40)}`),
      `0x${'0'.repeat(24)}${overrides.to ?? DESTINO_BEP}`,
    ],
    data: `0x${monto.toString(16)}`,
  };
}

function reciboBsc(overrides: Partial<{ status: string; blockNumber: string; logs: unknown[] }> = {}) {
  return {
    status: '0x1',
    blockNumber: '0x64',
    logs: [logBsc(MONTO_BEP)],
    ...overrides,
  };
}

describe('verificarBep20', () => {
  test('acepta un pago finalizado a la dirección de cobro', async () => {
    const finalizado = { number: '0x64', timestamp: '0x' + AHORA.toString(16) };
    const bloque = { number: '0x64', timestamp: '0x' + AHORA.toString(16) };
    const f = fetchSecuencia([
      respuesta({ result: reciboBsc() }),
      respuesta({ result: finalizado }),
      respuesta({ result: bloque }),
    ]);
    const pago = await verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f });

    expect(pago.net).toBe('bep20');
    expect(pago.amount).toBe(MONTO_BEP);
    expect(pago.at).toBe(AHORA);
  });

  test('rechaza si la transacción no está finalizada', async () => {
    const finalizado = { number: '0x63', timestamp: '0x' + AHORA.toString(16) };
    const f = fetchSecuencia([respuesta({ result: reciboBsc() }), respuesta({ result: finalizado })]);
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f })).rejects.toMatchObject({
      code: 'FALTA_FINALIDAD',
    });
  });

  test('rechaza si no existe', async () => {
    const f = fetchSecuencia([respuesta({ result: null })]);
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f })).rejects.toMatchObject({
      code: 'NO_ENCONTRADA',
    });
  });

  test('rechaza un recibo fallido', async () => {
    const f = fetchSecuencia([respuesta({ result: reciboBsc({ status: '0x0' }) })]);
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f })).rejects.toMatchObject({
      code: 'FALLO',
    });
  });

  test('rechaza otro contrato', async () => {
    const recibo = reciboBsc({
      logs: [logBsc(MONTO_BEP, { address: '0x' + 'b'.repeat(40) })],
    });
    const f = fetchSecuencia([respuesta({ result: recibo }), respuesta({ result: { number: '0x64', timestamp: '0x' + AHORA.toString(16) } })]);
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f })).rejects.toMatchObject({
      code: 'CONTRATO_MAL',
    });
  });

  test('rechaza otro destino', async () => {
    const recibo = reciboBsc({
      logs: [logBsc(MONTO_BEP, { to: 'd'.repeat(40) })],
    });
    const f = fetchSecuencia([respuesta({ result: recibo }), respuesta({ result: { number: '0x64', timestamp: '0x' + AHORA.toString(16) } })]);
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f })).rejects.toMatchObject({
      code: 'DESTINO_MAL',
    });
  });

  test('rechaza monto insuficiente', async () => {
    const recibo = reciboBsc({ logs: [logBsc(MONTO_BEP - 1n)] });
    const f = fetchSecuencia([respuesta({ result: recibo }), respuesta({ result: { number: '0x64', timestamp: '0x' + AHORA.toString(16) } })]);
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f })).rejects.toMatchObject({
      code: 'MONTO_BAJO',
    });
  });

  test('rechaza bloque y finalizado mal formados', async () => {
    const f = fetchSecuencia([respuesta({ result: reciboBsc() }), respuesta({ number: 'zz' })]);
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f })).rejects.toMatchObject({
      code: 'RESPUESTA',
    });
  });

  test('rechaza bloque de transacción mal formado', async () => {
    const recibo = reciboBsc({ blockNumber: 'zz' });
    const f = fetchSecuencia([respuesta({ result: recibo })]);
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f })).rejects.toMatchObject({
      code: 'RESPUESTA',
    });
  });

  test('rechaza bloque sin marca de tiempo', async () => {
    const finalizado = { number: '0x64', timestamp: '0x' + AHORA.toString(16) };
    const f = fetchSecuencia([
      respuesta({ result: reciboBsc() }),
      respuesta({ result: finalizado }),
      respuesta({ result: { number: '0x64' } }),
    ]);
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f })).rejects.toMatchObject({
      code: 'RESPUESTA',
    });
  });

  test('propaga error del nodo', async () => {
    const f = fetchSecuencia([respuesta({ error: { message: 'boom' } })]);
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f })).rejects.toMatchObject({
      code: 'RED',
    });
  });

  test('propaga error HTTP y de red', async () => {
    const f = fetchSecuencia([respuesta({}, { ok: false, status: 500 })]);
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f })).rejects.toMatchObject({
      code: 'RED',
    });

    const f2 = async () => {
      throw new Error('sin red');
    };
    await expect(verificarBep20(TXID_BSC, MONTO_BEP, { fetch: f2 })).rejects.toMatchObject({
      code: 'RED',
    });
  });
});

describe('verificarPago', () => {
  test('valida el formato del TXID', async () => {
    await expect(
      verificarPago('trc20', 'no-es-hash', '1m', { fetch: fetchSecuencia([]) }),
    ).rejects.toMatchObject({ code: 'FORMATO' });

    await expect(
      verificarPago('bep20', 'no-es-hash', '1m', { fetch: fetchSecuencia([]) }),
    ).rejects.toMatchObject({ code: 'FORMATO' });
  });

  test('despacha a la red correcta', async () => {
    const f = fetchSecuencia([
      respuesta({
        id: TXID_TRON,
        blockNumber: 100,
        blockTimeStamp: AHORA * 1000,
        receipt: { result: 'SUCCESS' },
        log: [
          {
            address: CONTRATO_TRON_HEX,
            topics: [
              'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
              temaDireccion(`41${'c'.repeat(40)}`),
              temaDireccion(DESTINO_TRON_HEX),
            ],
            data: (9990000).toString(16),
          },
        ],
      }),
    ]);
    const pago = await verificarPago('trc20', TXID_TRON, '1m', { fetch: f });
    expect(pago.net).toBe('trc20');
  });

  test('normaliza el TXID antes de consultar (TRON en mayúsculas)', async () => {
    const f = fetchSecuencia([respuesta(infoTron())]);
    const pago = await verificarPago('trc20', TXID_TRON.toUpperCase(), '1m', { fetch: f });
    expect(pago.txid).toBe(TXID_TRON);
  });

  test('rechaza un TXID ya usado, sin importar mayúsculas ni prefijo net:', async () => {
    await expect(
      verificarPago('trc20', TXID_TRON.toUpperCase(), '1m', {
        fetch: fetchSecuencia([]),
        usados: [TXID_TRON],
      }),
    ).rejects.toMatchObject({ code: 'YA_USADO' });

    await expect(
      verificarPago('bep20', TXID_BSC, '1m', {
        fetch: fetchSecuencia([]),
        usados: [`bep20:${TXID_BSC}`],
      }),
    ).rejects.toMatchObject({ code: 'YA_USADO' });
  });

  test('reintenta mientras falta finalidad y termina bien', async () => {
    const f = fetchSecuencia([
      respuesta({}),
      respuesta({ id: TXID_TRON }),
      respuesta(infoTron()),
    ]);
    const pago = await verificarPago('trc20', TXID_TRON, '1m', {
      fetch: f,
      maxIntentos: 2,
      sleep: async () => {},
    });
    expect(pago.at).toBe(AHORA);
  });

  test('agota los reintentos y conserva FALTA_FINALIDAD', async () => {
    const f = fetchSecuencia([
      respuesta({}),
      respuesta({ id: TXID_TRON }),
      respuesta({}),
      respuesta({ id: TXID_TRON }),
    ]);
    await expect(
      verificarPago('trc20', TXID_TRON, '1m', {
        fetch: f,
        maxIntentos: 2,
        sleep: async () => {},
      }),
    ).rejects.toMatchObject({ code: 'FALTA_FINALIDAD' });
  });

  test('no reintenta errores que no son de finalidad', async () => {
    let llamadas = 0;
    const f = async () => {
      llamadas += 1;
      return respuesta({});
    };
    await expect(
      verificarPago('trc20', TXID_TRON, '1m', { fetch: f, maxIntentos: 3, sleep: async () => {} }),
    ).rejects.toMatchObject({ code: 'NO_ENCONTRADA' });
    expect(llamadas).toBe(2);
  });
});

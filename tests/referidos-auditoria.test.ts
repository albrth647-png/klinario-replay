import { describe, expect, test } from 'vitest';

import { montoEsperado } from '../src/license/plans';
import { auditarLibro } from '../src/referidos/auditoria.ts';
import type { Evento, Referidor, Venta } from '../src/referidos/libro.ts';
import { snapshotDe, verificarSnapshot } from '../src/referidos/snapshot.ts';

const AHORA = 1_795_651_200; // 2026-11-27
const DIA = 86_400;
const CODIGO = 'KL-BXV1YM-N';
const TX1 = `0x${'a'.repeat(64)}`;
const TX2 = `0x${'b'.repeat(64)}`;
const PAGO_TX = `0x${'c'.repeat(64)}`;

function referidor(extra: Partial<Referidor> = {}): Referidor {
  return {
    codigo: CODIGO,
    alias: 'pedro',
    estado: 'pago',
    origen: 'cli',
    modo: 'usdt',
    red_pago: 'bep20',
    direccion: `0x${'d'.repeat(40)}`,
    creado: AHORA,
    cambio_direccion: 0,
    ...extra,
  };
}

function venta(txid: string, payer: string, plan: Venta['plan'] = '3m'): Venta {
  return { txid, payer, plan, net: 'bep20', amount: montoEsperado(plan, 'bep20').toString(), at: AHORA };
}

function devengoUsdt(id: string, txid: string, payer: string, usdt = 6): Evento {
  return {
    id,
    ts: AHORA,
    tipo: 'devengo',
    codigo: CODIGO,
    txid,
    payer,
    red: 'bep20',
    plan: '3m',
    moneda: 'usdt',
    usdt,
  } as Evento;
}

function libroLimpio(): { referidores: Referidor[]; ventas: Venta[]; eventos: Evento[] } {
  return {
    referidores: [referidor()],
    ventas: [venta(TX1, `0x${'1'.repeat(40)}`)],
    eventos: [
      devengoUsdt('ev-1', TX1, `0x${'1'.repeat(40)}`),
      { id: 'ev-2', ts: AHORA, tipo: 'vesting', ref: 'ev-1' },
      {
        id: 'ev-3',
        ts: AHORA,
        tipo: 'pago',
        codigo: CODIGO,
        usdt: 6,
        consume: ['ev-1'],
        txid_salida: PAGO_TX,
        lote: '2026-11',
        red: 'bep20',
      },
    ],
  };
}

const codigos = (problemas: { codigo: string }[]): string[] => problemas.map((p) => p.codigo);

describe('auditarLibro', () => {
  test('un libro cuadrado no tiene hallazgos', () => {
    expect(auditarLibro(libroLimpio())).toEqual([]);
  });

  test('detecta un devengo sin venta registrada', () => {
    const libro = libroLimpio();
    libro.ventas = [];
    expect(codigos(auditarLibro(libro))).toContain('devengo_sin_venta');
  });

  test('detecta el mismo payer dos veces', () => {
    const libro = libroLimpio();
    libro.ventas.push(venta(TX2, `0x${'1'.repeat(40)}`));
    libro.eventos.push(devengoUsdt('ev-4', TX2, `0x${'1'.repeat(40)}`));
    expect(codigos(auditarLibro(libro))).toContain('payer_repetido');
  });

  test('detecta una comision que no es el 20 % del plan', () => {
    const libro = libroLimpio();
    libro.eventos[0] = devengoUsdt('ev-1', TX1, `0x${'1'.repeat(40)}`, 5);
    expect(codigos(auditarLibro(libro))).toContain('comision_incorrecta');
  });

  test('detecta un monto que no corresponde al plan en esa red', () => {
    const libro = libroLimpio();
    libro.ventas[0] = { ...libro.ventas[0] as Venta, amount: '1' };
    expect(codigos(auditarLibro(libro))).toContain('monto_incoherente');
  });

  test('detecta un pago que no cuadra con lo que consume', () => {
    const libro = libroLimpio();
    libro.eventos[2] = { ...(libro.eventos[2] as Evento), usdt: 12 } as Evento;
    expect(codigos(auditarLibro(libro))).toContain('pago_mal_cuadrado');
  });

  test('detecta un pago sobre un devengo que no estaba disponible', () => {
    const libro = libroLimpio();
    libro.eventos.splice(1, 1); // se quita el vesting
    expect(codigos(auditarLibro(libro))).toContain('pago_no_disponible');
  });

  test('detecta días aplicados por encima de lo devengado', () => {
    const libro = libroLimpio();
    libro.eventos.push(
      { id: 'ev-9', ts: AHORA, tipo: 'devengo', codigo: CODIGO, txid: TX2, payer: `0x${'2'.repeat(40)}`, red: 'bep20', plan: '3m', moneda: 'dias', dias: 5 } as Evento,
      { id: 'ev-8', ts: AHORA, tipo: 'vesting', ref: 'ev-9' },
      { id: 'ev-7', ts: AHORA, tipo: 'aplicado', codigo: CODIGO, pid: 'klr-1', dias: 9, ref: 'ev-9' },
    );
    expect(codigos(auditarLibro(libro))).toContain('aplicado_excede');
  });

  test('detecta el mismo pedido consumiendo días dos veces', () => {
    const libro = libroLimpio();
    libro.eventos.push(
      { id: 'ev-9', ts: AHORA, tipo: 'devengo', codigo: CODIGO, txid: TX2, payer: `0x${'2'.repeat(40)}`, red: 'bep20', plan: '3m', moneda: 'dias', dias: 30 } as Evento,
      { id: 'ev-8', ts: AHORA, tipo: 'vesting', ref: 'ev-9' },
      { id: 'ev-7', ts: AHORA, tipo: 'aplicado', codigo: CODIGO, pid: 'klr-1', dias: 5, ref: 'ev-9' },
      { id: 'ev-6', ts: AHORA, tipo: 'aplicado', codigo: CODIGO, pid: 'klr-1', dias: 5, ref: 'ev-9' },
    );
    expect(codigos(auditarLibro(libro))).toContain('pid_repetido');
  });

  test('detecta pasarse del cupo anual de 90 días', () => {
    const libro = libroLimpio();
    libro.referidores = [referidor({ modo: 'dias' })];
    libro.eventos = [
      { id: 'ev-1', ts: AHORA, tipo: 'devengo', codigo: CODIGO, txid: TX1, payer: '0x1', red: 'bep20', plan: '3m', moneda: 'dias', dias: 30 } as Evento,
      { id: 'ev-2', ts: AHORA + DIA, tipo: 'devengo', codigo: CODIGO, txid: TX2, payer: '0x2', red: 'bep20', plan: '3m', moneda: 'dias', dias: 30 } as Evento,
      { id: 'ev-3', ts: AHORA + 2 * DIA, tipo: 'devengo', codigo: CODIGO, txid: `0x${'e'.repeat(64)}`, payer: '0x3', red: 'bep20', plan: '3m', moneda: 'dias', dias: 30 } as Evento,
      { id: 'ev-4', ts: AHORA + 3 * DIA, tipo: 'devengo', codigo: CODIGO, txid: `0x${'f'.repeat(64)}`, payer: '0x4', red: 'bep20', plan: '3m', moneda: 'dias', dias: 30 } as Evento,
    ];
    expect(codigos(auditarLibro(libro))).toContain('cupo_anual');
  });

  test('detecta pasarse del tope de la prueba', () => {
    const libro = libroLimpio();
    libro.referidores = [referidor({ estado: 'prueba', modo: 'dias' })];
    libro.eventos = [
      { id: 'ev-1', ts: AHORA, tipo: 'devengo', codigo: CODIGO, txid: TX1, payer: '0x1', red: 'bep20', plan: '3m', moneda: 'dias', dias: 30 } as Evento,
      { id: 'ev-2', ts: AHORA, tipo: 'devengo', codigo: CODIGO, txid: TX2, payer: '0x2', red: 'bep20', plan: '3m', moneda: 'dias', dias: 30 } as Evento,
    ];
    expect(codigos(auditarLibro(libro))).toContain('tope_prueba');
  });

  test('detecta la dirección del contrato de USDT', () => {
    const libro = libroLimpio();
    libro.referidores = [referidor({ direccion: '0x55d398326f99059ff775485246999027b3197955' })];
    expect(codigos(auditarLibro(libro))).toContain('direccion_invalida');
  });

  test('detecta un código repetido y uno con checksum roto', () => {
    const libro = libroLimpio();
    libro.referidores = [referidor(), referidor({ alias: 'otro' }), referidor({ codigo: 'KL-AAAAAA-Z' })];
    const encontrados = codigos(auditarLibro(libro));
    expect(encontrados).toContain('codigo_duplicado');
    expect(encontrados).toContain('codigo_invalido');
  });
});

describe('snapshot', () => {
  function libroConDosCodigos(): Evento[] {
    return [
      devengoUsdt('ev-1', TX1, '0x1'),
      { id: 'ev-2', ts: AHORA, tipo: 'vesting', ref: 'ev-1' },
      { id: 'ev-3', ts: AHORA, tipo: 'devengo', codigo: 'KL-7F3A2C-D', txid: TX2, payer: '0x2', red: 'bep20', plan: '3m', moneda: 'usdt', usdt: 6 } as Evento,
    ];
  }

  test('solo incluye los eventos del código y los que se refieren a él', () => {
    const s = snapshotDe(CODIGO, libroConDosCodigos(), AHORA);
    expect(s.eventos.map((e) => e.id)).toEqual(['ev-1', 'ev-2']);
    expect(s.saldo.disponible_usdt).toBe(6);
  });

  test('un snapshot bien formado verifica', () => {
    const s = snapshotDe(CODIGO, libroConDosCodigos(), AHORA);
    expect(verificarSnapshot(s)).toEqual({ ok: true });
  });

  test('un saldo inflado se rechaza', () => {
    const s = snapshotDe(CODIGO, libroConDosCodigos(), AHORA);
    s.saldo.pagado_usdt = 999;
    expect(verificarSnapshot(s)).toEqual({ ok: false, motivo: 'saldo_pagado_usdt' });
  });

  test('un evento de otro código se rechaza', () => {
    const s = snapshotDe(CODIGO, libroConDosCodigos(), AHORA);
    s.eventos.push({ ...(s.eventos[0] as Evento), id: 'ev-x', codigo: 'KL-7F3A2C-D' } as Evento);
    expect(verificarSnapshot(s)).toEqual({ ok: false, motivo: 'codigo_ajeno' });
  });

  test('rechaza version desconocida y eventos que no son lista', () => {
    const s = snapshotDe(CODIGO, [], AHORA);
    expect(verificarSnapshot({ ...s, v: 2 as unknown as 1 })).toEqual({ ok: false, motivo: 'version' });
    expect(verificarSnapshot({ ...s, eventos: null as unknown as Evento[] })).toEqual({
      ok: false,
      motivo: 'eventos',
    });
  });

  test('un vesting que apunta fuera del snapshot se rechaza', () => {
    const s = snapshotDe(CODIGO, libroConDosCodigos(), AHORA);
    s.eventos.push({ id: 'ev-y', ts: AHORA, tipo: 'vesting', ref: 'ev-inexistente' });
    expect(verificarSnapshot(s)).toEqual({ ok: false, motivo: 'ref_ajena' });
  });
});

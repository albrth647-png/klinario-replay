import { describe, expect, test } from 'vitest';

import {
  anioUtc,
  calcularDevengo,
  diasDevengadosEnAnio,
  estadosDevengos,
  reconstruir,
  saldoVacio,
  totales,
  type Evento,
  type Referidor,
  type Saldo,
} from '../src/referidos/libro.ts';

const AHORA = 1_795_651_200; // 2026-11-27, UTC

function referidor(extra: Partial<Referidor> = {}): Referidor {
  return {
    codigo: 'KL-7F3A2C-Q',
    alias: 'pedro',
    estado: 'pago',
    origen: 'cli',
    modo: 'usdt',
    red_pago: 'bep20',
    direccion: '',
    creado: AHORA,
    cambio_direccion: 0,
    ...extra,
  };
}

function devengoUsdt(id: string, usdt: number, extra: Partial<Evento> = {}): Evento {
  return {
    id,
    ts: AHORA,
    tipo: 'devengo',
    codigo: 'KL-7F3A2C-Q',
    txid: `0x${'a'.repeat(64)}`,
    payer: '0xPAGADOR1',
    red: 'bep20',
    plan: 'precision',
    moneda: 'usdt',
    usdt,
    ...extra,
  } as Evento;
}

function devengoDias(id: string, dias: number, ts = AHORA, codigo = 'KL-7F3A2C-Q'): Evento {
  return {
    id,
    ts,
    tipo: 'devengo',
    codigo,
    txid: `0x${id}`,
    payer: `0xPAGADOR-${id}`,
    red: 'bep20',
    plan: 'precision',
    moneda: 'dias',
    dias,
  } as Evento;
}

describe('libro de referidos', () => {
  test('un devengo nace pendiente y no cuenta como pasivo hasta vestir', () => {
    const saldos = reconstruir([devengoUsdt('ev-1', 6)]);
    const saldo = saldos.get('KL-7F3A2C-Q') as Saldo;
    expect(saldo.pendiente_usdt).toBe(6);
    expect(saldo.disponible_usdt).toBe(0);
    expect(totales(saldos).pasivo).toBe(6);
  });

  test('vesting mueve de pendiente a disponible sin cambiar el pasivo', () => {
    const eventos: Evento[] = [
      devengoUsdt('ev-1', 6),
      { id: 'ev-2', ts: AHORA, tipo: 'vesting', ref: 'ev-1' },
    ];
    const saldo = reconstruir(eventos).get('KL-7F3A2C-Q') as Saldo;
    expect(saldo.pendiente_usdt).toBe(0);
    expect(saldo.disponible_usdt).toBe(6);
    expect(totales(reconstruir(eventos)).pasivo).toBe(6);
  });

  test('un pago consume los devengos declarados y deja el pasivo a cero', () => {
    const eventos: Evento[] = [
      devengoUsdt('ev-1', 6),
      { id: 'ev-2', ts: AHORA, tipo: 'vesting', ref: 'ev-1' },
      {
        id: 'ev-3',
        ts: AHORA,
        tipo: 'pago',
        codigo: 'KL-7F3A2C-Q',
        usdt: 6,
        consume: ['ev-1'],
        txid_salida: `0x${'b'.repeat(64)}`,
        lote: '2026-11',
        red: 'bep20',
      },
    ];
    const saldo = reconstruir(eventos).get('KL-7F3A2C-Q') as Saldo;
    expect(saldo.pagado_usdt).toBe(6);
    expect(saldo.disponible_usdt).toBe(0);
    expect(totales(reconstruir(eventos)).pasivo).toBe(0);
  });

  test('los dias recorren pendiente, disponible y aplicado', () => {
    const eventos: Evento[] = [
      devengoDias('ev-1', 30),
      { id: 'ev-2', ts: AHORA, tipo: 'vesting', ref: 'ev-1' },
      { id: 'ev-3', ts: AHORA, tipo: 'aplicado', codigo: 'KL-7F3A2C-Q', pid: 'klr-1', dias: 30, ref: 'ev-1' },
    ];
    const saldo = reconstruir(eventos).get('KL-7F3A2C-Q') as Saldo;
    expect(saldo.pendiente_dias).toBe(0);
    expect(saldo.disponible_dias).toBe(0);
    expect(saldo.aplicado_dias).toBe(30);
  });

  test('un devengo anulado deja de contar', () => {
    const eventos: Evento[] = [
      devengoUsdt('ev-1', 6),
      { id: 'ev-2', ts: AHORA, tipo: 'anulado', ref: 'ev-1', motivo: 'fraude' },
    ];
    const saldo = reconstruir(eventos).get('KL-7F3A2C-Q') as Saldo;
    expect(saldo.pendiente_usdt).toBe(0);
    expect(totales(reconstruir(eventos)).pasivo).toBe(0);
  });

  test('estadosDevengos expone el estado de cada devengo para poder pagarlo', () => {
    const eventos: Evento[] = [
      devengoUsdt('ev-1', 6),
      { id: 'ev-2', ts: AHORA, tipo: 'vesting', ref: 'ev-1' },
      devengoUsdt('ev-3', 2),
    ];
    const estados = estadosDevengos(eventos);
    expect(estados.get('ev-1')).toMatchObject({ estado: 'disponible', cantidad: 6, moneda: 'usdt' });
    expect(estados.get('ev-3')).toMatchObject({ estado: 'pendiente', cantidad: 2 });
  });

  test('los saldos de un codigo nunca se mezclan con los de otro', () => {
    const eventos: Evento[] = [
      devengoUsdt('ev-1', 6),
      devengoDias('ev-2', 5, AHORA, 'KL-OTRO-COD'),
    ];
    const saldos = reconstruir(eventos);
    expect(saldos.get('KL-7F3A2C-Q')?.pendiente_usdt).toBe(6);
    expect(saldos.get('KL-OTRO-COD')?.pendiente_dias).toBe(5);
  });

  test('saldoVacio devuelve todos los contadores a cero', () => {
    expect(saldoVacio('KL-7F3A2C-Q')).toEqual({
      codigo: 'KL-7F3A2C-Q',
      pendiente_dias: 0,
      disponible_dias: 0,
      aplicado_dias: 0,
      pendiente_usdt: 0,
      disponible_usdt: 0,
      pagado_usdt: 0,
      devengos: 0,
    });
  });

  describe('calcularDevengo', () => {
    test('en prueba da 5 dias y corta a los 45 pendientes', () => {
      const ref = referidor({ estado: 'prueba', modo: 'dias' });
      const primero = calcularDevengo({ referidor: ref, saldo: saldoVacio(ref.codigo), plan: 'pulso', eventos: [], ts: AHORA });
      expect(primero).toEqual({ ok: true, moneda: 'dias', dias: 5 });

      const llenos: Evento[] = [devengoDias('ev-1', 45)];
      expect(calcularDevengo({ referidor: ref, saldo: saldoVacio(ref.codigo), plan: 'pulso', eventos: llenos, ts: AHORA })).toEqual({
        ok: false,
        motivo: 'tope',
      });

      // El tope es 45: con 42 devengados solo caben 3, no se desperdician
      // ni se supera el cupo. El rechazo solo ocurre cuando no cabe nada.
      const casi: Evento[] = [devengoDias('ev-1', 42)];
      expect(calcularDevengo({ referidor: ref, saldo: saldoVacio(ref.codigo), plan: 'pulso', eventos: casi, ts: AHORA })).toEqual({
        ok: true,
        moneda: 'dias',
        dias: 3,
      });
    });

    test('de pago en modo dias da 5 y corta a 90 al anio', () => {
      const ref = referidor({ estado: 'pago', modo: 'dias' });
      const eventos: Evento[] = Array.from({ length: 18 }, (_, i) =>
        devengoDias(`ev-${i + 1}`, 5),
      );
      expect(diasDevengadosEnAnio(eventos, ref.codigo, 2026)).toBe(90);
      expect(calcularDevengo({ referidor: ref, saldo: saldoVacio(ref.codigo), plan: 'precision', eventos, ts: AHORA })).toEqual({
        ok: false,
        motivo: 'tope',
      });
    });

    test('el cupo es del anio del devengo, no del anio en que se consulta', () => {
      const ref = referidor({ estado: 'pago', modo: 'dias' });
      const anioAnterior = Date.UTC(2025, 11, 30) / 1000;
      const eventos: Evento[] = [devengoDias('ev-1', 90, anioAnterior)];
      expect(diasDevengadosEnAnio(eventos, ref.codigo, 2025)).toBe(90);
      expect(diasDevengadosEnAnio(eventos, ref.codigo, 2026)).toBe(0);
      expect(calcularDevengo({ referidor: ref, saldo: saldoVacio(ref.codigo), plan: 'precision', eventos, ts: AHORA }).ok).toBe(
        true,
      );
    });

    test('en modo usdt paga la comision del plan, tambien al usuario gratis', () => {
      expect(calcularDevengo({ referidor: referidor(), saldo: saldoVacio('KL-7F3A2C-Q'), plan: 'arsenal', eventos: [], ts: AHORA })).toEqual({
        ok: true,
        moneda: 'usdt',
        usdt: 6,
      });
      expect(
        calcularDevengo({
          referidor: referidor({ estado: 'prueba', modo: 'usdt' }),
          saldo: saldoVacio('KL-7F3A2C-Q'),
          plan: 'arsenal',
          eventos: [],
          ts: AHORA,
        }),
      ).toEqual({ ok: true, moneda: 'usdt', usdt: 6 });
    });

    test('un referidor suspendido no devenga nada', () => {
      expect(
        calcularDevengo({
          referidor: referidor({ estado: 'suspendido' }),
          saldo: saldoVacio('KL-7F3A2C-Q'),
          plan: 'precision',
          eventos: [],
          ts: AHORA,
        }),
      ).toEqual({ ok: false, motivo: 'suspendido' });
    });
  });

  test('anioUtc trabaja en UTC y no en la zona local', () => {
    expect(anioUtc(Date.UTC(2026, 0, 1) / 1000)).toBe(2026);
    expect(anioUtc(Date.UTC(2025, 11, 31, 23, 59, 59) / 1000)).toBe(2025);
  });

  test('un aplicado parcial descuenta solo lo gastado', () => {
    const eventos: Evento[] = [
      devengoDias('ev-1', 30),
      { id: 'ev-2', ts: AHORA, tipo: 'vesting', ref: 'ev-1' },
      { id: 'ev-3', ts: AHORA, tipo: 'aplicado', codigo: 'KL-7F3A2C-Q', pid: 'klr-1', dias: 20, ref: 'ev-1' },
    ];
    const saldo = reconstruir(eventos).get('KL-7F3A2C-Q') as Saldo;
    expect(saldo.disponible_dias).toBe(10);
    expect(saldo.aplicado_dias).toBe(20);
    expect(estadosDevengos(eventos).get('ev-1')).toMatchObject({ estado: 'disponible', usado: 20 });
  });
});

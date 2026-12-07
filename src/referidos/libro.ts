/**
 * Libro de referidos: eventos append-only y reconstrucción de saldos.
 *
 * Módulo puro a propósito: no toca disco, ni red, ni reloj. Todo lo que depende
 * del tiempo entra por parámetro, para que las pruebas sean reproducibles y
 * `saldos.json` sea siempre una vista recalculable.
 *
 * Las reglas económicas (topes, días por conversión, cuándo se devenga) viven
 * aquí y no en el CLI, para que el CLI sea solo lectura y escritura de ficheros.
 */

import { comisionUsdt } from './dinero.ts';
import type { PlanId } from '../shared/pago/types.ts';

export type Net = 'bep20' | 'trc20';
export type Estado = 'prueba' | 'pago' | 'suspendido';
export type Modo = 'dias' | 'usdt';
export type Origen = 'cli' | 'app';
export type Moneda = 'dias' | 'usdt';

/** Días que se devengan por cada referido que paga. */
export const DIAS_PRUEBA = 5;
export const DIAS_PAGO = 30;

/** Topes aprobados: 45 al año en prueba y 90 al año de pago. */
export const TOPE_PRUEBA = 45;
export const TOPE_ANIO = 90;

export type Referidor = {
  codigo: string;
  alias: string;
  estado: Estado;
  origen: Origen;
  modo: Modo;
  red_pago: 'bep20';
  direccion: string;
  creado: number;
  cambio_direccion: number;
};

/** Venta registrada por el flujo de pagos (comparte `licencias.jsonl`). */
export type Venta = {
  txid: string;
  payer: string;
  plan: PlanId;
  net: Net;
  /** Monto en unidades mínimas, como cadena: nunca un `Number`. */
  amount: string;
  at: number;
};

type Comun = { id: string; ts: number };

export type EventoDevengo = Comun &
  (
    | {
        tipo: 'devengo';
        codigo: string;
        txid: string;
        payer: string;
        red: Net;
        plan: PlanId;
        moneda: 'dias';
        dias: number;
      }
    | {
        tipo: 'devengo';
        codigo: string;
        txid: string;
        payer: string;
        red: Net;
        plan: PlanId;
        moneda: 'usdt';
        usdt: number;
      }
  );

export type EventoVesting = Comun & { tipo: 'vesting'; ref: string };

export type EventoAplicado = Comun & {
  tipo: 'aplicado';
  codigo: string;
  pid: string;
  dias: number;
  ref: string;
};

export type EventoPago = Comun & {
  tipo: 'pago';
  codigo: string;
  usdt: number;
  consume: readonly string[];
  txid_salida: string;
  lote: string;
  red: Net;
};

export type EventoAnulado = Comun & { tipo: 'anulado'; ref: string; motivo: string };
export type EventoExpiracion = Comun & { tipo: 'expiracion'; ref: string };

export type Evento =
  | EventoDevengo
  | EventoVesting
  | EventoAplicado
  | EventoPago
  | EventoAnulado
  | EventoExpiracion;

export type EstadoDevengo = 'pendiente' | 'disponible' | 'aplicado' | 'pagado' | 'anulado' | 'expirado';

/** Un devengo con su estado actual. Es la unidad de la que cuelga todo lo demás. */
export type DevengoEnLibro = {
  id: string;
  codigo: string;
  moneda: Moneda;
  cantidad: number;
  /**
   * Días ya consumidos por `aplicado`. Un devengo de 30 puede gastarse en tres
   * compras de 9: sin esto, o se gasta entero o no se puede gastar.
   */
  usado: number;
  estado: EstadoDevengo;
  ts: number;
  plan: PlanId;
  txid: string;
  payer: string;
};

export type Saldo = {
  codigo: string;
  pendiente_dias: number;
  disponible_dias: number;
  aplicado_dias: number;
  pendiente_usdt: number;
  disponible_usdt: number;
  pagado_usdt: number;
  devengos: number;
};

export type Totales = {
  /** Dinero que ya no es del dueño: pendiente o disponible, pero no pagado. */
  pasivo: number;
  pendiente_usdt: number;
  disponible_usdt: number;
  pagado_usdt: number;
  pendiente_dias: number;
  disponible_dias: number;
  aplicado_dias: number;
};

export function saldoVacio(codigo: string): Saldo {
  return {
    codigo,
    pendiente_dias: 0,
    disponible_dias: 0,
    aplicado_dias: 0,
    pendiente_usdt: 0,
    disponible_usdt: 0,
    pagado_usdt: 0,
    devengos: 0,
  };
}

function mover(
  mapa: Map<string, DevengoEnLibro>,
  id: string,
  desde: EstadoDevengo,
  hacia: EstadoDevengo,
): void {
  const devengo = mapa.get(id);
  if (devengo !== undefined && devengo.estado === desde) devengo.estado = hacia;
}

function forzar(mapa: Map<string, DevengoEnLibro>, id: string, estado: EstadoDevengo): void {
  const devengo = mapa.get(id);
  if (devengo !== undefined) devengo.estado = estado;
}

/**
 * Recorre los eventos en orden y devuelve el estado de cada devengo.
 *
 * Las transiciones son deliberadamente estrictas: un `vesting` no resucita un
 * devengo ya pagado, y un `pago` solo consume lo que estaba disponible. Así, un
 * evento duplicado o fuera de orden no puede inventar dinero.
 */
export function estadosDevengos(eventos: readonly Evento[]): Map<string, DevengoEnLibro> {
  const mapa = new Map<string, DevengoEnLibro>();

  for (const evento of eventos) {
    switch (evento.tipo) {
      case 'devengo':
        mapa.set(evento.id, {
          id: evento.id,
          codigo: evento.codigo,
          moneda: evento.moneda,
          cantidad: evento.moneda === 'dias' ? evento.dias : evento.usdt,
          usado: 0,
          estado: 'pendiente',
          ts: evento.ts,
          plan: evento.plan,
          txid: evento.txid,
          payer: evento.payer,
        });
        break;
      case 'vesting':
        mover(mapa, evento.ref, 'pendiente', 'disponible');
        break;
      case 'aplicado': {
        const devengo = mapa.get(evento.ref);
        if (devengo !== undefined && devengo.estado === 'disponible') {
          devengo.usado = Math.min(devengo.cantidad, devengo.usado + evento.dias);
          if (devengo.usado >= devengo.cantidad) devengo.estado = 'aplicado';
        }
        break;
      }
      case 'pago':
        for (const id of evento.consume) mover(mapa, id, 'disponible', 'pagado');
        break;
      case 'anulado':
        forzar(mapa, evento.ref, 'anulado');
        break;
      case 'expiracion':
        forzar(mapa, evento.ref, 'expirado');
        break;
    }
  }

  return mapa;
}

/** Reconstruye los saldos por código desde el libro de eventos. */
export function reconstruir(eventos: readonly Evento[]): Map<string, Saldo> {
  const saldos = new Map<string, Saldo>();

  for (const devengo of estadosDevengos(eventos).values()) {
    const saldo = saldos.get(devengo.codigo) ?? saldoVacio(devengo.codigo);
    saldo.devengos += 1;

    if (devengo.moneda === 'dias') {
      const restante = devengo.cantidad - devengo.usado;
      if (devengo.estado === 'pendiente') saldo.pendiente_dias += devengo.cantidad;
      else if (devengo.estado === 'disponible') {
        saldo.disponible_dias += Math.max(0, restante);
        saldo.aplicado_dias += devengo.usado;
      } else if (devengo.estado === 'aplicado') saldo.aplicado_dias += devengo.usado;
    } else {
      if (devengo.estado === 'pendiente') saldo.pendiente_usdt += devengo.cantidad;
      else if (devengo.estado === 'disponible') saldo.disponible_usdt += devengo.cantidad;
      else if (devengo.estado === 'pagado') saldo.pagado_usdt += devengo.cantidad;
    }

    saldos.set(devengo.codigo, saldo);
  }

  return saldos;
}

export function totales(saldos: ReadonlyMap<string, Saldo>): Totales {
  const total: Totales = {
    pasivo: 0,
    pendiente_usdt: 0,
    disponible_usdt: 0,
    pagado_usdt: 0,
    pendiente_dias: 0,
    disponible_dias: 0,
    aplicado_dias: 0,
  };

  for (const saldo of saldos.values()) {
    total.pendiente_usdt += saldo.pendiente_usdt;
    total.disponible_usdt += saldo.disponible_usdt;
    total.pagado_usdt += saldo.pagado_usdt;
    total.pendiente_dias += saldo.pendiente_dias;
    total.disponible_dias += saldo.disponible_dias;
    total.aplicado_dias += saldo.aplicado_dias;
  }

  total.pasivo = total.pendiente_usdt + total.disponible_usdt;
  return total;
}

/** Año en UTC: el cupo anual no puede depender de la zona horaria del dueño. */
export function anioUtc(ts: number): number {
  return new Date(ts * 1000).getUTCFullYear();
}

/** Días devengados por un código en un año, contados por fecha de devengo. */
export function diasDevengadosEnAnio(
  eventos: readonly Evento[],
  codigo: string,
  anio: number,
): number {
  const anulados = new Set<string>();
  for (const evento of eventos) {
    if (evento.tipo === 'anulado' || evento.tipo === 'expiracion') anulados.add(evento.ref);
  }

  let total = 0;
  for (const evento of eventos) {
    if (evento.tipo !== 'devengo') continue;
    if (evento.moneda !== 'dias') continue;
    if (evento.codigo !== codigo) continue;
    if (anulados.has(evento.id)) continue;
    if (anioUtc(evento.ts) !== anio) continue;
    total += evento.dias;
  }

  return total;
}

export type DecisionDevengo =
  | { ok: true; moneda: 'dias'; dias: number }
  | { ok: true; moneda: 'usdt'; usdt: number }
  | { ok: false; motivo: 'suspendido' | 'tope' | 'sin_modo' };

/**
 * Decide qué se devenga por una conversión, sin escribir nada.
 *
 * Cuando el cupo restante es menor que el premio, se devenga **lo que cabe** en
 * vez de rechazar la conversión: el referidor no pierde los días que ya ganó.
 */
export function calcularDevengo(args: {
  referidor: Referidor;
  saldo: Saldo | undefined;
  plan: PlanId;
  eventos: readonly Evento[];
  ts: number;
}): DecisionDevengo {
  const { referidor, saldo, plan, eventos, ts } = args;
  void saldo;

  if (referidor.estado === 'suspendido') return { ok: false, motivo: 'suspendido' };

  if (referidor.modo === 'usdt') {
    // El usuario gratis también acumula comisiones reales de sus referidos que
    // pagan: el modo lo elige el dueño al dar de alta el código. El pago sigue
    // exigiendo dirección, umbral de 10 USDT y el pago verificado en cadena.
    return { ok: true, moneda: 'usdt', usdt: comisionUsdt(plan) };
  }

  const dePago = referidor.estado === 'pago';
  const tope = dePago ? TOPE_ANIO : TOPE_PRUEBA;
  const cupo = tope - diasDevengadosEnAnio(eventos, referidor.codigo, anioUtc(ts));

  if (cupo <= 0) return { ok: false, motivo: 'tope' };

  return {
    ok: true,
    moneda: 'dias',
    dias: Math.min(dePago ? DIAS_PAGO : DIAS_PRUEBA, cupo),
  };
}

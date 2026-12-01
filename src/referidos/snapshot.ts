/**
 * Snapshot de un referidor: sus eventos, su saldo y una firma.
 *
 * Con esto un referidor puede comprobar lo que le deben sin que el dueño tenga
 * un panel ni exista un servidor: el archivo se verifica contra la misma clave
 * pública P-256 que ya está embebida en la app.
 *
 * Módulo puro: la firma la pone el CLI.
 */

import { reconstruir, saldoVacio, type Evento, type Saldo } from './libro.ts';
import { validar } from './codigo.ts';

export type Snapshot = {
  v: 1;
  codigo: string;
  /** Segundos Unix de emisión. */
  ts: number;
  saldo: Saldo;
  eventos: Evento[];
};

/** Eventos de un código: los suyos y los que se refieren a sus devengos. */
export function snapshotDe(codigo: string, eventos: readonly Evento[], ts: number): Snapshot {
  const propios: Evento[] = [];
  const ids = new Set<string>();

  for (const evento of eventos) {
    if (evento.tipo === 'devengo' && evento.codigo === codigo) ids.add(evento.id);
  }
  for (const evento of eventos) {
    if (evento.tipo === 'devengo' || evento.tipo === 'aplicado' || evento.tipo === 'pago') {
      if (evento.codigo === codigo) propios.push(evento);
      continue;
    }
    if (ids.has(evento.ref)) propios.push(evento);
  }

  const saldo = reconstruir(propios).get(codigo) ?? saldoVacio(codigo);
  return { v: 1, codigo, ts, saldo, eventos: propios };
}

export type RevisionSnapshot = { ok: true } | { ok: false; motivo: string };

/**
 * Recalcula el saldo desde los eventos incluidos y lo compara con el declarado.
 * Un snapshot con eventos de otro código, o con un saldo que no cuadra, se
 * rechaza: si no, cualquiera podría "demostrar" que se le debe más.
 */
export function verificarSnapshot(snapshot: Snapshot): RevisionSnapshot {
  if (snapshot === null || typeof snapshot !== 'object') return { ok: false, motivo: 'forma' };
  if (snapshot.v !== 1) return { ok: false, motivo: 'version' };

  const revision = validar(snapshot.codigo);
  if (!revision.ok) return { ok: false, motivo: 'codigo' };
  if (!Number.isInteger(snapshot.ts) || snapshot.ts <= 0) return { ok: false, motivo: 'ts' };
  if (!Array.isArray(snapshot.eventos)) return { ok: false, motivo: 'eventos' };

  const ids = new Set<string>();
  for (const evento of snapshot.eventos) {
    if (evento.tipo === 'devengo' || evento.tipo === 'aplicado' || evento.tipo === 'pago') {
      if (evento.codigo !== revision.codigo) return { ok: false, motivo: 'codigo_ajeno' };
    }
    if (evento.tipo === 'devengo') ids.add(evento.id);
  }
  for (const evento of snapshot.eventos) {
    if (
      evento.tipo === 'vesting' ||
      evento.tipo === 'anulado' ||
      evento.tipo === 'expiracion' ||
      evento.tipo === 'aplicado'
    ) {
      if (!ids.has(evento.ref)) return { ok: false, motivo: 'ref_ajena' };
    }
    if (evento.tipo === 'pago') {
      if (!Array.isArray(evento.consume)) return { ok: false, motivo: 'ref_ajena' };
      for (const id of evento.consume) {
        if (!ids.has(id)) return { ok: false, motivo: 'ref_ajena' };
      }
    }
  }

  const calculado = reconstruir(snapshot.eventos).get(revision.codigo) ?? saldoVacio(revision.codigo);
  for (const clave of Object.keys(calculado) as (keyof Saldo)[]) {
    if (calculado[clave] !== snapshot.saldo[clave]) return { ok: false, motivo: `saldo_${clave}` };
  }

  return { ok: true };
}

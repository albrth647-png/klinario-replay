/**
 * Auditoría del libro: comprueba los invariantes que el CLI no puede garantizar
 * cuando los archivos se tocan a mano o llegan de dos máquinas.
 *
 * Es la red de seguridad antes de firmar cualquier `.lic`: sin esto se puede
 * reutilizar el mismo saldo en dos compras y nadie lo ve.
 *
 * Módulo puro: recibe las tres listas y devuelve los problemas encontrados.
 */

import { esChecksumValido } from '../license/eip55.ts';
import { PLANES, montoEsperado } from '../license/plans.ts';
import { validar } from './codigo.ts';
import { comisionUsdt } from './dinero.ts';
import {
  TOPE_ANIO,
  TOPE_PRUEBA,
  anioUtc,
  diasDevengadosEnAnio,
  estadosDevengos,
  reconstruir,
  type Evento,
  type Referidor,
  type Venta,
} from './libro.ts';

/** Dirección del contrato de USDT en BSC: enviar ahí quema el dinero. */
const CONTRATO_USDT = '0x55d398326f99059ff775485246999027b3197955';

export type ProblemaCodigo =
  | 'codigo_invalido'
  | 'codigo_duplicado'
  | 'direccion_invalida'
  | 'txid_repetido'
  | 'monto_incoherente'
  | 'devengo_sin_venta'
  | 'devengo_sin_referidor'
  | 'payer_repetido'
  | 'payer_vacio'
  | 'comision_incorrecta'
  | 'id_repetido'
  | 'aplicado_sin_ref'
  | 'aplicado_excede'
  | 'pid_repetido'
  | 'pago_mal_cuadrado'
  | 'pago_no_disponible'
  | 'pago_sin_consume'
  | 'pago_consume_duplicado'
  | 'pago_usdt_invalido'
  | 'tope_prueba'
  | 'cupo_anual'
  | 'saldo_negativo';

export type Problema = { codigo: ProblemaCodigo; detalle: string };

export function auditarLibro(args: {
  referidores: readonly Referidor[];
  ventas: readonly Venta[];
  eventos: readonly Evento[];
}): Problema[] {
  const problemas: Problema[] = [];
  const anotar = (codigo: ProblemaCodigo, detalle: string): void => {
    problemas.push({ codigo, detalle });
  };

  // La reconstrucción es estricta y falla ante un pago corrupto. La auditoría
  // necesita poder recorrer el mismo libro para reportarlo, así que sustituye
  // solo esos pagos por un consumo vacío: el hallazgo ya se anota arriba.
  const eventosReconstruibles: Evento[] = args.eventos.map((evento) =>
    evento.tipo === 'pago' && (!Array.isArray(evento.consume) || evento.consume.length === 0)
      ? { ...evento, consume: [] as string[] }
      : evento,
  );

  // El tope de prueba es de días pendientes, no de días históricos. Se mira el
  // máximo que llegó a haber en el libro, igual que hace el runtime al devengar.
  const pendienteMaximo = new Map<string, number>();
  for (let i = 0; i < eventosReconstruibles.length; i += 1) {
    const pendiente = new Map<string, number>();
    for (const devengo of estadosDevengos(eventosReconstruibles.slice(0, i + 1)).values()) {
      if (devengo.moneda !== 'dias' || devengo.estado !== 'pendiente') continue;
      pendiente.set(devengo.codigo, (pendiente.get(devengo.codigo) ?? 0) + devengo.cantidad);
    }
    for (const [codigo, dias] of pendiente) {
      pendienteMaximo.set(codigo, Math.max(pendienteMaximo.get(codigo) ?? 0, dias));
    }
  }

  const codigos = new Set<string>();
  for (const referidor of args.referidores) {
    const revision = validar(referidor.codigo);
    if (!revision.ok) anotar('codigo_invalido', `${referidor.codigo}: ${revision.motivo}`);
    if (codigos.has(referidor.codigo)) anotar('codigo_duplicado', referidor.codigo);
    codigos.add(referidor.codigo);

    if (typeof referidor.direccion !== 'string') {
      anotar('direccion_invalida', `${referidor.codigo}: dirección ausente`);
    } else if (referidor.direccion.trim() !== '') {
      const direccion = referidor.direccion.toLowerCase();
      if (!/^0x[0-9a-fA-F]{40}$/.test(referidor.direccion.trim())) {
        anotar('direccion_invalida', `${referidor.codigo}: ${referidor.direccion}`);
      } else if (!esChecksumValido(referidor.direccion)) {
        anotar('direccion_invalida', `${referidor.codigo}: checksum EIP-55 incorrecto en ${referidor.direccion}`);
      } else if (direccion === CONTRATO_USDT || /^0x0+$/.test(direccion)) {
        anotar('direccion_invalida', `${referidor.codigo}: dirección peligrosa ${direccion}`);
      }
    }
  }

  const ventasPorTxid = new Map<string, Venta>();
  for (const venta of args.ventas) {
    if (ventasPorTxid.has(venta.txid)) anotar('txid_repetido', venta.txid);
    ventasPorTxid.set(venta.txid, venta);

    if (!(venta.plan in PLANES)) {
      anotar('monto_incoherente', `${venta.txid}: plan desconocido ${venta.plan}`);
      continue;
    }
    const esperado = montoEsperado(venta.plan, venta.net).toString();
    if (venta.amount !== esperado) {
      anotar('monto_incoherente', `${venta.txid}: ${venta.amount} != ${esperado} (${venta.plan}/${venta.net})`);
    }
  }

  const ids = new Set<string>();
  const txidsDevengados = new Set<string>();
  const payers = new Set<string>();

  for (const evento of args.eventos) {
    if (ids.has(evento.id)) anotar('id_repetido', evento.id);
    ids.add(evento.id);

    if (evento.tipo !== 'devengo') continue;

    if (txidsDevengados.has(evento.txid)) anotar('txid_repetido', `${evento.txid}: dos devengos`);
    txidsDevengados.add(evento.txid);

    if (evento.payer.trim() === '') anotar('payer_vacio', evento.id);
    else if (payers.has(evento.payer)) anotar('payer_repetido', evento.payer);
    payers.add(evento.payer);

    if (!ventasPorTxid.has(evento.txid)) anotar('devengo_sin_venta', evento.txid);
    if (codigos.size > 0 && !codigos.has(evento.codigo)) anotar('devengo_sin_referidor', evento.codigo);

    if (evento.moneda === 'usdt' && evento.usdt !== comisionUsdt(evento.plan)) {
      anotar('comision_incorrecta', `${evento.id}: ${evento.usdt} != ${comisionUsdt(evento.plan)}`);
    }
  }

  const cantidadDe = new Map<string, number>();
  for (const evento of args.eventos) {
    if (evento.tipo !== 'devengo') continue;
    cantidadDe.set(evento.id, evento.moneda === 'dias' ? evento.dias : evento.usdt);
  }

  const aplicadoPorRef = new Map<string, number>();
  const pids = new Set<string>();
  for (const evento of args.eventos) {
    if (evento.tipo === 'aplicado') {
      if (!cantidadDe.has(evento.ref)) anotar('aplicado_sin_ref', `${evento.id}: ref ${evento.ref}`);
      aplicadoPorRef.set(evento.ref, (aplicadoPorRef.get(evento.ref) ?? 0) + evento.dias);
      if (pids.has(evento.pid)) anotar('pid_repetido', evento.pid);
      pids.add(evento.pid);
    }
    if (evento.tipo === 'pago') {
      if (!Number.isInteger(evento.usdt) || evento.usdt <= 0) {
        anotar('pago_usdt_invalido', `${evento.id}: ${String(evento.usdt)}`);
      }
      if (!Array.isArray(evento.consume) || evento.consume.length === 0) {
        anotar('pago_sin_consume', evento.id);
        continue;
      }
      if (new Set(evento.consume).size !== evento.consume.length) {
        anotar('pago_consume_duplicado', evento.id);
      }
      const suma = evento.consume.reduce((total, id) => total + (cantidadDe.get(id) ?? 0), 0);
      if (suma !== evento.usdt) anotar('pago_mal_cuadrado', `${evento.id}: ${evento.usdt} != ${suma}`);
      for (const id of evento.consume) {
        if (!cantidadDe.has(id)) anotar('pago_mal_cuadrado', `${evento.id}: consume ${id} inexistente`);
      }
    }
  }

  for (const [ref, dias] of aplicadoPorRef) {
    const cantidad = cantidadDe.get(ref);
    if (cantidad !== undefined && dias > cantidad) anotar('aplicado_excede', `${ref}: ${dias} de ${cantidad}`);
  }

  // Un pago solo puede consumir lo que estaba disponible en ese momento.
  for (let i = 0; i < args.eventos.length; i += 1) {
    const evento = args.eventos[i];
    if (evento?.tipo !== 'pago') continue;
    if (!Array.isArray(evento.consume) || evento.consume.length === 0) continue;
    const antes = estadosDevengos(eventosReconstruibles.slice(0, i));
    for (const id of evento.consume) {
      if (antes.get(id)?.estado !== 'disponible') {
        anotar('pago_no_disponible', `${evento.id}: ${id} no estaba disponible`);
      }
    }
  }

  for (const saldo of reconstruir(eventosReconstruibles).values()) {
    if (saldo.pendiente_dias < 0 || saldo.disponible_dias < 0 || saldo.disponible_usdt < 0) {
      anotar('saldo_negativo', saldo.codigo);
    }
  }

  for (const referidor of args.referidores) {
    const propios = args.eventos.filter(
      (evento) => evento.tipo === 'devengo' && evento.codigo === referidor.codigo,
    );
    if (referidor.estado === 'prueba') {
      const pendiente = pendienteMaximo.get(referidor.codigo) ?? 0;
      if (pendiente > TOPE_PRUEBA) anotar('tope_prueba', `${referidor.codigo}: ${pendiente} > ${TOPE_PRUEBA}`);
      continue;
    }
    const anios = new Set<number>();
    for (const evento of propios) {
      if (evento.tipo === 'devengo' && evento.moneda === 'dias') anios.add(anioUtc(evento.ts));
    }
    for (const anio of anios) {
      const dias = diasDevengadosEnAnio(eventosReconstruibles, referidor.codigo, anio);
      if (dias > TOPE_ANIO) anotar('cupo_anual', `${referidor.codigo}: ${dias} días en ${anio}`);
    }
  }

  return problemas;
}

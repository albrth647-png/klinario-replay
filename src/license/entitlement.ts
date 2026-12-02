/**
 * Derecho de uso: prueba de 7 días, licencia vigente o modo lectura.
 *
 * La prueba es total y sin límites; al vencer sin licencia la app no se
 * bloquea, pero pasa a modo lectura (sin replay, sin descarga, sin
 * exportación, sin coach). El reloj hacia atrás se mitiga con `maxVisto`.
 */

import { generar } from '../referidos/codigo';
import { montoEsperado, PLANES } from './plans';
import { cargarRegistro, guardarRegistro } from './store';
import type { LicenseRegistry } from './store';
import type { Net, PayRecord, PlanId } from './types';

const DIAS_PRUEBA = 7;

export type EstadoDerecho = 'prueba' | 'licencia' | 'lectura';

export type Entitlement = {
  estado: EstadoDerecho;
  /** Vencimiento del derecho actual (o del fin de la prueba). */
  expiresAt: number;
  diasRestantes: number;
  puedeReplay: boolean;
  puedeDescargar: boolean;
  puedeExportar: boolean;
  puedeImportar: boolean;
  coachVisible: boolean;
  /** Motor firmado en el `.lic`; ausente en los tokens anteriores. */
  motor?: number;
  /** Código propio firmado, para el pie del informe. */
  codigoPropio?: string;
};

export class RegistryError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'RegistryError';
    this.code = code;
  }
}

/** Segundos Unix efectivos tras corregir un reloj hacia atrás. */
export function ajustarReloj(
  registro: LicenseRegistry,
  ahora: number,
): { ahora: number; alterado: boolean } {
  if (ahora < registro.maxVisto - 86_400) {
    return { ahora: registro.maxVisto, alterado: true };
  }
  return { ahora, alterado: false };
}

export function normalizarTxidUsado(txid: string): string {
  const t = txid.trim().toLowerCase();
  return t.includes(':') ? (t.split(':').pop() ?? t) : t;
}

export function yaUsado(registro: LicenseRegistry, txid: string): boolean {
  const n = normalizarTxidUsado(txid);
  return registro.usados.some((u) => normalizarTxidUsado(u) === n);
}

export function calcularEntitlement(registro: LicenseRegistry, ahora: number): Entitlement {
  const { ahora: ahoraEfectivo } = ajustarReloj(registro, ahora);

  if (registro.derecho && registro.derecho.expiresAt > ahoraEfectivo) {
    return {
      estado: 'licencia',
      expiresAt: registro.derecho.expiresAt,
      diasRestantes: diasRestantes(registro.derecho.expiresAt, ahoraEfectivo),
      puedeReplay: true,
      puedeDescargar: true,
      puedeExportar: true,
      puedeImportar: true,
      coachVisible: true,
      ...(registro.derecho.motor !== undefined ? { motor: registro.derecho.motor } : {}),
      ...(registro.codigoPropio ? { codigoPropio: registro.codigoPropio } : {}),
    };
  }

  const finPrueba = registro.firstRun + DIAS_PRUEBA * 86_400;
  const enPrueba = registro.derecho === null && finPrueba > ahoraEfectivo;

  if (enPrueba) {
    return {
      estado: 'prueba',
      expiresAt: finPrueba,
      diasRestantes: diasRestantes(finPrueba, ahoraEfectivo),
      puedeReplay: true,
      puedeDescargar: true,
      puedeExportar: true,
      puedeImportar: true,
      coachVisible: false,
      ...(registro.codigoPropio ? { codigoPropio: registro.codigoPropio } : {}),
    };
  }

  const expiresAt = registro.derecho?.expiresAt ?? finPrueba;
  return {
    estado: 'lectura',
    expiresAt,
    diasRestantes: 0,
    puedeReplay: false,
    puedeDescargar: false,
    puedeExportar: false,
    puedeImportar: true,
    coachVisible: false,
    ...(registro.codigoPropio ? { codigoPropio: registro.codigoPropio } : {}),
  };
}

function diasRestantes(expira: number, ahora: number): number {
  return Math.max(0, Math.floor((expira - ahora) / 86_400));
}

export type PagoAplicable = {
  txid: string;
  at?: number;
  amount?: string;
  net?: Net;
  from?: string;
};

function payRecordDePago(
  pago: PagoAplicable,
  plan: PlanId,
  atFallback: number,
  expiresAt: number,
): PayRecord | null {
  const net = pago.net;
  if (!net) return null;
  return {
    net,
    txid: normalizarTxidUsado(pago.txid),
    amount: pago.amount ?? montoEsperado(plan, net).toString(),
    at: pago.at ?? atFallback,
    ...(pago.from ? { from: pago.from } : {}),
    plan,
    expiresAt,
  };
}

/**
 * Aplica un pago verificado. Base R2: `max(at_block, nowEfectivo, vencimientoActual) + días`.
 * Lanza `RegistryError('YA_USADO')` si el TXID ya estaba registrado.
 */
export function aplicarPago(
  registro: LicenseRegistry,
  pago: PagoAplicable,
  plan: PlanId,
  ahora: number,
): LicenseRegistry {
  const txidNorm = normalizarTxidUsado(pago.txid);
  if (yaUsado(registro, txidNorm)) {
    throw new RegistryError('YA_USADO', 'Esta transacción ya se usó en este equipo');
  }

  const { ahora: ahoraEfectivo } = ajustarReloj(registro, ahora);
  const vencimientoActual = registro.derecho?.expiresAt ?? 0;
  const base = Math.max(pago.at ?? 0, ahoraEfectivo, vencimientoActual);
  const nuevo = base + PLANES[plan].dias * 86_400;

  const pagos = registro.pagos ? [...registro.pagos] : [];
  const pr = payRecordDePago(pago, plan, base, nuevo);
  if (pr) pagos.push(pr);

  return {
    ...registro,
    usados: [...registro.usados, txidNorm],
    ...(pagos.length > 0 ? { pagos } : {}),
    maxVisto: Math.max(registro.maxVisto, ahora),
    derecho: { expiresAt: nuevo, plan },
  };
}

/**
 * Carga el registro, asegura el primer arranque y actualiza `maxVisto`.
 * Devuelve también si el reloj estaba alterado.
 */
export async function cargarYAsegurar(
  ahora: number,
): Promise<{ registro: LicenseRegistry; alterado: boolean }> {
  const registro = await cargarRegistro(ahora);

  let cambio = false;
  // Todo usuario, incluido el de prueba, tiene código propio desde el primer
  // arranque: sin `.lic` no había código y no podía referir a nadie (§8.2).
  if (!registro.codigoPropio) {
    registro.codigoPropio = generar();
    cambio = true;
  }
  if (!registro.firstRun) {
    registro.firstRun = ahora;
    cambio = true;
  }
  if (ahora > registro.maxVisto) {
    registro.maxVisto = ahora;
    cambio = true;
  }
  if (cambio) await guardarRegistro(registro);

  const { alterado } = ajustarReloj(registro, ahora);
  return { registro, alterado };
}

/** Registra un pago verificado y persiste el nuevo derecho. */
export function aplicarToken(
  registro: LicenseRegistry,
  payload: {
    expiresAt: number;
    plan: PlanId;
    pays?: PayRecord[];
    codigo_propio?: string;
    motor?: number;
  },
  ahora: number,
): LicenseRegistry {
  const vencimientoActual = registro.derecho?.expiresAt ?? 0;
  const nuevo = Math.max(vencimientoActual, payload.expiresAt);

  const usados = [...registro.usados];
  const pagos = registro.pagos ? [...registro.pagos] : [];
  for (const p of payload.pays ?? []) {
    const txid = normalizarTxidUsado(p.txid);
    if (usados.some((u) => normalizarTxidUsado(u) === txid)) {
      throw new RegistryError('YA_USADO', 'Esta transacción ya se usó en este equipo');
    }
    usados.push(txid);
    pagos.push({ ...p, txid });
  }

  return {
    ...registro,
    usados,
    ...(pagos.length > 0 ? { pagos } : {}),
    // El código local no se pisa: es el que el usuario ya compartió. El `.lic`
    // solo rellena el hueco de un registro que aún no tenía ninguno.
    ...(registro.codigoPropio === undefined && payload.codigo_propio !== undefined
      ? { codigoPropio: payload.codigo_propio }
      : {}),
    maxVisto: Math.max(registro.maxVisto, ahora),
    derecho: {
      expiresAt: nuevo,
      plan: payload.plan,
      ...(payload.motor !== undefined ? { motor: payload.motor } : {}),
    },
  };
}

export async function registrarPago(
  pago: PagoAplicable,
  plan: PlanId,
  ahora: number = Math.floor(Date.now() / 1000),
): Promise<LicenseRegistry> {
  const { registro } = await cargarYAsegurar(ahora);
  const nuevo = aplicarPago(registro, pago, plan, ahora);
  await guardarRegistro(nuevo);
  return nuevo;
}

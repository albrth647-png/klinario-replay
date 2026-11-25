/**
 * Derecho de uso: prueba de 7 días, licencia vigente o modo lectura.
 *
 * La prueba es total y sin límites; al vencer sin licencia la app no se
 * bloquea, pero pasa a modo lectura (sin replay, sin descarga, sin
 * exportación, sin coach). El reloj hacia atrás se mitiga con `maxVisto`.
 */

import { PLANES } from './plans';
import { cargarRegistro, guardarRegistro } from './store';
import type { LicenseRegistry } from './store';
import type { PlanId } from './types';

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

export function yaUsado(registro: LicenseRegistry, txid: string): boolean {
  return registro.usados.includes(txid);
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
      coachVisible: true,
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
  };
}

function diasRestantes(expira: number, ahora: number): number {
  return Math.max(0, Math.floor((expira - ahora) / 86_400));
}

/**
 * Aplica un pago verificado: extiende desde el vencimiento actual si todavía
 * no venció, o desde ahora si ya venció. Lanza `RegistryError('YA_USADO')`
 * si el TXID ya estaba registrado.
 */
export function aplicarPago(
  registro: LicenseRegistry,
  pago: { txid: string },
  plan: PlanId,
  ahora: number,
): LicenseRegistry {
  if (yaUsado(registro, pago.txid)) {
    throw new RegistryError('YA_USADO', 'Esta transacción ya se usó en este equipo');
  }

  const { ahora: ahoraEfectivo } = ajustarReloj(registro, ahora);
  const vencimientoActual = registro.derecho?.expiresAt ?? 0;
  const base = Math.max(ahoraEfectivo, vencimientoActual);
  const nuevo = base + PLANES[plan].dias * 86_400;

  return {
    ...registro,
    usados: [...registro.usados, pago.txid],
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
  payload: { expiresAt: number; plan: PlanId },
  ahora: number,
): LicenseRegistry {
  const vencimientoActual = registro.derecho?.expiresAt ?? 0;
  const nuevo = Math.max(vencimientoActual, payload.expiresAt);
  return {
    ...registro,
    maxVisto: Math.max(registro.maxVisto, ahora),
    derecho: { expiresAt: nuevo, plan: payload.plan },
  };
}

export async function registrarPago(
  pago: { txid: string },
  plan: PlanId,
  ahora: number = Math.floor(Date.now() / 1000),
): Promise<LicenseRegistry> {
  const { registro } = await cargarYAsegurar(ahora);
  const nuevo = aplicarPago(registro, pago, plan, ahora);
  await guardarRegistro(nuevo);
  return nuevo;
}

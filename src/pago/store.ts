/**
 * Registro local de licencias: TXID usados, fecha máxima vista (anti-reloj)
 * y el derecho de uso vigente. Vive en IndexedDB, en el store `meta`, bajo la
 * clave `license`, para no tocar el esquema de la base.
 */

import { db, getMeta, setMeta } from '../data/db';
import type { PayRecord, PlanId } from './types';

export const CLAVE_REGISTRO = 'license';

export type Derecho = {
  expiresAt: number;
  plan?: PlanId;
  /** Versión del motor que emitió el `.lic`; ausente en los anteriores. */
  motor?: number;
};

export type LicenseRegistry = {
  v: 1;
  /** TXID ya aplicados en este equipo (lowercase, `net:txid` o txid plano legacy). */
  usados: string[];
  /** Pagos aplicados con contexto rico (v1 compat: puede estar ausente). */
  pagos?: PayRecord[];
  /** Segundos Unix máximos vistos, para detectar el reloj hacia atrás. */
  maxVisto: number;
  /** Primer arranque, para la prueba de 7 días. */
  firstRun: number;
  /** Derecho de uso vigente, o `null` si nunca se pagó. */
  derecho: Derecho | null;
  /**
   * Código de referido propio, tal como vino firmado en el `.lic`. Se guarda
   * aquí para que la pantalla "Mi código" funcione sin volver a importar.
   */
  codigoPropio?: string;
};

export function registroVacio(ahora: number): LicenseRegistry {
  return { v: 1, usados: [], maxVisto: ahora, firstRun: ahora, derecho: null };
}

export async function cargarRegistro(ahora: number): Promise<LicenseRegistry> {
  const guardado = await getMeta<LicenseRegistry>(CLAVE_REGISTRO);
  if (!guardado || guardado.v !== 1) return registroVacio(ahora);

  const pagos = Array.isArray(guardado.pagos)
    ? guardado.pagos.filter(
        (p): p is PayRecord =>
          !!p &&
          typeof p === 'object' &&
          typeof (p as PayRecord).net === 'string' &&
          typeof (p as PayRecord).txid === 'string' &&
          typeof (p as PayRecord).amount === 'string' &&
          typeof (p as PayRecord).at === 'number',
      )
    : undefined;
  return {
    v: 1,
    usados: Array.isArray(guardado.usados) ? [...guardado.usados] : [],
    ...(pagos ? { pagos: [...pagos] } : {}),
    maxVisto: typeof guardado.maxVisto === 'number' ? guardado.maxVisto : ahora,
    firstRun: typeof guardado.firstRun === 'number' ? guardado.firstRun : ahora,
    derecho:
      guardado.derecho && typeof guardado.derecho.expiresAt === 'number'
        ? {
            expiresAt: guardado.derecho.expiresAt,
            plan: guardado.derecho.plan,
            ...(typeof guardado.derecho.motor === 'number' &&
            Number.isInteger(guardado.derecho.motor)
              ? { motor: guardado.derecho.motor }
              : {}),
          }
        : null,
    ...(typeof guardado.codigoPropio === 'string' && guardado.codigoPropio !== ''
      ? { codigoPropio: guardado.codigoPropio }
      : {}),
  };
}

export async function guardarRegistro(registro: LicenseRegistry): Promise<void> {
  await setMeta(CLAVE_REGISTRO, registro);
}

export async function walletsPagados(): Promise<string[]> {
  const ahora = Math.floor(Date.now() / 1000);
  const registro = await cargarRegistro(ahora);
  const vistos = new Set<string>();
  const resultado: string[] = [];
  for (const pago of registro.pagos ?? []) {
    if (typeof pago.from !== 'string') continue;
    const wallet = pago.from.trim().toLowerCase();
    if (wallet === '' || vistos.has(wallet)) continue;
    vistos.add(wallet);
    resultado.push(wallet);
  }
  return resultado;
}

export async function borrarRegistro(): Promise<void> {
  const database = await db();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction('meta', 'readwrite');
    const request = transaction.objectStore('meta').delete(CLAVE_REGISTRO);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

/**
 * Registro local de licencias: TXID usados, fecha máxima vista (anti-reloj)
 * y el derecho de uso vigente. Vive en IndexedDB, en el store `meta`, bajo la
 * clave `license`, para no tocar el esquema de la base.
 */

import { db, getMeta, setMeta } from '../data/db';
import type { PlanId } from './types';

export const CLAVE_REGISTRO = 'license';

export type Derecho = {
  expiresAt: number;
  plan?: PlanId;
};

export type LicenseRegistry = {
  v: 1;
  /** TXID ya aplicados en este equipo. */
  usados: string[];
  /** Segundos Unix máximos vistos, para detectar el reloj hacia atrás. */
  maxVisto: number;
  /** Primer arranque, para la prueba de 7 días. */
  firstRun: number;
  /** Derecho de uso vigente, o `null` si nunca se pagó. */
  derecho: Derecho | null;
};

export function registroVacio(ahora: number): LicenseRegistry {
  return { v: 1, usados: [], maxVisto: ahora, firstRun: ahora, derecho: null };
}

export async function cargarRegistro(ahora: number): Promise<LicenseRegistry> {
  const guardado = await getMeta<LicenseRegistry>(CLAVE_REGISTRO);
  if (!guardado || guardado.v !== 1) return registroVacio(ahora);

  return {
    v: 1,
    usados: Array.isArray(guardado.usados) ? [...guardado.usados] : [],
    maxVisto: typeof guardado.maxVisto === 'number' ? guardado.maxVisto : ahora,
    firstRun: typeof guardado.firstRun === 'number' ? guardado.firstRun : ahora,
    derecho:
      guardado.derecho && typeof guardado.derecho.expiresAt === 'number'
        ? { expiresAt: guardado.derecho.expiresAt, plan: guardado.derecho.plan }
        : null,
  };
}

export async function guardarRegistro(registro: LicenseRegistry): Promise<void> {
  await setMeta(CLAVE_REGISTRO, registro);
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

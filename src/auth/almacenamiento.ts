// src/auth/almacenamiento.ts
// Almacenamiento local completo con garantías de persistencia.
// - Exportación de todos los datos de auth (backup)
// - Importación desde backup
// - Verificación de integridad
// - Limpieza segura

import { secureStorage } from '../platform';
import { almacenarConReintento } from '../platform/retry';

// Claves de almacenamiento de auth
const CLAVES_AUTH = [
  'auth:salt',
  'auth:token',
  'auth:iv',
  'auth:userId',
  'auth:sesion',
  'auth:frase',
  'auth:frase-iv',
  'auth:wallet-tipo',
  'auth:wallet-direccion',
  'auth:wallet-txid',
  'auth:biometria-habilitada',
  'auth:clave-biometrica',
] as const;

// S5-9: claves SaaS que guarda el cliente de servidor (src/auth/servidor.ts)
// y que una limpieza completa tampoco puede dejar atrás: sin esto, tras
// limpiarDatosAuth sobrevivían el refresh token y la caché del entitlement.
// Van aparte de CLAVES_AUTH a propósito: el backup no debe exportar tokens.
const CLAVES_SAAS = [
  'auth:access_token',
  'auth:refresh_token',
  'auth:user_id',
  'auth:metodo',
  'auth:email',
  'auth:sesion_cerrada',
] as const;

export interface DatosAuthBackup {
  version: number;
  fecha: string;
  datos: Record<string, string>;
}

/**
 * Exporta todos los datos de auth a un objeto de backup.
 * Útil para migración o recuperación.
 */
export async function exportarDatosAuth(): Promise<DatosAuthBackup> {
  const datos: Record<string, string> = {};

  for (const clave of CLAVES_AUTH) {
    const valor = await secureStorage.leer(clave);
    if (valor !== null) {
      datos[clave] = valor;
    }
  }

  return {
    version: 1,
    fecha: new Date().toISOString(),
    datos,
  };
}

/**
 * Importa datos de auth desde un backup.
 * Sobrescribe los datos existentes.
 */
export async function importarDatosAuth(backup: DatosAuthBackup): Promise<void> {
  if (backup.version !== 1) {
    throw new Error(`Versión de backup no soportada: ${backup.version}`);
  }

  for (const [clave, valor] of Object.entries(backup.datos)) {
    if (CLAVES_AUTH.includes(clave as (typeof CLAVES_AUTH)[number])) {
      await secureStorage.guardar(clave, valor);
    }
  }
}

/**
 * Verifica la integridad de los datos de auth.
 * Devuelve true si todos los datos esenciales están presentes.
 */
export async function verificarIntegridadAuth(): Promise<{
  ok: boolean;
  faltantes: string[];
}> {
  const esenciales = ['auth:salt', 'auth:token', 'auth:iv', 'auth:userId'];
  const faltantes: string[] = [];

  for (const clave of esenciales) {
    const valor = await secureStorage.leer(clave);
    if (valor === null) {
      faltantes.push(clave);
    }
  }

  return {
    ok: faltantes.length === 0,
    faltantes,
  };
}

/**
 * Limpia todos los datos de auth (logout definitivo), también los SaaS.
 * Usa reintentos para asegurar que todo se borra. El id de dispositivo
 * (klinario_device_id) se conserva: identifica el aparato, no es credencial,
 * y el flujo de reentrada lo reutiliza. Sin red; todo en local.
 */
export async function limpiarDatosAuth(): Promise<void> {
  for (const clave of [...CLAVES_AUTH, ...CLAVES_SAAS]) {
    await almacenarConReintento(async () => {
      await secureStorage.borrar(clave);
    });
  }
  try {
    localStorage.removeItem('klinario_entitlement_cache');
  } catch {
    /* almacenamiento no disponible */
  }
}

/**
 * Verifica que un valor se guardó correctamente.
 * Lee después de escribir y compara.
 */
export async function guardarVerificado(clave: string, valor: string): Promise<boolean> {
  try {
    await secureStorage.guardar(clave, valor);
    const leido = await secureStorage.leer(clave);
    return leido === valor;
  } catch {
    return false;
  }
}

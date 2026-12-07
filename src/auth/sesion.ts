// src/auth/sesion.ts
// Sesión JWT local (sin servidor).
// El JWT se firma con HMAC-SHA256 usando una clave derivada de la clave del usuario.
// Expira en 30 días.

import { SignJWT } from 'jose';
import { secureStorage } from '../platform';

const ALG = 'HS256';
const EXPIRACION = '30d';

export async function crearSesion(claveDerivada: Uint8Array): Promise<string> {
  // Derivar clave de firma de la clave derivada del usuario
  const claveFirma = await crypto.subtle.digest('SHA-256', claveDerivada as BufferSource);

  const userId = (await secureStorage.leer('auth:userId')) ?? 'unknown';

  const jwt = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: ALG })
    .setIssuedAt()
    .setExpirationTime(EXPIRACION)
    .sign(new Uint8Array(claveFirma));

  await secureStorage.guardar('auth:sesion', jwt);
  return jwt;
}

export async function verificarSesion(): Promise<boolean> {
  const jwt = await secureStorage.leer('auth:sesion');
  if (!jwt) return false;

  // Necesitamos la clave derivada para verificar. Si no está disponible (sesión cerrada),
  // intentamos con biometría o contraseña.
  // Por ahora, solo verificamos que el JWT no esté expirado (sin verificar firma).
  // La verificación completa se hace en login().
  try {
    // Decodificar sin verificar (solo para comprobar expiración)
    const parts = jwt.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(atob(parts[1]!));
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) return false;
    return true;
  } catch {
    return false;
  }
}

export async function cerrarSesion(): Promise<void> {
  await secureStorage.borrar('auth:sesion');
}

export async function obtenerUserId(): Promise<string | null> {
  return await secureStorage.leer('auth:userId');
}

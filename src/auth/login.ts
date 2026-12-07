// src/auth/login.ts
// Flujo de login offline.
// 1. Carga salt y token cifrado
// 2. Deriva clave con Argon2id
// 3. Intenta descifrar el token de verificación
// 4. Si éxito → crea sesión JWT

import { derivarClave, base64ToBytes } from './argon2';
import { secureStorage } from '../platform';
import { crearSesion } from './sesion';

export async function login(contraseña: string): Promise<boolean> {
  // 1. Cargar datos almacenados
  const saltB64 = await secureStorage.leer('auth:salt');
  const tokenB64 = await secureStorage.leer('auth:token');
  const ivB64 = await secureStorage.leer('auth:iv');

  if (!saltB64 || !tokenB64 || !ivB64) {
    return false; // No hay cuenta registrada
  }

  // 2. Derivar clave con Argon2id (mismo tiempo que en registro)
  const claveDerivada = await derivarClave({
    password: contraseña,
    salt: base64ToBytes(saltB64),
  });

  // 3. Intentar descifrar el token de verificación
  try {
    const claveCrypto = await crypto.subtle.importKey(
      'raw', claveDerivada as BufferSource, 'AES-GCM', false, ['decrypt']
    );
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(ivB64) as BufferSource },
      claveCrypto,
      base64ToBytes(tokenB64) as BufferSource
    );
    // Si no lanza error, la contraseña es correcta
    await crearSesion(claveDerivada);
    return true;
  } catch {
    return false; // Contraseña incorrecta
  }
}

export async function estaRegistrado(): Promise<boolean> {
  const salt = await secureStorage.leer('auth:salt');
  return salt !== null;
}

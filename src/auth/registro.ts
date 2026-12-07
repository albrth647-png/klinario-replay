// src/auth/registro.ts
// Flujo de registro de usuario offline.
// 1. Valida contraseña (mín. 12 caracteres)
// 2. Deriva clave con Argon2id
// 3. Cifra token de verificación con AES-256-GCM
// 4. Guarda en almacenamiento seguro
// 5. Genera frase de recuperación (BIP39)

import { derivarClave, generarSalt, generarTokenVerificacion, bytesToBase64 } from './argon2';
import { secureStorage } from '../platform';
import { generarFraseRecuperacion } from './recuperacion';

export interface ResultadoRegistro {
  exito: boolean;
  fraseRecuperacion: string;
}

export async function registrarUsuario(contraseña: string): Promise<ResultadoRegistro> {
  // 1. Validar contraseña
  if (contraseña.length < 12) {
    throw new Error('La contraseña debe tener al menos 12 caracteres');
  }

  // 2. Generar salt y token de verificación
  const salt = generarSalt();
  const tokenVerificacion = generarTokenVerificacion();

  // 3. Derivar clave con Argon2id
  const claveDerivada = await derivarClave({ password: contraseña, salt });

  // 4. Cifrar token de verificación con AES-256-GCM
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const claveCrypto = await crypto.subtle.importKey(
    'raw', claveDerivada as BufferSource, 'AES-GCM', false, ['encrypt']
  );
  const tokenCifrado = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, claveCrypto, tokenVerificacion as BufferSource
  );

  // 5. Guardar en almacenamiento seguro
  await secureStorage.guardar('auth:salt', bytesToBase64(salt));
  await secureStorage.guardar('auth:token', bytesToBase64(new Uint8Array(tokenCifrado)));
  await secureStorage.guardar('auth:iv', bytesToBase64(iv));

  // 6. Generar frase de recuperación (BIP39)
  const fraseRecuperacion = generarFraseRecuperacion();

  // 7. Guardar frase cifrada (con la clave derivada)
  const ivFrase = crypto.getRandomValues(new Uint8Array(12));
  const fraseCifrada = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivFrase },
    claveCrypto,
    new TextEncoder().encode(fraseRecuperacion)
  );
  await secureStorage.guardar('auth:frase', bytesToBase64(new Uint8Array(fraseCifrada)));
  await secureStorage.guardar('auth:frase-iv', bytesToBase64(ivFrase));

  // 8. Generar ID de usuario
  const userId = crypto.randomUUID();
  await secureStorage.guardar('auth:userId', userId);

  return { exito: true, fraseRecuperacion };
}

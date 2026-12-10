// src/auth/recuperacion.ts
// Recuperación de contraseña sin servidor: frase BIP39 (12 palabras).
// La frase se genera al registrarse y el usuario la guarda (papel, gestor de contraseñas).

import { generateMnemonic, validateMnemonic, mnemonicToSeedSync } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { derivarClave, bytesToBase64, base64ToBytes } from './argon2';
import { secureStorage } from '../platform';

export function generarFraseRecuperacion(): string {
  // 128 bits de entropía → 12 palabras
  return generateMnemonic(wordlist, 128);
}

export function validarFrase(frase: string): boolean {
  return validateMnemonic(frase, wordlist);
}

export async function recuperarConFrase(
  frase: string,
  nuevaContraseña: string
): Promise<boolean> {
  // 1. Validar frase
  if (!validarFrase(frase)) return false;

  // 2. Derivar semilla de la frase
  const semilla = mnemonicToSeedSync(frase);

  // 3. Cargar datos almacenados
  const tokenB64 = await secureStorage.leer('auth:token');
  const ivB64 = await secureStorage.leer('auth:iv');
  if (!tokenB64 || !ivB64) return false;

  // 4. Derivar clave con Argon2id usando la semilla como salt
  const claveDerivada = await derivarClave({
    password: nuevaContraseña,
    salt: semilla.slice(0, 16),
  });

  // 5. Intentar descifrar el token de verificación
  try {
    const claveCrypto = await crypto.subtle.importKey(
      'raw', claveDerivada as BufferSource, 'AES-GCM', false, ['decrypt']
    );
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(ivB64) as BufferSource },
      claveCrypto,
      base64ToBytes(tokenB64) as BufferSource
    );
    // Contraseña nueva verificada, actualizar almacenamiento. S5-11: la
    // frase presentada se re-cifra con la clave nueva; sin esto, tras una
    // recuperación, auth:frase seguía cifrada con la contraseña vieja y una
    // segunda recuperación (o cualquier lectura futura) quedaba imposible.
    await actualizarContraseña(nuevaContraseña, semilla.slice(0, 16), frase);
    return true;
  } catch {
    return false;
  }
}

async function actualizarContraseña(
  nuevaContraseña: string,
  nuevoSalt: Uint8Array,
  frase: string
): Promise<void> {
  const claveDerivada = await derivarClave({
    password: nuevaContraseña,
    salt: nuevoSalt,
  });

  const tokenVerificacion = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const claveCrypto = await crypto.subtle.importKey(
    'raw', claveDerivada as BufferSource, 'AES-GCM', false, ['encrypt']
  );
  const tokenCifrado = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    claveCrypto,
    tokenVerificacion as BufferSource
  );

  await secureStorage.guardar('auth:salt', bytesToBase64(nuevoSalt));
  await secureStorage.guardar('auth:token', bytesToBase64(new Uint8Array(tokenCifrado)));
  await secureStorage.guardar('auth:iv', bytesToBase64(iv));
  // S5-11: re-cifrar la frase con la clave nueva (nuevo IV, como en registro).
  const ivFrase = crypto.getRandomValues(new Uint8Array(12));
  const fraseCifrada = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivFrase },
    claveCrypto,
    new TextEncoder().encode(frase) as BufferSource
  );
  await secureStorage.guardar('auth:frase', bytesToBase64(new Uint8Array(fraseCifrada)));
  await secureStorage.guardar('auth:frase-iv', bytesToBase64(ivFrase));
  // La clave biométrica derivada era de la contraseña vieja: no sirve.
  await secureStorage.borrar('auth:clave-biometrica');
  await secureStorage.borrar('auth:biometria-habilitada');
}

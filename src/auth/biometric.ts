// src/auth/biometric.ts
// Biometría multiplataforma.
// La biometría NO reemplaza la contraseña. Cifra la clave derivada del usuario
// con la clave biométrica del OS. Así:
//   - Si biometría falla → contraseña disponible
//   - Si contraseña se olvida → biometría puede desbloquear (si configurada)
//   - Si ambos fallan → frase BIP39

import { biometric } from '../platform';
import { secureStorage } from '../platform';
import { derivarClave, bytesToBase64, base64ToBytes } from './argon2';
import { crearSesion } from './sesion';

export async function loginConBiometria(): Promise<boolean> {
  // 1. Verificar disponibilidad
  if (!await biometric.disponible()) return false;

  // 2. Autenticar con biometría
  const autenticado = await biometric.autenticar('Desbloquear klinario-replay');
  if (!autenticado) return false;

  // 3. Leer la clave derivada cifrada
  const claveCifradaB64 = await secureStorage.leer('auth:clave-biometrica');
  if (!claveCifradaB64) return false;

  // 4. Descifrar con la clave biométrica del OS
  // (Implementación depende de la plataforma; por ahora, placeholder)
  // En Android: Keystore con setUserAuthenticationRequired
  // En Electron: safeStorage + Windows Hello/Touch ID
  const claveDerivada = await descifrarConBiometria(claveCifradaB64);
  if (!claveDerivada) return false;

  // 5. Crear sesión
  await crearSesion(claveDerivada);
  return true;
}

export async function habilitarBiometria(contraseña: string): Promise<boolean> {
  // 1. Verificar disponibilidad
  if (!await biometric.disponible()) return false;

  // 2. Autenticar con biometría (para verificar que funciona)
  const autenticado = await biometric.autenticar('Habilitar biometría para klinario-replay');
  if (!autenticado) return false;

  // 3. Derivar clave con la contraseña
  const saltB64 = await secureStorage.leer('auth:salt');
  if (!saltB64) return false;

  const claveDerivada = await derivarClave({
    password: contraseña,
    salt: base64ToBytes(saltB64),
  });

  // 4. Cifrar la clave derivada con la clave biométrica del OS
  const claveCifrada = await cifrarConBiometria(claveDerivada);
  if (!claveCifrada) return false;

  // 5. Guardar
  await secureStorage.guardar('auth:clave-biometrica', bytesToBase64(claveCifrada));
  await secureStorage.guardar('auth:biometria-habilitada', 'true');

  return true;
}

export async function biometriaHabilitada(): Promise<boolean> {
  const flag = await secureStorage.leer('auth:biometria-habilitada');
  return flag === 'true';
}

// ── Helpers (placeholder para implementación nativa) ─────────────────

async function cifrarConBiometria(clave: Uint8Array): Promise<Uint8Array | null> {
  // S5-8 (fail-closed): sin clave biométrica del SO no hay cifrado real.
  // Guardar la clave derivada en claro (el fallback anterior) era peor que
  // no habilitar la biometría. Android: Keystore con
  // setUserAuthenticationRequired(true); Electron: safeStorage + Touch ID/
  // Windows Hello. Hasta que una plataforma lo exponga: no se guarda nada.
  console.warn('[biometric] cifrado biométrico no disponible en esta plataforma');
  void clave;
  return null;
}

async function descifrarConBiometria(claveCifradaB64: string): Promise<Uint8Array | null> {
  // S5-8: ver cifrarConBiometria. Sin plataforma, nada que descifrar.
  console.warn('[biometric] descifrado biométrico no disponible en esta plataforma');
  void claveCifradaB64;
  return null;
}

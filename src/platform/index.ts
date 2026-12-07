// src/platform/index.ts
// Adaptador de plataforma: almacenamiento seguro y biometría.
// La UI y la lógica de negocio NUNCA importan un adaptador directamente.
// Siempre usan `secureStorage` y `biometric` de este módulo.

import { Capacitor } from '@capacitor/core';
import { SecureStorageResiliente } from './storage-resiliente';

// ── Interfaces ──────────────────────────────────────────────────────

export interface SecureStorage {
  guardar(clave: string, valor: string): Promise<void>;
  leer(clave: string): Promise<string | null>;
  borrar(clave: string): Promise<void>;
}

export interface BiometricAuth {
  disponible(): Promise<boolean>;
  autenticar(razon: string): Promise<boolean>;
}

// ── Selector de plataforma ──────────────────────────────────────────

let secureStorageRaw: SecureStorage;
let biometric: BiometricAuth;

const plataforma = Capacitor.getPlatform(); // 'android' | 'ios' | 'electron' | 'web'

if (plataforma === 'android') {
  const { AndroidKeystoreStorage } = await import('./android-keystore');
  const { AndroidBiometric } = await import('./android-biometric');
  secureStorageRaw = new AndroidKeystoreStorage();
  biometric = new AndroidBiometric();
} else if (plataforma === 'electron') {
  const { DesktopSafeStorage } = await import('./desktop-safestorage');
  const { DesktopBiometric } = await import('./desktop-biometric');
  secureStorageRaw = new DesktopSafeStorage();
  biometric = new DesktopBiometric();
} else {
  const { WebCryptoStorage } = await import('./web-crypto');
  const { WebBiometric } = await import('./web-biometric');
  secureStorageRaw = new WebCryptoStorage();
  biometric = new WebBiometric();
}

// Envolver con reintentos y verificación post-escritura (nada se pierde)
const secureStorage = new SecureStorageResiliente(secureStorageRaw);

export { secureStorage, biometric };
// Types are already declared above

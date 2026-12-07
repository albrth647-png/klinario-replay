// src/auth/argon2.ts
// Derivación de claves con Argon2id (hash-wasm).
// Parámetros según OWASP Password Storage Cheat Sheet (2026):
//   - Memoria: 19 MiB (19456 KiB)
//   - Iteraciones: 2
//   - Paralelismo: 1
//   - Longitud del hash: 32 bytes (256 bits, para AES-256-GCM)

import { argon2id } from 'hash-wasm';

export interface ParametrosArgon2 {
  password: string;
  salt: Uint8Array;
}

export async function derivarClave(params: ParametrosArgon2): Promise<Uint8Array> {
  return await argon2id({
    password: params.password,
    salt: params.salt,
    parallelism: 1,
    iterations: 2,
    memorySize: 19456, // 19 MiB en KiB
    hashLength: 32,    // 256 bits
    outputType: 'binary',
  });
}

export function generarSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

export function generarTokenVerificacion(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

// ── Utilidades de codificación ──────────────────────────────────────

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

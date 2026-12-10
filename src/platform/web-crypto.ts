// src/platform/web-crypto.ts
// Almacenamiento en web: Web Crypto API (AES-256-GCM) + IndexedDB.
//
// Web Crypto solo existe en contextos seguros (https o localhost). Al abrir
// la PWA por la IP de la red (http://10.x, http://192.168.x) el navegador no
// expone `crypto.subtle` y el guardado fallaba: el login llegaba al servidor
// pero la sesión no se conservaba en el dispositivo. En ese caso usamos un
// almacén local de respaldo para que la sesión persista igualmente.

import type { SecureStorage } from './index';

const DB_NAME = 'klinario-secure';
const STORE_NAME = 'secrets';
const LS_PREFIX = 'klinario-secure:';

function puedeCifrar(): boolean {
  return (
    typeof crypto !== 'undefined' &&
    typeof crypto.subtle !== 'undefined' &&
    typeof indexedDB !== 'undefined'
  );
}

function aBase64(texto: string): string {
  const bytes = new TextEncoder().encode(texto);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function deBase64(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// Respaldo cuando no hay contexto seguro (IP de red, navegador restringido)
// o cuando IndexedDB está bloqueado. `memoria` cubre los entornos sin
// localStorage (tests en Node).
const memoria = new Map<string, string>();

function guardarRespaldo(clave: string, valor: string): void {
  memoria.set(clave, valor);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_PREFIX + clave, aBase64(valor));
    }
  } catch {
    /* almacenamiento restringido: queda en memoria */
  }
}

function leerRespaldo(clave: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      const valor = localStorage.getItem(LS_PREFIX + clave);
      if (valor !== null) return deBase64(valor);
    }
  } catch {
    /* almacenamiento restringido */
  }
  return memoria.get(clave) ?? null;
}

function borrarRespaldo(clave: string): void {
  memoria.delete(clave);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LS_PREFIX + clave);
    }
  } catch {
    /* almacenamiento restringido */
  }
}

async function abrirDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function obtenerClaveDispositivo(): Promise<CryptoKey> {
  // En producción, esta clave debería venir de un almacenamiento seguro del OS.
  // En web/dev, derivamos una clave del dispositivo (fallback razonable).
  let seed: string;
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
    seed = navigator.userAgent + window.location.origin;
  } else {
    seed = 'klinario-test-seed-node';
  }
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(seed),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: new Uint8Array(16), iterations: 100000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export class WebCryptoStorage implements SecureStorage {
  async guardar(clave: string, valor: string): Promise<void> {
    if (!puedeCifrar()) {
      guardarRespaldo(clave, valor);
      return;
    }

    try {
      const db = await abrirDB();
      const claveCrypto = await obtenerClaveDispositivo();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cifrado = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        claveCrypto,
        new TextEncoder().encode(valor),
      );
      const datos = new Uint8Array(iv.length + cifrado.byteLength);
      datos.set(iv);
      datos.set(new Uint8Array(cifrado), iv.length);

      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(datos.buffer, clave);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      // S5-3(a): la escritura cifrada tuvo éxito — la copia en claro del
      // respaldo ya no hace falta y no debe sobrevivir en localStorage.
      borrarRespaldo(clave);
    } catch {
      // IndexedDB bloqueado o contexto restringido: no perder la sesión.
      guardarRespaldo(clave, valor);
    }
  }

  async leer(clave: string): Promise<string | null> {
    if (puedeCifrar()) {
      try {
        const db = await abrirDB();
        const tx = db.transaction(STORE_NAME, 'readonly');
        const request = tx.objectStore(STORE_NAME).get(clave);
        const buffer = await new Promise<ArrayBuffer | undefined>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        db.close();

        if (buffer !== undefined && buffer !== null) {
          const datos = new Uint8Array(buffer);
          const iv = datos.slice(0, 12);
          const cifrado = datos.slice(12);
          const claveCrypto = await obtenerClaveDispositivo();
          const descifrado = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv },
            claveCrypto,
            cifrado,
          );
          return new TextDecoder().decode(descifrado);
        }
      } catch {
        // Cae al respaldo.
      }
    }

    return leerRespaldo(clave);
  }

  async borrar(clave: string): Promise<void> {
    borrarRespaldo(clave);

    if (!puedeCifrar()) return;
    try {
      const db = await abrirDB();
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(clave);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      /* el respaldo ya se borró */
    }
  }
}

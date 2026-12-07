// src/platform/web-crypto.ts
// Almacenamiento seguro en web/Electron: Web Crypto API (AES-256-GCM) + IndexedDB.
// Usado como fallback en desarrollo y en Electron hasta que se implemente
// safeStorage nativo via IPC (ver plan, Bloque 1, paso 1.4-1.5).
//
// La clave de cifrado se deriva del dispositivo (no es tan segura como Keystore/safeStorage,
// pero cifra los datos en reposo).

import type { SecureStorage } from './index';

const DB_NAME = 'klinario-secure';
const STORE_NAME = 'secrets';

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
  // En web/dev, derivamos una clave del user-agent + origen (no es ideal, pero es un fallback).
  // En entorno Node (tests), usamos un valor fijo.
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
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: new Uint8Array(16), iterations: 100000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export class WebCryptoStorage implements SecureStorage {
  async guardar(clave: string, valor: string): Promise<void> {
    const db = await abrirDB();
    const claveCrypto = await obtenerClaveDispositivo();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cifrado = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      claveCrypto,
      new TextEncoder().encode(valor)
    );
    const datos = new Uint8Array(iv.length + cifrado.byteLength);
    datos.set(iv);
    datos.set(new Uint8Array(cifrado), iv.length);

    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(datos.buffer, clave);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  async leer(clave: string): Promise<string | null> {
    try {
      const db = await abrirDB();
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(clave);
      const buffer = await new Promise<ArrayBuffer | undefined>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();

      if (!buffer) return null;

      const datos = new Uint8Array(buffer);
      const iv = datos.slice(0, 12);
      const cifrado = datos.slice(12);
      const claveCrypto = await obtenerClaveDispositivo();
      const descifrado = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        claveCrypto,
        cifrado
      );
      return new TextDecoder().decode(descifrado);
    } catch {
      return null;
    }
  }

  async borrar(clave: string): Promise<void> {
    const db = await abrirDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(clave);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }
}

// src/platform/desktop-safestorage.ts
// Almacenamiento seguro en Electron (PC).
// Usa safeStorage nativo via IPC (desktopSecure, expuesto por preload custom).
// Fallback a Web Crypto + IndexedDB si safeStorage no está disponible.

import type { SecureStorage } from './index';
import { WebCryptoStorage } from './web-crypto';
import { almacenarConReintento } from './retry';

// Tipo del objeto desktopSecure expuesto por el preload
interface DesktopSecure {
  disponible(): Promise<boolean>;
  guardar(clave: string, valor: string): Promise<void>;
  leer(clave: string): Promise<string | null>;
  borrar(clave: string): Promise<void>;
}

function obtenerDesktopSecure(): DesktopSecure | null {
  if (typeof window !== 'undefined' && (window as any).desktopSecure) {
    return (window as any).desktopSecure as DesktopSecure;
  }
  return null;
}

export class DesktopSafeStorage implements SecureStorage {
  private readonly fallback = new WebCryptoStorage();

  async guardar(clave: string, valor: string): Promise<void> {
    const ds = obtenerDesktopSecure();
    if (ds) {
      try {
        const disponible = await ds.disponible();
        if (disponible) {
          await almacenarConReintento(() => ds.guardar(clave, valor));
          return;
        }
      } catch {
        // Fallback a Web Crypto
      }
    }
    await this.fallback.guardar(clave, valor);
  }

  async leer(clave: string): Promise<string | null> {
    const ds = obtenerDesktopSecure();
    if (ds) {
      try {
        const disponible = await ds.disponible();
        if (disponible) {
          return await almacenarConReintento(() => ds.leer(clave));
        }
      } catch {
        // Fallback a Web Crypto
      }
    }
    return this.fallback.leer(clave);
  }

  async borrar(clave: string): Promise<void> {
    const ds = obtenerDesktopSecure();
    if (ds) {
      try {
        const disponible = await ds.disponible();
        if (disponible) {
          await almacenarConReintento(() => ds.borrar(clave));
          return;
        }
      } catch {
        // Fallback a Web Crypto
      }
    }
    await this.fallback.borrar(clave);
  }
}

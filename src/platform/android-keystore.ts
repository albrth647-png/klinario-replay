// src/platform/android-keystore.ts
// Almacenamiento seguro en Android: Android Keystore (AES) vía
// @aparajita/capacitor-secure-storage. La clave vive en el Keystore del
// sistema (TEE/StrongBox), no en el código ni en localStorage.

import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import type { SecureStorage as SecureStoragePort } from './index';

export class AndroidKeystoreStorage implements SecureStoragePort {
  async guardar(clave: string, valor: string): Promise<void> {
    await SecureStorage.set(clave, valor);
  }

  async leer(clave: string): Promise<string | null> {
    try {
      const valor = await SecureStorage.get(clave);
      if (valor === null || valor === undefined) return null;
      return typeof valor === 'string' ? valor : JSON.stringify(valor);
    } catch {
      return null;
    }
  }

  async borrar(clave: string): Promise<void> {
    await SecureStorage.remove(clave);
  }
}

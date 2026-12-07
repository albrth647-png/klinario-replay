// src/platform/storage-resiliente.ts
// Wrapper de SecureStorage con:
//   - Reintentos automáticos (backoff exponencial)
//   - Verificación post-escritura (lee después de escribir)
//   - Persistencia garantizada (no se pierde nada)
//   - Logging de errores para debugging

import type { SecureStorage } from './index';
import { almacenarConReintento } from './retry';

export class SecureStorageResiliente implements SecureStorage {
  constructor(private readonly inner: SecureStorage) {}

  async guardar(clave: string, valor: string): Promise<void> {
    await almacenarConReintento(async () => {
      await this.inner.guardar(clave, valor);

      // Verificación post-escritura: leer para confirmar
      const leido = await this.inner.leer(clave);
      if (leido !== valor) {
        throw new Error(`Verificación fallida: el valor guardado no coincide para "${clave}"`);
      }
    });
  }

  async leer(clave: string): Promise<string | null> {
    return almacenarConReintento(async () => {
      return await this.inner.leer(clave);
    });
  }

  async borrar(clave: string): Promise<void> {
    await almacenarConReintento(async () => {
      await this.inner.borrar(clave);

      // Verificación post-borrado: confirmar que ya no existe
      const leido = await this.inner.leer(clave);
      if (leido !== null) {
        throw new Error(`Verificación fallida: no se pudo borrar "${clave}"`);
      }
    });
  }
}

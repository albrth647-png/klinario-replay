// electron/capacitor.electron.config.ts
import { defineConfig } from '@capawesome/capacitor-electron/config';
import { ipcMain, safeStorage, BrowserWindow } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs/promises';

const STORAGE_DIR = path.join(
  process.env.APPDATA || process.env.HOME || '',
  'klinario-secure'
);

export default defineConfig({
  window: {
    width: 1200,
    height: 800,
  },
  hooks: {
    beforeReady: (app) => {
      // Asegurar que el directorio de almacenamiento existe
      fs.mkdir(STORAGE_DIR, { recursive: true }).catch(() => {});

      // Registrar handlers IPC para safeStorage nativo
      ipcMain.handle('safeStorage:disponible', async () => {
        return safeStorage.isAsyncEncryptionAvailable();
      });

      ipcMain.handle('safeStorage:guardar', async (_event, clave: string, valor: string) => {
        if (!safeStorage.isAsyncEncryptionAvailable()) {
          throw new Error('Cifrado no disponible en este sistema');
        }
        const cifrado = await safeStorage.encryptStringAsync(valor);
        await fs.writeFile(path.join(STORAGE_DIR, `${clave}.enc`), cifrado);

        // Verificación post-escritura
        const leido = await fs.readFile(path.join(STORAGE_DIR, `${clave}.enc`));
        if (!leido.equals(cifrado)) {
          throw new Error('Verificación post-escritura fallida');
        }
      });

      ipcMain.handle('safeStorage:leer', async (_event, clave: string) => {
        try {
          const cifrado = await fs.readFile(path.join(STORAGE_DIR, `${clave}.enc`));
          return await safeStorage.decryptStringAsync(cifrado);
        } catch {
          return null;
        }
      });

      ipcMain.handle('safeStorage:borrar', async (_event, clave: string) => {
        try {
          await fs.unlink(path.join(STORAGE_DIR, `${clave}.enc`));
        } catch {
          // Ignorar si no existe
        }
      });
    },
    windowFactory: (options) => {
      // Inyectar preload custom (safeStorage + Capacitor bridge)
      const preloadPath = path.join(__dirname, 'preload.js');
      return new BrowserWindow({
        ...options,
        webPreferences: {
          ...options.webPreferences,
          preload: preloadPath,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
    },
  },
});

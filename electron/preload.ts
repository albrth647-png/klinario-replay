// electron/preload.ts
// Preload custom: carga el preload de la plataforma (para el bridge de Capacitor)
// y expone desktopSecure via contextBridge para safeStorage nativo (IPC).

import { contextBridge, ipcRenderer } from 'electron';

// Cargar el preload de la plataforma (Capacitor bridge)
// En dev: node_modules/@capawesome/capacitor-electron/dist/preload/index.js
// En prod: node_modules/@capawesome/capacitor-electron/dist/preload/index.js (vendored)
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('../node_modules/@capawesome/capacitor-electron/dist/preload/index.js');
} catch (e) {
  // Intentar desde el directorio de build (producción)
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../../node_modules/@capawesome/capacitor-electron/dist/preload/index.js');
  } catch (e2) {
    console.error('No se pudo cargar el preload de la plataforma:', e2);
  }
}

// Exponer desktopSecure via contextBridge
contextBridge.exposeInMainWorld('desktopSecure', {
  disponible: () => ipcRenderer.invoke('safeStorage:disponible'),
  guardar: (clave: string, valor: string) => ipcRenderer.invoke('safeStorage:guardar', clave, valor),
  leer: (clave: string) => ipcRenderer.invoke('safeStorage:leer', clave),
  borrar: (clave: string) => ipcRenderer.invoke('safeStorage:borrar', clave),
});

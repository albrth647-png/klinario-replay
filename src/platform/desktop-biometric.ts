// src/platform/desktop-biometric.ts
// Biometría en Electron (PC): Touch ID (macOS), Windows Hello (Windows).
// Linux no tiene API estándar de biometría → disponible() devuelve false.

import type { BiometricAuth } from './index';

export class DesktopBiometric implements BiometricAuth {
  async disponible(): Promise<boolean> {
    // En Electron, verificar si el OS soporta biometría
    // via IPC al main process (safeStorage + systemPreferences)
    try {
      // TODO: implementar via IPC cuando se añada safeStorage nativo
      // Por ahora, verificar via navigator (no disponible en Electron renderer por defecto)
      return false;
    } catch {
      return false;
    }
  }

  async autenticar(_razon: string): Promise<boolean> {
    // TODO: implementar via IPC (Touch ID / Windows Hello)
    // Por ahora, no disponible
    return false;
  }
}

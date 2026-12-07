// src/platform/web-biometric.ts
// Biometría en web (desarrollo): no disponible por defecto.
// En producción (Android/Electron), se usan los adaptadores nativos.

import type { BiometricAuth } from './index';

export class WebBiometric implements BiometricAuth {
  async disponible(): Promise<boolean> {
    // Web Authentication API (WebAuthn) podría usarse, pero es complejo
    // y no es el mismo flujo que biometría nativa.
    return false;
  }

  async autenticar(_razon: string): Promise<boolean> {
    return false;
  }
}

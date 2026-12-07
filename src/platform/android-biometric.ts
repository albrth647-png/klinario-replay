// src/platform/android-biometric.ts
// Biometría en Android: BiometricPrompt (huella, face, iris).

import type { BiometricAuth } from './index';

declare const BiometricAuthPlugin: {
  checkBiometry(): Promise<{ isAvailable: boolean }>;
  authenticate(options: {
    reason: string;
    title: string;
    subtitle: string;
    description: string;
  }): Promise<void>;
};

export class AndroidBiometric implements BiometricAuth {
  async disponible(): Promise<boolean> {
    try {
      const result = await BiometricAuthPlugin.checkBiometry();
      return result.isAvailable;
    } catch {
      return false;
    }
  }

  async autenticar(razon: string): Promise<boolean> {
    try {
      await BiometricAuthPlugin.authenticate({
        reason: razon,
        title: 'klinario-replay',
        subtitle: 'Autenticación biométrica',
        description: razon,
      });
      return true;
    } catch {
      return false;
    }
  }
}

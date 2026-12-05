# Plan: Capacitor + Electron — Autenticación Offline y PC

> Estado: **propuesta, sin implementar.**
> Base: código real de `klinario-replay` (revisado archivo por archivo) + investigación de
> diciembre 2026 sobre Capacitor, Electron, Argon2id, safeStorage y plataformas multiplataforma.
>
> **Decisión de producto:** la app sigue **100 % offline**. El servidor (panel) **solo observa**:
> no decide si la app funciona, no verifica pagos y no es requisito para usar el replay.
> La autenticación es **local** (Argon2id), la identidad es la **wallet cripto que pagó**
> + atestación de hardware (Android), y el pago cripto (TRC20/BEP20) se conserva intacto.
>
> **Decisión de framework:** Capacitor para Android + Capawesome Electron Platform para PC.
> No se migra a Tauri ni Flutter. El código web (HTML/CSS/JS) se reutiliza al 100 %.

---

## 0. Resumen ejecutivo

Se añade **soporte para PC (Windows/macOS/Linux)** a la app existente usando **Capawesome Capacitor
Electron Platform** (`@capawesome/capacitor-electron`), que envuelve la misma build web en un shell
Electron con seguridad por defecto. Además se implementa un **sistema de autenticación offline**
basado en Argon2id (derivación de claves), almacenamiento seguro por plataforma (Keystore en
Android, `safeStorage` async en Electron), sesión JWT local, biometría opcional y recuperación
de contraseña sin servidor (frase BIP39 + firma de wallet cripto).

### Lo que se gana

- App funciona en **Android + PC** desde un solo codebase web.
- **Login/registro offline** sin ningún servidor: la contraseña deriva una clave con Argon2id.
- **Almacenamiento seguro** por plataforma: Keystore (Android), safeStorage (Electron), Web Crypto (dev).
- **Biometría opcional** para login instantáneo (huella/face en Android, Windows Hello/Touch ID en PC).
- **Recuperación de contraseña** sin servidor: frase BIP39 (12 palabras) + firma de wallet cripto.
- **Identidad = wallet cripto que pagó** + atestación de hardware (Android). No se necesita email ni OAuth.
- **OTA updates** en ambos (Capacitor Live Updates + Electron autoUpdater de Capawesome).
- **Sistema de pago cripto intacto** (TRC20/BEP20, sin cambios).
- **Atestación de hardware intacta** (plugin Java Android, sin cambios).

### Lo que NO cambia

- `src/pago/` — Sistema de pago cripto (intacto).
- `src/identidad/` — Atestación de hardware Android (intacto).
- `src/features/pago/` — UI de pago (intacta).
- `tools/` — Verificador Node.js y panel (intactos).
- `tests/` existentes — Se añaden tests nuevos, no se borran los actuales.

### Dependencias nuevas (mínimas)

| Paquete | Propósito | Tamaño (gzipped) |
|---|---|---|
| `hash-wasm` | Argon2id WASM | ~7 KB |
| `@scure/bip39` | Frase de recuperación | ~5 KB |
| `jose` | JWT local (HMAC-SHA256) | ~15 KB |
| `@capawesome/capacitor-electron` | Plataforma Electron (devDep) | — |

**Total añadido: ~27 KB gzipped.** Sin compilación nativa. Sin módulos node-gyp.

---

## 1. Revisión del código: dónde encaja cada pieza

Revisado: `src/pago/*`, `src/identidad/*`, `src/features/*`, `src/app/*`, `capacitor.config.ts`,
`vite.config.ts`, `package.json`, `src/platform/` (no existe aún), `tests/`.

| Pieza del plan | Dónde encaja exactamente | Estado |
|---|---|---|
| Derivación de claves | `src/auth/argon2.ts` (nuevo) | ➕ nuevo |
| Almacenamiento seguro | `src/platform/index.ts` + adaptadores (nuevo) | ➕ nuevo |
| Registro de usuario | `src/auth/registro.ts` (nuevo) | ➕ nuevo |
| Login de usuario | `src/auth/login.ts` (nuevo) | ➕ nuevo |
| Sesión JWT local | `src/auth/sesion.ts` (nuevo) | ➕ nuevo |
| Biometría | `src/auth/biometric.ts` (nuevo) | ➕ nuevo |
| Recuperación contraseña | `src/auth/recuperacion.ts` (nuevo) | ➕ nuevo |
| Selector de plataforma | `src/platform/index.ts` (nuevo) | ➕ nuevo |
| Adaptador Android | `src/platform/android-keystore.ts` (nuevo) | ➕ nuevo |
| Adaptador Electron | `src/platform/desktop-safestorage.ts` (nuevo) | ➕ nuevo |
| Adaptador Web (dev) | `src/platform/web-crypto.ts` (nuevo) | ➕ nuevo |
| UI de login/registro | `src/features/auth/` (nuevo) | ➕ nuevo |
| Shell Electron | `electron/` (generado por Capawesome) | ➕ nuevo |
| Pago cripto | `src/pago/*` | ✅ intacto, sin cambios |
| Atestación HW | `src/identidad/*` + plugin Java | ✅ intacto, sin cambios |
| Panel de admin | `tools/panel/` | ✅ intacto, sin cambios |
| Tests existentes | `tests/` | ✅ sin cambios; se añaden nuevos |

### Consecuencias de esta revisión

1. **No se toca `DB_VERSION` ni IndexedDB.** La autenticación usa `secureStorage` (Keystore/safeStorage),
   no IndexedDB. La base de datos existente sigue intacta.
2. **No se rompe la arquitectura.** El patrón de adaptador de plataforma se añade como módulo nuevo
   (`src/platform/`), no se modifican módulos existentes.
3. **`src/pago/` y `src/identidad/` no se tocan.** El sistema de pago y la atestación de hardware
   siguen funcionando exactamente igual.
4. **Los tests existentes pasan sin cambios.** Se añaden tests nuevos en `tests/auth-*` y
   `tests/platform-*`.

---

## 2. Arquitectura

### 2.1 Estructura de archivos objetivo

```
klinario-replay/
├── src/
│   ├── auth/                          ← NUEVO: autenticación offline
│   │   ├── argon2.ts                  ← Derivación de claves (hash-wasm)
│   │   ├── registro.ts                ← Flujo de registro
│   │   ├── login.ts                   ← Flujo de login
│   │   ├── sesion.ts                  ← JWT local (jose)
│   │   ├── biometric.ts               ← Biometría multiplataforma
│   │   └── recuperacion.ts            ← BIP39 + backup cifrado
│   ├── platform/                      ← NUEVO: adaptadores por plataforma
│   │   ├── index.ts                   ← Selector + interfaces
│   │   ├── android-keystore.ts        ← Android: Keystore (AES-256-GCM)
│   │   ├── desktop-safestorage.ts     ← Electron: safeStorage async
│   │   └── web-crypto.ts              ← Web: Web Crypto API (dev fallback)
│   ├── pago/                          ← INTACTO
│   ├── identidad/                     ← INTACTO
│   ├── features/
│   │   ├── auth/                      ← NUEVO: UI de login/registro
│   │   │   ├── view-login.ts
│   │   │   ├── view-registro.ts
│   │   │   └── view-recuperacion.ts
│   │   ├── pago/                      ← INTACTO
│   │   └── shell/                     ← MODIFICADO: añadir rutas auth
│   └── ...
├── electron/                          ← NUEVO: generado por Capawesome
│   ├── main.ts                        ← Main process
│   ├── preload.ts                     ← Preload (contextBridge)
│   └── builder.yml                    ← Config de build
├── android/                           ← INTACTO (Capacitor)
├── tools/                             ← INTACTO
├── tests/
│   ├── auth-argon2.test.ts            ← NUEVO
│   ├── auth-registro.test.ts          ← NUEVO
│   ├── auth-login.test.ts             ← NUEVO
│   ├── auth-sesion.test.ts            ← NUEVO
│   ├── platform-android.test.ts       ← NUEVO
│   ├── platform-desktop.test.ts       ← NUEVO
│   └── ... (existentes, sin cambios)
└── ...
```

### 2.2 Diagrama de arquitectura

```
┌─────────────────────────────────────────────────────────────────────┐
│                    APP OFFLINE (Android + PC)                        │
│                                                                     │
│  ┌──────────────┐     ┌──────────────┐     ┌────────────────────┐  │
│  │  Login UI     │────▶│  Argon2id    │────▶│ Clave derivada     │  │
│  │ (contraseña)  │     │ (hash-wasm)  │     │ (32 bytes)         │  │
│  └──────────────┘     └──────────────┘     └────────┬───────────┘  │
│                                                      │              │
│  ┌───────────────────────────────────────────────────┘              │
│  │                                                                   │
│  ▼                                                                   │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │  Almacenamiento seguro (adaptador por plataforma)           │    │
│  │                                                              │    │
│  │  Android:  Keystore (AES-256-GCM, TEE/StrongBox)            │    │
│  │  Electron: safeStorage async (DPAPI/Keychain/libsecret)      │    │
│  │  Web(dev): Web Crypto API + IndexedDB cifrado                │    │
│  └──────────────────────────────────────────────────────────────┘    │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │  Datos cifrados con la clave derivada                        │    │
│  │  • Token de verificación (AES-256-GCM)                      │    │
│  │  • Sesión JWT (HMAC-SHA256, expira en 30 días)              │    │
│  │  • Frase de recuperación cifrada (BIP39)                    │    │
│  │  • Configuración del usuario                                │    │
│  └──────────────────────────────────────────────────────────────┘    │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │  Identidad = Wallet cripto que pagó (TRC20/BEP20)           │    │
│  │  + Atestación de hardware (Android, plugin Java existente)   │    │
│  └──────────────────────────────────────────────────────────────┘    │
│                                                                     │
│  Internet SOLO para:                                                │
│  • Verificar pago en blockchain (ya existe)                         │
│  • Atestación de hardware (Android, ya existe)                     │
│  • Sync opcional a nube (si el usuario quiere)                     │
└─────────────────────────────────────────────────────────────────────┘
```

### 2.3 Patrón de adaptador de plataforma

El error más común en apps multi-plataforma es esparcir `if (isElectron)` por toda la UI.
El patrón moderno (usado por empresas como Outline) es un **adaptador por plataforma**:

```typescript
// src/platform/index.ts
export interface SecureStorage {
  guardar(clave: string, valor: string): Promise<void>;
  leer(clave: string): Promise<string | null>;
  borrar(clave: string): Promise<void>;
}

export interface BiometricAuth {
  disponible(): Promise<boolean>;
  autenticar(razon: string): Promise<boolean>;
}

// Seleccionar implementación según plataforma
import { Capacitor } from '@capacitor/core';

let secureStorage: SecureStorage;
let biometric: BiometricAuth;

const plataforma = Capacitor.getPlatform(); // 'android' | 'ios' | 'electron' | 'web'

if (plataforma === 'android') {
  const { AndroidKeystoreStorage } = await import('./android-keystore');
  const { AndroidBiometric } = await import('./android-biometric');
  secureStorage = new AndroidKeystoreStorage();
  biometric = new AndroidBiometric();
} else if (plataforma === 'electron') {
  const { DesktopSafeStorage } = await import('./desktop-safestorage');
  const { DesktopBiometric } = await import('./desktop-biometric');
  secureStorage = new DesktopSafeStorage();
  biometric = new DesktopBiometric();
} else {
  const { WebCryptoStorage } = await import('./web-crypto');
  const { WebBiometric } = await import('./web-biometric');
  secureStorage = new WebCryptoStorage();
  biometric = new WebBiometric();
}

export { secureStorage, biometric };
```

**Regla**: La UI y la lógica de negocio **nunca** importan directamente un adaptador de plataforma.
Siempre usan `secureStorage` y `biometric` del módulo `src/platform/index.ts`.

---

## 3. Almacenamiento seguro por plataforma

### 3.1 Android: Keystore (AES-256-GCM)

Ya tienes un plugin de atestación Java que usa Keystore. Se reutiliza el mismo patrón:

```typescript
// src/platform/android-keystore.ts
import { Capacitor } from '@capacitor/core';

export class AndroidKeystoreStorage implements SecureStorage {
  async guardar(clave: string, valor: string): Promise<void> {
    // Llamar al plugin Java existente (o a @capacitor-community/secure-storage)
    // que cifra con AES-256-GCM usando una clave en Android Keystore
    await SecureStoragePlugin.set({ key: clave, value: valor });
  }

  async leer(clave: string): Promise<string | null> {
    try {
      const { value } = await SecureStoragePlugin.get({ key: clave });
      return value;
    } catch {
      return null;
    }
  }

  async borrar(clave: string): Promise<void> {
    await SecureStoragePlugin.remove({ key: clave });
  }
}
```

**Notas Android:**
- La clave de cifrado vive en Android Keystore (TEE o StrongBox).
- AES-256-GCM con IV aleatorio de 12 bytes.
- Si el dispositivo tiene StrongBox, se usa (más seguro).
- Si no tiene TEE, fallback a software (menos seguro pero funcional).

### 3.2 Electron: safeStorage async (DPAPI/Keychain/libsecret)

En 2026, la API síncrona de `safeStorage` está **deprecada** y será eliminada en Electron 46.
Se usa la API **asíncrona**:

```typescript
// src/platform/desktop-safestorage.ts
// Este código corre en el main process de Electron (electron/main.ts)
// y se expone al renderer via contextBridge (electron/preload.ts)

import { safeStorage } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app } from 'electron';

const STORAGE_DIR = join(app.getPath('userData'), 'secure');

export class DesktopSafeStorage implements SecureStorage {
  private async getFilePath(clave: string): Promise<string> {
    return join(STORAGE_DIR, `${clave}.enc`);
  }

  async guardar(clave: string, valor: string): Promise<void> {
    if (!safeStorage.isAsyncEncryptionAvailable()) {
      throw new Error(
        'Cifrado del OS no disponible. ' +
        'En Linux, instala gnome-keyring o kwallet. ' +
        'No se guardará en texto plano.'
      );
    }
    const cifrado = await safeStorage.encryptStringAsync(valor);
    const filePath = await this.getFilePath(clave);
    await writeFile(filePath, cifrado);
  }

  async leer(clave: string): Promise<string | null> {
    try {
      const filePath = await this.getFilePath(clave);
      const cifrado = await readFile(filePath);
      return await safeStorage.decryptStringAsync(cifrado);
    } catch {
      return null;
    }
  }

  async borrar(clave: string): Promise<void> {
    const filePath = await this.getFilePath(clave);
    try {
      await unlink(filePath);
    } catch {
      // Archivo no existe, ignorar
    }
  }
}
```

**Preload (electron/preload.ts):**

```typescript
import { contextBridge, ipcRenderer } from 'electron';

// Exponer solo métodos específicos, nunca ipcRenderer completo
contextBridge.exposeInMainWorld('desktopSecure', {
  guardar: (clave: string, valor: string) =>
    ipcRenderer.invoke('secure:guardar', clave, valor),
  leer: (clave: string) =>
    ipcRenderer.invoke('secure:leer', clave),
  borrar: (clave: string) =>
    ipcRenderer.invoke('secure:borrar', clave),
  disponible: () =>
    ipcRenderer.invoke('secure:disponible'),
});
```

**Main process (electron/main.ts):**

```typescript
import { app, BrowserWindow, ipcMain } from 'electron';
import { safeStorage } from 'electron';
import { readFile, writeFile, unlink, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const STORAGE_DIR = join(app.getPath('userData'), 'secure');

app.whenReady().then(async () => {
  await mkdir(STORAGE_DIR, { recursive: true });

  ipcMain.handle('secure:guardar', async (_event, clave: string, valor: string) => {
    if (!safeStorage.isAsyncEncryptionAvailable()) {
      throw new Error('Cifrado no disponible');
    }
    const cifrado = await safeStorage.encryptStringAsync(valor);
    await writeFile(join(STORAGE_DIR, `${clave}.enc`), cifrado);
  });

  ipcMain.handle('secure:leer', async (_event, clave: string) => {
    try {
      const cifrado = await readFile(join(STORAGE_DIR, `${clave}.enc`));
      return await safeStorage.decryptStringAsync(cifrado);
    } catch {
      return null;
    }
  });

  ipcMain.handle('secure:borrar', async (_event, clave: string) => {
    try {
      await unlink(join(STORAGE_DIR, `${clave}.enc`));
    } catch {
      // Ignorar si no existe
    }
  });

  ipcMain.handle('secure:disponible', async () => {
    return safeStorage.isAsyncEncryptionAvailable();
  });

  // ... crear BrowserWindow
});
```

**Notas Electron:**
- `safeStorage` usa DPAPI en Windows, Keychain en macOS, libsecret en Linux.
- En Linux sin keyring, `isAsyncEncryptionAvailable()` devuelve `false` → se lanza error.
- **No hay fallback a texto plano.** Si no hay keyring, la app no guarda secretos.
- Los datos cifrados se guardan en archivos `.enc` en `userData/secure/`.
- `contextIsolation: true` y `sandbox: true` son obligatorios (Capawesome los activa por defecto).

### 3.3 Web (desarrollo): Web Crypto API

```typescript
// src/platform/web-crypto.ts
// Solo para desarrollo en navegador (npm run dev sin Electron)

export class WebCryptoStorage implements SecureStorage {
  async guardar(clave: string, valor: string): Promise<void> {
    // Cifrar con Web Crypto API y guardar en IndexedDB
    const iv = crypto.getRandomValues(new Uint8Array(12));
    // ... cifrar con AES-256-GCM usando una clave derivada del dispositivo
    // Guardar en IndexedDB cifrado
  }

  async leer(clave: string): Promise<string | null> {
    // Leer de IndexedDB y descifrar
  }

  async borrar(clave: string): Promise<void> {
    // Borrar de IndexedDB
  }
}
```

**Nota**: Este adaptador es solo para desarrollo. En producción (Android/Electron), se usan los adaptadores nativos.

---

## 4. Autenticación offline: Argon2id

### 4.1 Parámetros (OWASP 2026)

| Parámetro | Valor | Razón |
|---|---|---|
| Algoritmo | Argon2id | Recomendado por OWASP y RFC 9106 |
| Memoria | 19 MiB (19456 KiB) | Mínimo OWASP |
| Iteraciones | 2 | Mínimo OWASP |
| Paralelismo | 1 | Mínimo OWASP |
| Longitud del hash | 32 bytes (256 bits) | Para AES-256-GCM |
| Salt | 16 bytes aleatorios | Por usuario, único |

### 4.2 Tiempos estimados

| Plataforma | Tiempo de derivación | Notas |
|---|---|---|
| Android (mid-range) | ~220-480 ms | WASM en WebView |
| PC (Electron) | ~90-200 ms | WASM en Chromium |
| PC (nativo, si se usa) | ~50-100 ms | No necesario, WASM es suficiente |

### 4.3 Implementación

```typescript
// src/auth/argon2.ts
import { argon2id } from 'hash-wasm';

export interface ParametrosArgon2 {
  password: string;
  salt: Uint8Array;
}

export async function derivarClave(params: ParametrosArgon2): Promise<Uint8Array> {
  return await argon2id({
    password: params.password,
    salt: params.salt,
    parallelism: 1,
    iterations: 2,
    memorySize: 19456, // 19 MiB en KiB
    hashLength: 32,    // 256 bits
    outputType: 'binary',
  });
}

export function generarSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

export function generarTokenVerificacion(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}
```

### 4.4 Flujo de registro

```typescript
// src/auth/registro.ts
import { derivarClave, generarSalt, generarTokenVerificacion } from './argon2';
import { secureStorage } from '../platform';
import { generarFraseRecuperacion } from './recuperacion';

export async function registrarUsuario(contraseña: string): Promise<{
  exito: boolean;
  fraseRecuperacion: string;
}> {
  // 1. Validar contraseña (mínimo 12 caracteres)
  if (contraseña.length < 12) {
    throw new Error('La contraseña debe tener al menos 12 caracteres');
  }

  // 2. Generar salt y token de verificación
  const salt = generarSalt();
  const tokenVerificacion = generarTokenVerificacion();

  // 3. Derivar clave con Argon2id
  const claveDerivada = await derivarClave({ password: contraseña, salt });

  // 4. Cifrar token de verificación con AES-256-GCM
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const claveCrypto = await crypto.subtle.importKey(
    'raw', claveDerivada, 'AES-GCM', false, ['encrypt']
  );
  const tokenCifrado = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, claveCrypto, tokenVerificacion
  );

  // 5. Guardar en almacenamiento seguro
  await secureStorage.guardar('auth:salt', bytesToBase64(salt));
  await secureStorage.guardar('auth:token', bytesToBase64(new Uint8Array(tokenCifrado)));
  await secureStorage.guardar('auth:iv', bytesToBase64(iv));

  // 6. Generar frase de recuperación (BIP39)
  const fraseRecuperacion = generarFraseRecuperacion();

  // 7. Guardar frase cifrada (con la clave derivada)
  const ivFrase = crypto.getRandomValues(new Uint8Array(12));
  const fraseCifrada = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivFrase },
    claveCrypto,
    new TextEncoder().encode(fraseRecuperacion)
  );
  await secureStorage.guardar('auth:frase', bytesToBase64(new Uint8Array(fraseCifrada)));
  await secureStorage.guardar('auth:frase-iv', bytesToBase64(ivFrase));

  // 8. Generar ID de usuario
  const userId = crypto.randomUUID();
  await secureStorage.guardar('auth:userId', userId);

  return { exito: true, fraseRecuperacion };
}
```

### 4.5 Flujo de login

```typescript
// src/auth/login.ts
import { derivarClave } from './argon2';
import { secureStorage } from '../platform';
import { crearSesion } from './sesion';

export async function login(contraseña: string): Promise<boolean> {
  // 1. Cargar datos almacenados
  const saltB64 = await secureStorage.leer('auth:salt');
  const tokenB64 = await secureStorage.leer('auth:token');
  const ivB64 = await secureStorage.leer('auth:iv');

  if (!saltB64 || !tokenB64 || !ivB64) {
    return false; // No hay cuenta registrada
  }

  // 2. Derivar clave con Argon2id (mismo tiempo que en registro)
  const claveDerivada = await derivarClave({
    password: contraseña,
    salt: base64ToBytes(saltB64),
  });

  // 3. Intentar descifrar el token de verificación
  try {
    const claveCrypto = await crypto.subtle.importKey(
      'raw', claveDerivada, 'AES-GCM', false, ['decrypt']
    );
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
      claveCrypto,
      base64ToBytes(tokenB64)
    );
    // Si no lanza error, la contraseña es correcta
    await crearSesion(claveDerivada);
    return true;
  } catch {
    return false; // Contraseña incorrecta
  }
}
```

### 4.6 Sesión JWT local

```typescript
// src/auth/sesion.ts
import { SignJWT, jwtVerify } from 'jose';
import { secureStorage } from '../platform';

const ALG = 'HS256';
const EXPIRACION = '30d';

export async function crearSesion(claveDerivada: Uint8Array): Promise<string> {
  // Derivar clave de firma de la clave derivada del usuario
  const claveFirma = await crypto.subtle.digest('SHA-256', claveDerivada);

  const jwt = await new SignJWT({
    sub: await obtenerUserId(),
    iat: Math.floor(Date.now() / 1000),
  })
    .setProtectedHeader({ alg: ALG })
    .setExpirationTime(EXPIRACION)
    .sign(new Uint8Array(claveFirma));

  await secureStorage.guardar('auth:sesion', jwt);
  return jwt;
}

export async function verificarSesion(): Promise<boolean> {
  const jwt = await secureStorage.leer('auth:sesion');
  if (!jwt) return false;

  try {
    const claveDerivada = await obtenerClaveDerivada(); // De secureStorage o biometría
    const claveFirma = await crypto.subtle.digest('SHA-256', claveDerivada);
    await jwtVerify(jwt, new Uint8Array(claveFirma));
    return true;
  } catch {
    return false; // Sesión expirada o inválida
  }
}

export async function cerrarSesion(): Promise<void> {
  await secureStorage.borrar('auth:sesion');
}
```

### 4.7 Biometría

```typescript
// src/auth/biometric.ts
import { biometric } from '../platform';
import { secureStorage } from '../platform';

export async function loginConBiometria(): Promise<boolean> {
  // 1. Verificar disponibilidad
  if (!await biometric.disponible()) return false;

  // 2. Autenticar con biometría
  const autenticado = await biometric.autenticar('Desbloquear klinario-replay');
  if (!autenticado) return false;

  // 3. Leer la clave derivada cifrada (cifrada con la clave biométrica del OS)
  const claveCifrada = await secureStorage.leer('auth:clave-biometrica');
  if (!claveCifrada) return false;

  // 4. Descifrar con la clave biométrica del OS
  // (En Android: Keystore con setUserAuthenticationRequired)
  // (En Electron: safeStorage + Windows Hello/Touch ID)
  const claveDerivada = await descifrarConBiometria(claveCifrada);
  if (!claveDerivada) return false;

  // 5. Crear sesión
  await crearSesion(claveDerivada);
  return true;
}

export async function habilitarBiometria(contraseña: string): Promise<boolean> {
  // 1. Verificar que la biometría está disponible
  if (!await biometric.disponible()) return false;

  // 2. Autenticar con biometría (para verificar que funciona)
  const autenticado = await biometric.autenticar('Habilitar biometría para klinario-replay');
  if (!autenticado) return false;

  // 3. Derivar clave con la contraseña
  const saltB64 = await secureStorage.leer('auth:salt');
  const claveDerivada = await derivarClave({
    password: contraseña,
    salt: base64ToBytes(saltB64!),
  });

  // 4. Cifrar la clave derivada con la clave biométrica del OS
  const claveCifrada = await cifrarConBiometria(claveDerivada);

  // 5. Guardar
  await secureStorage.guardar('auth:clave-biometrica', bytesToBase64(claveCifrada));
  await secureStorage.guardar('auth:biometria-habilitada', 'true');

  return true;
}
```

**Patrón clave**: La biometría **no reemplaza** la contraseña. **Cifra la clave derivada** con la clave
biométrica del OS. Así:
- Si la biometría falla → el usuario puede usar la contraseña.
- Si la contraseña se olvida → la biometría puede desbloquear (si está configurada).
- Si ambos fallan → frase de recuperación (BIP39).

### 4.8 Recuperación de contraseña (sin servidor)

```typescript
// src/auth/recuperacion.ts
import { generateMnemonic, validateMnemonic, mnemonicToSeedSync } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';
import { derivarClave } from './argon2';
import { secureStorage } from '../platform';

export function generarFraseRecuperacion(): string {
  // 128 bits de entropía → 12 palabras
  return generateMnemonic(wordlist, 128);
}

export function validarFrase(frase: string): boolean {
  return validateMnemonic(frase, wordlist);
}

export async function recuperarConFrase(
  frase: string,
  nuevaContraseña: string
): Promise<boolean> {
  // 1. Validar frase
  if (!validarFrase(frase)) return false;

  // 2. Derivar semilla de la frase
  const semilla = mnemonicToSeedSync(frase);

  // 3. Verificar que la semilla descifra el token de verificación
  const tokenB64 = await secureStorage.leer('auth:token');
  const ivB64 = await secureStorage.leer('auth:iv');
  if (!tokenB64 || !ivB64) return false;

  // 4. Derivar clave con Argon2id usando la semilla como salt
  const claveDerivada = await derivarClave({
    password: nuevaContraseña,
    salt: semilla.slice(0, 16),
  });

  // 5. Intentar descifrar el token
  try {
    const claveCrypto = await crypto.subtle.importKey(
      'raw', claveDerivada, 'AES-GCM', false, ['decrypt']
    );
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
      claveCrypto,
      base64ToBytes(tokenB64)
    );
    // Contraseña nueva verificada, actualizar
    await actualizarContraseña(nuevaContraseña, semilla.slice(0, 16));
    return true;
  } catch {
    return false;
  }
}

async function actualizarContraseña(
  nuevaContraseña: string,
  nuevoSalt: Uint8Array
): Promise<void> {
  // Re-registrar con nueva contraseña pero manteniendo el mismo token de verificación
  // (el token de verificación no cambia, solo la clave que lo cifra)
  const tokenVerificacion = crypto.getRandomValues(new Uint8Array(32));
  const claveDerivada = await derivarClave({
    password: nuevaContraseña,
    salt: nuevoSalt,
  });

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const claveCrypto = await crypto.subtle.importKey(
    'raw', claveDerivada, 'AES-GCM', false, ['encrypt']
  );
  const tokenCifrado = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, claveCrypto, tokenVerificacion
  );

  await secureStorage.guardar('auth:salt', bytesToBase64(nuevoSalt));
  await secureStorage.guardar('auth:token', bytesToBase64(new Uint8Array(tokenCifrado)));
  await secureStorage.guardar('auth:iv', bytesToBase64(iv));
}
```

### 4.9 Métodos de recuperación (resumen)

| Método | Cómo funciona | Cuándo usar | Complejidad |
|---|---|---|---|
| **Frase BIP39** (12 palabras) | Generada al registrarse, guardada por el usuario | Siempre disponible | Baja (guardar papel) |
| **Firma de wallet cripto** | El usuario firma un mensaje con su wallet TRC20/BEP20 | Solo si pagó (tiene wallet) | Media (requiere wallet) |
| **Backup cifrado** (archivo `.klinario`) | Archivo cifrado con contraseña separada | Para backup completo | Baja |

**Recomendación para tu app**: Combinar BIP39 + firma de wallet. El usuario que pagó con crypto
ya tiene una wallet; puede usarla como método de recuperación adicional.

---

## 5. Plataforma Electron: Capawesome

### 5.1 Instalación

```bash
# 1. Instalar el paquete (devDependency)
npm install --save-dev @capawesome/capacitor-electron

# 2. Añadir plataforma Electron
npx cap add electron

# 3. Sincronizar
npx cap sync electron
```

### 5.2 Estructura generada

```
klinario-replay/
├── electron/                      ← Generado por Capawesome
│   ├── main.ts                    ← Main process (Electron)
│   ├── preload.ts                 ← Preload (contextBridge)
│   ├── tsconfig.json
│   └── builder.yml                ← Config de electron-builder
├── src/                           ← Web (sin cambios)
├── android/                       ← Android (sin cambios)
└── ...
```

### 5.3 Configuración de seguridad (Capawesome por defecto)

Capawesome activa por defecto:
- `contextIsolation: true` — El renderer no tiene acceso directo a Node.js.
- `sandbox: true` — El renderer corre en un sandbox.
- `webSecurity: true` — CSP estricto.
- IPC validado — Solo los canales declarados en preload funcionan.

**No se puede debilitar.** Si intentas desactivar estas opciones, Capawesome las reactiva.

### 5.4 Desarrollo diario

```bash
# Desarrollo web (como ahora, con hot reload)
npm run dev

# Desarrollo Android
npx cap run android

# Desarrollo Electron (PC)
npx cap run electron

# Build Android
npx cap build android

# Build Electron (Windows)
npx cap build electron -- --win

# Build Electron (macOS)
npx cap build electron -- --mac

# Build Electron (Linux)
npx cap build electron -- --linux
```

### 5.5 Live Updates (OTA)

Capawesome Electron Platform es la **primera plataforma desktop de Capacitor con Live Updates**:
- Actualizaciones del bundle web sin recompilar el binario.
- Rollback automático si el boot falla.
- Compatible con Capawesome Cloud o cualquier proveedor de Live Update.

```bash
# Publicar actualización OTA
npx cap live-update upload --platform electron
```

---

## 6. Biometría por plataforma

### 6.1 Android

```typescript
// src/platform/android-biometric.ts
import { BiometricAuth } from '@capacitor-community/biometric-auth';

export class AndroidBiometric implements BiometricAuth {
  async disponible(): Promise<boolean> {
    const result = await BiometricAuth.checkBiometry();
    return result.isAvailable;
  }

  async autenticar(razon: string): Promise<boolean> {
    try {
      await BiometricAuth.authenticate({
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
```

**Notas Android:**
- Usa Android BiometricPrompt (API 23+).
- Soporta huella, face, iris (según dispositivo).
- La clave de cifrado en Keystore puede requerir autenticación biométrica (`setUserAuthenticationRequired`).
- Si el dispositivo no tiene biometría, `disponible()` devuelve `false` y se usa solo contraseña.

### 6.2 Electron (PC)

```typescript
// src/platform/desktop-biometric.ts
// En Electron, la biometría se implementa via IPC al main process
// que usa APIs nativas del OS

export class DesktopBiometric implements BiometricAuth {
  async disponible(): Promise<boolean> {
    return await window.desktopBiometric?.disponible() ?? false;
  }

  async autenticar(razon: string): Promise<boolean> {
    return await window.desktopBiometric?.autenticar(razon) ?? false;
  }
}
```

**Main process (electron/main.ts):**

```typescript
import { systemPreferences } from 'electron';

ipcMain.handle('biometric:disponible', async () => {
  if (process.platform === 'darwin') {
    return systemPreferences.canPromptTouchID();
  }
  if (process.platform === 'win32') {
    // Windows Hello via node-addon o child process
    // Usar @nodert-win10-rs/windows.security.credentials.ui o similar
    return true; // Placeholder
  }
  return false; // Linux: no hay API estándar de biometría
});

ipcMain.handle('biometric:autenticar', async (_event, razon: string) => {
  if (process.platform === 'darwin') {
    try {
      await systemPreferences.promptTouchID(razon);
      return true;
    } catch {
      return false;
    }
  }
  // Windows: usar Windows Hello API
  // Linux: no soportado (fallback a contraseña)
  return false;
});
```

**Notas Electron:**
- macOS: Touch ID via `systemPreferences.promptTouchID()`.
- Windows: Windows Hello via API nativa (requiere módulo adicional).
- Linux: No hay API estándar de biometría. Fallback a contraseña.
- La biometría en Electron es **menos madura** que en Android. Considerarla opcional.

---

## 7. Lo que NO cambia (intacto)

### 7.1 Sistema de pago cripto

- `src/pago/gates.ts` — Gate de pago (sin cambios).
- `src/pago/entitlement.ts` — Cálculo de entitlement (sin cambios).
- `src/pago/plans.ts` — Planes y precios (sin cambios).
- `src/pago/config.ts` — Direcciones de cobro TRC20/BEP20 (sin cambios).
- `src/pago/store.ts` — Almacenamiento de wallets (sin cambios).
- `src/features/pago/view.ts` — UI de pago (sin cambios).
- `src/features/pago/model.ts` — Modelo de pago (sin cambios).
- `src/features/pago/orchestrator.ts` — Orquestador de pago (sin cambios).

**La identidad del usuario (cuenta local) se vincula con la wallet cripto que pagó.**
Cuando el usuario paga, la wallet se registra en `src/pago/store.ts`. La cuenta local
(Argon2id) se vincula a esa wallet. Si el usuario reinstala, puede recuperar su cuenta
usando la firma de la wallet (método de recuperación).

### 7.2 Atestación de hardware (Android)

- `src/identidad/` — Cliente del panel (sin cambios).
- `plugins/atestacion/java/` — Plugin Java de atestación (sin cambios).
- `tools/verificador/` — Verificador Node.js (sin cambios).
- `tools/panel/` — Panel de administración (sin cambios).

**La atestación de hardware solo funciona en Android.** En PC, la identidad se basa
únicamente en la wallet cripto que pagó + la contraseña local.

### 7.3 Verificador y panel

- `tools/verificador/` — Verificador de atestación (sin cambios).
- `tools/panel/` — Panel de administración (sin cambios).
- `tools/generar-licencia.mjs` — Generador de licencias (sin cambios).

---

## 8. Plan de implementación (por fases)

### Fase 1: Plataforma Electron (Semana 1)

**Objetivo**: Que la app cargue en Electron con la UI existente.

| Tarea | Archivo(s) | Estimación |
|---|---|---|
| Instalar `@capawesome/capacitor-electron` | `package.json` | 10 min |
| `npx cap add electron` | `electron/` (generado) | 5 min |
| Configurar `electron/main.ts` con safeStorage async | `electron/main.ts` | 2 h |
| Configurar `electron/preload.ts` con contextBridge | `electron/preload.ts` | 1 h |
| Verificar que la app carga en Electron | — | 1 h |
| Configurar `src/platform/desktop-safestorage.ts` | `src/platform/` | 2 h |
| Tests de integración básicos | `tests/platform-desktop.test.ts` | 2 h |

**Criterio de aceptación**: `npx cap run electron` abre la app con la UI existente y
`safeStorage.isAsyncEncryptionAvailable()` devuelve `true`.

### Fase 2: Capa de plataforma (Semana 2)

**Objetivo**: Abstracción de almacenamiento seguro y biometría por plataforma.

| Tarea | Archivo(s) | Estimación |
|---|---|---|
| Crear `src/platform/index.ts` (interfaces + selector) | `src/platform/index.ts` | 2 h |
| Crear `src/platform/android-keystore.ts` | `src/platform/` | 2 h |
| Crear `src/platform/desktop-safestorage.ts` | `src/platform/` | 2 h |
| Crear `src/platform/web-crypto.ts` (dev fallback) | `src/platform/` | 2 h |
| Crear `src/platform/android-biometric.ts` | `src/platform/` | 1 h |
| Crear `src/platform/desktop-biometric.ts` | `src/platform/` | 2 h |
| Crear `src/platform/web-biometric.ts` (dev fallback) | `src/platform/` | 1 h |
| Tests unitarios para cada adaptador | `tests/platform-*.test.ts` | 4 h |

**Criterio de aceptación**: `secureStorage.guardar('test', 'valor')` y `secureStorage.leer('test')`
funcionan en Android, Electron y Web (dev). Tests verdes.

### Fase 3: Autenticación offline (Semanas 3-4)

**Objetivo**: Login/registro offline con Argon2id, sesión JWT, biometría y recuperación.

| Tarea | Archivo(s) | Estimación |
|---|---|---|
| Instalar dependencias (`hash-wasm`, `@scure/bip39`, `jose`) | `package.json` | 5 min |
| Implementar `src/auth/argon2.ts` | `src/auth/` | 1 h |
| Implementar `src/auth/registro.ts` | `src/auth/` | 3 h |
| Implementar `src/auth/login.ts` | `src/auth/` | 2 h |
| Implementar `src/auth/sesion.ts` | `src/auth/` | 2 h |
| Implementar `src/auth/biometric.ts` | `src/auth/` | 2 h |
| Implementar `src/auth/recuperacion.ts` | `src/auth/` | 3 h |
| Tests unitarios (mínimo 25 tests) | `tests/auth-*.test.ts` | 6 h |
| Vincular cuenta con wallet cripto (pago) | `src/auth/` + `src/pago/` | 2 h |

**Criterio de aceptación**: Un usuario puede registrarse, cerrar la app, abrirla de nuevo,
hacer login con contraseña, y la sesión persiste. Biometría funciona si está disponible.
Frase BIP39 recupera la cuenta. Tests verdes.

### Fase 4: UI de login/registro (Semana 5)

**Objetivo**: Interfaz de usuario para login, registro y recuperación.

| Tarea | Archivo(s) | Estimación |
|---|---|---|
| Crear vista de login | `src/features/auth/view-login.ts` | 3 h |
| Crear vista de registro | `src/features/auth/view-registro.ts` | 3 h |
| Crear vista de recuperación | `src/features/auth/view-recuperacion.ts` | 2 h |
| Integrar con shell (orquestador) | `src/features/shell/` | 2 h |
| Añadir opción de biometría en settings | `src/features/settings/` | 1 h |
| Tests de integración | `tests/auth-ui.test.ts` | 3 h |

**Criterio de aceptación**: El usuario puede navegar entre login, registro y recuperación.
La UI es responsive (funciona en Android y PC). Tests verdes.

### Fase 5: Build y distribución (Semana 6)

**Objetivo**: Builds para Android + PC (Windows/macOS/Linux) con firma y updater.

| Tarea | Archivo(s) | Estimación |
|---|---|---|
| Configurar GitHub Actions para Electron | `.github/workflows/` | 3 h |
| Configurar firma Windows (certificado) | `electron/builder.yml` | 2 h |
| Configurar firma macOS (Apple Developer) | `electron/builder.yml` | 2 h |
| Configurar updater (Live Updates) | `electron/` + Capawesome Cloud | 2 h |
| Probar instalación en dispositivos limpios | — | 4 h |
| Documentar proceso de release | `docs/` | 1 h |

**Criterio de aceptación**: Se puede instalar la app en Android (APK) y PC (installer)
desde cero. El updater funciona (actualización OTA). Firma válida en ambos.

---

## 9. Criterios de aceptación globales

1. **`npx cap run android`** abre la app con login/registro funcional.
2. **`npx cap run electron`** abre la app con login/registro funcional.
3. Un usuario puede **registrarse** con contraseña (mín. 12 chars).
4. Un usuario puede **hacer login** con su contraseña.
5. La **sesión persiste** al cerrar y abrir la app (JWT, 30 días).
6. **Biometría** funciona si está disponible (Android: huella/face, PC: Touch ID/Windows Hello).
7. **Frase BIP39** (12 palabras) recupera la cuenta si se olvida la contraseña.
8. El **sistema de pago cripto** sigue funcionando sin cambios.
9. La **atestación de hardware** sigue funcionando en Android sin cambios.
10. **`npx tsc --noEmit`** limpio (sin errores de tipos).
11. **`npx vitest run`** verde (tests existentes + nuevos).
12. El **bundle web** no incluye código de Electron (main process ni preload).
13. El **tamaño del binario PC** es < 150 MB (vs ~100 MB de Electron puro, pero con Live Updates).
14. **No se compila ninguna app** durante el desarrollo (solo tests y typecheck).

---

## 10. Riesgos y mitigaciones

| Riesgo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|
| `safeStorage` no disponible en Linux sin keyring | Media | Alto | Lanzar error claro, no guardar en texto plano. Documentar instalación de keyring. |
| Biometría en Electron menos madura que en Android | Alta | Medio | Hacer biometría opcional. Fallback a contraseña siempre disponible. |
| WebKitGTK en Linux renderiza diferente | Media | Bajo | Probar en Linux antes de release. Usar AppImage/Flatpak. |
| Capawesome Electron Platform es nuevo (Jul 2026) | Media | Medio | Tiene buena documentación y es MIT. Fallback: plataforma community (deprecated pero funcional). |
| Argon2id lento en dispositivos low-end | Baja | Bajo | Parámetros OWASP mínimos (19 MiB, 2 iter). Mostrar spinner durante derivación. |
| Usuario pierde frase BIP39 | Media | Alto | Ofrecer backup cifrado adicional. Advertir claramente al registrar. |
| Firma de código en macOS requiere Apple Developer | Certeza | Medio | $99/año. Alternativa: distribuir sin firma (con advertencia de Gatekeeper). |

---

## 11. Anti-patrones (NO hacer)

| Anti-patrón | Por qué es malo | Alternativa |
|---|---|---|
| Usar `keytar` (npm) | Archivado, sin mantenimiento | `safeStorage` nativo de Electron |
| Usar API síncrona de safeStorage | Deprecada, bloquea main process | API async (`encryptStringAsync`) |
| Guardar JWT en `localStorage` | Accesible por cualquier JS | safeStorage / Keystore |
| Usar PBKDF2 en lugar de Argon2id | 4x menos resistente a GPU | Argon2id (OWASP) |
| Esparcir `if (isElectron)` por la UI | Inmantenible | Patrón de adaptador de plataforma |
| Usar plataforma Electron vieja (community) | Abandonada | `@capawesome/capacitor-electron` |
| Compilar módulos nativos (node-gyp) | Frágil | WASM (hash-wasm) o APIs nativas del OS |
| Guardar contraseña en texto plano | Obvio | Nunca. Solo derivar clave. |
| Debilitar seguridad de Electron | Capawesome no lo permite | No intentar |

---

## 12. Dependencias nuevas

```json
{
  "dependencies": {
    "hash-wasm": "^4.12.0",
    "@scure/bip39": "^1.4.0",
    "jose": "^5.9.0"
  },
  "devDependencies": {
    "@capawesome/capacitor-electron": "^6.0.0"
  }
}
```

**Verificación de compatibilidad:**
- `hash-wasm` soporta Argon2id en WASM. Funciona en cualquier WebView (Android, Electron, Safari).
- `@scure/bip39` es una implementación pura de BIP39 en TypeScript. Sin dependencias nativas.
- `jose` es una implementación pura de JWT en TypeScript. Sin dependencias nativas.
- `@capawesome/capacitor-electron` requiere Capacitor 6+. Tu app usa Capacitor 6+.

---

## 13. Decisiones pendientes

1. **¿La cuenta es requisito para usar la app o solo para premium?**
   - Si es requisito: el usuario debe registrarse antes de usar la app.
   - Si es solo para premium: el usuario puede usar la app sin cuenta, pero necesita cuenta para pagar/suscribirse.

2. **¿Se implementa la opción de firma de wallet como método de recuperación?**
   - Requiere integración con wallet TRC20/BEP20 (firma de mensaje).
   - Más complejo pero más robusto para usuarios que pagaron.

3. **¿Se ofrece backup cifrado adicional?**
   - Archivo `.klinario` cifrado con contraseña separada.
   - Permite restaurar todo (cuenta + datos) en otro dispositivo.

4. **¿Se implementa sync opcional a nube?**
   - Si el usuario quiere, puede sincronizar sus datos cifrados a una nube (Google Drive, Dropbox, etc.).
   - Requiere implementación de sync engine.

---

## 14. Referencias

- Capawesome Capacitor Electron Platform: https://capawesome.io/docs/sdks/capacitor/electron/
- Electron safeStorage API: https://www.electronjs.org/docs/latest/api/safe-storage
- OWASP Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- hash-wasm (Argon2id): https://github.com/Daninet/hash-wasm
- @scure/bip39: https://github.com/paulmillr/scure-bip39
- jose (JWT): https://github.com/panva/jose
- Capacitor Biometric Auth: https://github.com/capacitor-community/biometric-auth
- Capawesome Secure Preferences: https://capawesome.io/plugins/secure-preferences/
- Capawesome Biometrics: https://capawesome.io/plugins/biometrics/
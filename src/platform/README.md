# Módulo Platform (Infraestructura y Almacenamiento)

## Descripción General

El **módulo platform** provee la capa de infraestructura para almacenamiento cripto, biometría, almacenamiento resiliente y operaciones de retry. Es el layer que abstrae las diferencias entre navegador, desktop y dispositivos móviles, asegurando que los datos sensibles se manejen de manera segura y persistente.

## Sub-módulos

### `index.ts` - Superficie Pública

Exporta `secureStorage` y `biometric` según la plataforma detectada (Android, Electron o Web):

```typescript
export interface SecureStorage {
  guardar(clave: string, valor: string): Promise<void>;
  leer(clave: string): Promise<string | null>;
  borrar(clave: string): Promise<void>;
}

export interface BiometricAuth {
  disponible(): Promise<boolean>;
  autenticar(razon: string): Promise<boolean>;
}

export { secureStorage, biometric };
```

La UI y la lógica de negocio **nunca** importan un adaptador directamente: siempre usan `secureStorage` y `biometric` de este módulo.

El `secureStorage` está envuelto en `SecureStorageResiliente` (reintentos + verificación post-escritura).

Punto de entrada del módulo que exporta las funcionalidades principales:

- **`storageResiliente`**: Almacenamiento que sobrevive a recargas y limpiezas parciales
- **`retry`**: Gestión de reintentos con backoff exponencial
- **APIs cripto y biométricas**: interfaces para diferentes plataformas

### `android-keystore.ts`

**Propósito:** Gestión de claves criptográficas en el almacén keystore de Android.

- Generación de claves RSA/ECDSA en el keystore del sistema
- Extracción segura de claves para operaciones criptográficas
- Binding al sistema Android Keystore API

**Notas:** Este módulo solo está activo en ejecuciones nativas de Android. En entornos de navegador, las operaciones criptográficas se realizan vía Web Crypto API.

### `android-biometric.ts`

**Propósito:** Autenticación biométrica en Android.

- Huella dactilar (fingerprint) authentication
- Autenticación facial face authentication
- Fallback a PIN/pattern cuando falla la biometría
- Integración con CryptoObject para operaciones seguras

**Flujo típico:**
1. Solicitar al usuario autenticación biométrica
2. Si se concede, crear CryptoObject con la operación deseada
3. Ejecutar operación criptográfica dentro del Secure Enclave / Trusted Execution Environment

### `web-crypto.ts`

**Propósito:** Operaciones criptográficas en entornos de navegador web.

- `subtle` crypto operations (AES, RSA, ECDSA hashing)
- Generación y gestión de claves Web Crypto API
- Signing and verification de mensajes
- Encriptado/desencriptado de datos en el navegador

**Operaciones soportadas:**
- `digest` (SHA-256, SHA-512, etc.)
- `encrypt`/`decrypt` (AES-GCM, AES-CBC)
- `sign`/`verify` (ECDSA, RSA-PSS)
- `generateKey`/`importKey`/`exportKey`

### `desktop-biometric.ts`

**Propósito:** Autenticación biométrica en entornos desktop (Electron, etc.).

- Windows Hello, macOS Touch ID, Linux biometric devices
- Integración con APIs nativas del sistema operativo
- Fallback a contraseña/local authentication

**Diferencias con web:**
- Acceso a APIs nativas del SO
- Mayores permisos requeridos
- Distinct error handling patterns

### `web-biometric.ts`

**Propósito:** Alternativa de biometría para web cuando no hay acceso nativo.

- Patrones de comportamiento para "biometría suave"
- Autenticación basada en dispositivo
- Integración con WebAuthn / FIDO2 para claves de seguridad hardware
- Patrones de comportamiento del usuario como factor de autenticación

### `desktop-safestorage.ts`

**Propósito:** Almacenamiento seguro en escritorio.

- Keyring integration (Windows Credential Manager, macOS Keychain, Linux secret service)
- Almacenamiento encriptado at rest
- Soporte para secretos de sesión y persistentes

**Características:**
- Encriptado con clave maestra derivada de credenciales del SO
- Sobrevive a cierres de aplicación pero no a desinstalación
- Acceso solo desde la misma sesión/perfil

### `retry.ts`

**Propósito:** Gestión de reintentos con backoff exponencial para operaciones que pueden fallar temporalmente.

**Exportaciones principales:**

- **`retry(fn, { maximosIntentos = 3, retardoBase = 1000, factor = 2 })`** - Ejecuta `fn` con reintentos
- **Backoff exponencial:** El retardo crece como `retardoBase * factor^n`
- **Jitter aleatorio:** Se añade aleatoriedad para evitar thundering herd
- **Útil para:** API calls, IndexedDB operations, websockets

**Ejemplo:**
```typescript
const resultado = await retry(async () => {
  return await apiCallQueuesSometimesFail();
}, { maximosIntentos: 3, retardoBase: 500 });
// Intenta 3 veces con delays: 500ms, 1000ms, 2000ms (más jitter)
```

### `storage-resiliente.ts`

**Propósito:** Almacenamiento que sobrevive a recargas de página y limpiezas parciales de localStorage/sessionStorage.

**Características:**

- **Persistencia inteligente:** Solo guarda lo realmente necesario
- **Migración automática:** Actualiza formato de datos antiguos
- **Resistencia a quota exceeded:** Maneja errores de cuota de almacenamiento
- **Encriptado opcional:** Datos sensibles se encriptan antes de guardar

**Métodos principales:**
- `getItem(key): any` - Obtener valor con manejo de errores
- `setItem(key, value): void` - Guardar valor con resiliencia
- `removeItem(key): void` - Remover clave
- `clear(): void` - Limpiar todo el almacenamiento
- `getKeys(): string[]` - Listar todas las claves

**Casos de uso típicos:**
- Token de sesión que debe sobrevivir a recargas
- Configuración de usuario que no debe perderse
- Datos de estado de la aplicación que persistan across refreshes
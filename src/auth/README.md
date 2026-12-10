# Módulo Auth (Core — Autenticación y Criptografía)

## Descripción General

El módulo **auth** (core) provee la capa de autenticación de bajo nivel: derivación de claves con Argon2, biometría, login/registro, sesiones, comunicación con el servidor de licencias, recuperación con frase mnemónica, almacenamiento seguro y vinculación de wallet. Es consumido por `src/features/auth/` que expone la UI y los gates de permisos.

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `argon2.ts` | Derivación de clave (`derivarClave`), generación de salt/token, conversión base64 |
| `biometric.ts` | Login y habilitación de biometría (`loginConBiometria`, `habilitarBiometria`, `biometriaHabilitada`) |
| `login.ts` | Login con contraseña (`login`), verificación de registro (`estaRegistrado`) |
| `registro.ts` | Registro de usuario (`registrarUsuario`, `ResultadoRegistro`) |
| `sesion.ts` | Creación, verificación y cierre de sesión (`crearSesion`, `verificarSesion`, `cerrarSesion`, `obtenerUserId`) |
| `servidor.ts` | Comunicación con servidor de licencias (`Tokens`, `cerrarSesionSuave`, `sesionCerrada`, `desbloquear`, `servidorConfigurado`) |
| `recuperacion.ts` | Frase de recuperación (`generarFraseRecuperacion`, `validarFrase`, `recuperarConFrase`) |
| `almacenamiento.ts` | Exportación/importación de datos auth (`exportarDatosAuth`, `importarDatosAuth`, `verificarIntegridadAuth`, `limpiarDatosAuth`) |
| `vincular-wallet.ts` | Vinculación de wallet (`vincularWallet`, `obtenerWalletVinculada`, `tieneWalletVinculada`) |
| `index.ts` | Re-exports de la superficie pública |

## Exports Principales (index.ts)

```typescript
export { derivarClave, generarSalt, generarTokenVerificacion, bytesToBase64, base64ToBytes } from './argon2';
export { registrarUsuario, type ResultadoRegistro } from './registro';
export { login, estaRegistrado } from './login';
export { crearSesion, verificarSesion, cerrarSesion, obtenerUserId } from './sesion';
export { loginConBiometria, habilitarBiometria, biometriaHabilitada } from './biometric';
```

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/platform/` | Storage seguro (`secureStorage`) para claves y sesiones |
| `src/shared/entitlement.ts` | Tipo `Entitlement` para derecho de uso |
| `src/i18n/t.ts` | Traducciones i18n |

## Puntos de Integración

- **Con Features/Auth**: `src/features/auth/` consume este módulo para login, registro y gates
- **Con Platform**: usa `secureStorage` para persistir claves y sesiones
- **Con Servidor**: `servidor.ts` gestiona tokens JWT y comunicación con el backend SaaS

## Límites y Conoces

- **Sin contraseñas en claro**: las claves se derivan con Argon2 antes de almacenar
- **Fail-closed**: sin servidor configurado, opera en modo local
- **La biometría es opcional**: requiere hardware compatible (Android Keystore, WebAuthn)
- **La recuperación con frase es la única forma de restaurar acceso** si se pierde la contraseña
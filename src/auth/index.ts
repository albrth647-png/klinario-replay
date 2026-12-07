// src/auth/index.ts
// Módulo de autenticación offline.

export { derivarClave, generarSalt, generarTokenVerificacion, bytesToBase64, base64ToBytes } from './argon2';
export { registrarUsuario, type ResultadoRegistro } from './registro';
export { login, estaRegistrado } from './login';
export { crearSesion, verificarSesion, cerrarSesion, obtenerUserId } from './sesion';
export { loginConBiometria, habilitarBiometria, biometriaHabilitada } from './biometric';
export { generarFraseRecuperacion, validarFrase, recuperarConFrase } from './recuperacion';
export { vincularWallet, obtenerWalletVinculada, tieneWalletVinculada, type WalletVinculada } from './vincular-wallet';
export { exportarDatosAuth, importarDatosAuth, verificarIntegridadAuth, limpiarDatosAuth, guardarVerificado, type DatosAuthBackup } from './almacenamiento';
export * from './servidor';

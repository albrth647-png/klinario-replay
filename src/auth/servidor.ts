// src/auth/servidor.ts
// Cliente de autenticación SaaS: device, OTP, passkeys, tokens.
// Usa secureStorage para tokens (no localStorage).

import { Capacitor } from '@capacitor/core';
import { secureStorage } from '../platform';

const API_CONFIGURADA = String((import.meta.env.VITE_KLINARIO_API as string | undefined) ?? '').replace(/\/+$/, '');
// En builds de producción usamos el worker desplegado; en dev se deja vacío
// para conservar el flujo local salvo que se configure VITE_KLINARIO_API.
const BASE =
  API_CONFIGURADA !== ''
    ? API_CONFIGURADA
    : import.meta.env.PROD
      ? 'https://klinario-saas.yurislay9.workers.dev'
      : '';

const LS_DEVICE = 'klinario_device_id';

// ── Tipos ────────────────────────────────────────────────────────────

export type Tokens = { access_token: string; refresh_token: string };

// ── Almacenamiento de tokens ─────────────────────────────────────────

async function guardarTokens(t: Tokens): Promise<void> {
  await secureStorage.guardar('auth:access_token', t.access_token);
  await secureStorage.guardar('auth:refresh_token', t.refresh_token);
  // Una sesión nueva (OTP, passkey, handoff, device o refresh) reabre la
  // cuenta aunque antes se hubiera cerrado sesión: la bandera de cierre
  // suave ya no aplica. Sin esto, volver a entrar con el mismo correo dejaba
  // `tieneCuenta()` en false y la app seguía pidiendo login.
  await secureStorage.borrar('auth:sesion_cerrada');
}

async function leerAccessToken(): Promise<string | null> {
  return secureStorage.leer('auth:access_token');
}

async function leerRefreshToken(): Promise<string | null> {
  return secureStorage.leer('auth:refresh_token');
}

async function borrarTokens(): Promise<void> {
  await secureStorage.borrar('auth:access_token');
  await secureStorage.borrar('auth:refresh_token');
  await secureStorage.borrar('auth:user_id');
  await secureStorage.borrar('auth:metodo');
  await secureStorage.borrar('auth:email');
  await secureStorage.borrar('auth:sesion_cerrada');
  // S5-4: al olvidar el dispositivo (o al rechazar el refresh), la cache del
  // derecho tampoco puede sobrevivir: un siguiente usuario heredaria la licencia.
  try {
    localStorage.removeItem('klinario_entitlement_cache');
  } catch {
    /* almacenamiento no disponible */
  }
}

/** Cierra la sesión localmente pero conserva las credenciales del
 * dispositivo para poder volver a entrar con el mismo correo sin código.
 * No revoca el refresh token en el servidor: si lo revocáramos, al reentrar
 * el refresh fallaría y se borrarían las credenciales, pidiendo código. */
export async function cerrarSesionSuave(): Promise<void> {
  await secureStorage.guardar('auth:sesion_cerrada', '1');
}

/** Indica si la sesión se cerró en este dispositivo (pero las credenciales se conservan). */
export async function sesionCerrada(): Promise<boolean> {
  return (await secureStorage.leer('auth:sesion_cerrada')) === '1';
}

/** Vuelve a habilitar la sesión conservada tras entrar con el correo guardado. */
export async function desbloquear(): Promise<void> {
  await secureStorage.borrar('auth:sesion_cerrada');
}

/** Indica si hay backend SaaS configurado en el build. */
export function servidorConfigurado(): boolean {
  return BASE !== '';
}

/** WebAuthn disponible en este runtime (navegador/PWA; no WebView genérico). */
export function passkeysDisponibles(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials !== 'undefined'
  );
}

/** Id de usuario guardado tras la última autenticación. */
export async function usuarioId(): Promise<string | null> {
  return secureStorage.leer('auth:user_id');
}

/** Correo con el que se inició sesión (si el método lo conoce). */
export async function emailUsuario(): Promise<string | null> {
  return secureStorage.leer('auth:email');
}

/** Método con el que se obtuvo la sesión: device | otp | passkey. */
export async function metodoAuth(): Promise<string | null> {
  return secureStorage.leer('auth:metodo');
}

/**
 * Hay cuenta real (email o passkey), no solo la identidad provisional del
 * dispositivo. El gate de la app se apoya en esto para pedir login.
 */
export async function tieneCuenta(): Promise<boolean> {
  if (await sesionCerrada()) return false;
  if (!(await estaAutenticado())) return false;
  const metodo = await metodoAuth();
  return metodo === 'otp' || metodo === 'passkey' || metodo === 'handoff';
}

function obtenerDeviceId(): string {
  let id = localStorage.getItem(LS_DEVICE);
  if (id === null || id === '') {
    id = crypto.randomUUID();
    localStorage.setItem(LS_DEVICE, id);
  }
  return id;
}

// ── Helpers HTTP ─────────────────────────────────────────────────────

async function post(path: string, body: unknown, token?: string): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${BASE}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

// ── Device auth ──────────────────────────────────────────────────────

export async function deviceAuth(): Promise<Tokens | null> {
  const deviceId = obtenerDeviceId();
  try {
    const res = await post('/api/auth/device', { device_id: deviceId });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: Tokens & { user_id?: string } };
    if (body.data !== undefined) {
      await guardarTokens(body.data);
      await secureStorage.guardar('auth:metodo', 'device');
      if (typeof body.data.user_id === 'string') {
        await secureStorage.guardar('auth:user_id', body.data.user_id);
      }
    }
    return body.data ?? null;
  } catch {
    return null;
  }
}

// ── Token refresh ────────────────────────────────────────────────────

export async function refreshTokens(): Promise<Tokens | null> {
  const refresh = await leerRefreshToken();
  if (refresh === null) return null;
  try {
    const res = await post('/api/auth/refresh', { refresh_token: refresh });
    if (!res.ok) {
      await borrarTokens();
      return null;
    }
    const body = (await res.json()) as { data?: Tokens };
    if (body.data !== undefined) await guardarTokens(body.data);
    return body.data ?? null;
  } catch {
    return null;
  }
}

// ── Logout ───────────────────────────────────────────────────────────

export async function logout(): Promise<void> {
  const refresh = await leerRefreshToken();
  if (refresh !== null) {
    try {
      await post('/api/auth/logout', { refresh_token: refresh });
    } catch {
      // Ignorar errores de red en logout.
    }
  }
  await borrarTokens();
}

// ── OTP ──────────────────────────────────────────────────────────────

export type OtpRequestResult = {
  ok: boolean;
  user_id?: string;
  /** Solo en desarrollo: el código, cuando no hay proveedor de email. */
  dev_code?: string;
  /** Código máquina del error del worker (rate_limited, email_not_configured…). */
  code?: string;
  error?: string;
};

export async function otpRequest(email: string, token?: string): Promise<OtpRequestResult> {
  try {
    const res = await post('/api/auth/otp/request', { email }, token);
    const body = (await res.json()) as {
      data?: { ok: boolean; user_id: string; dev_code?: string };
      error?: { code?: string; message: string };
    };
    if (!res.ok) return { ok: false, code: body.error?.code, error: body.error?.message ?? 'Error' };
    return { ok: true, user_id: body.data?.user_id, dev_code: body.data?.dev_code };
  } catch {
    return { ok: false, error: 'Sin conexión con el servidor.' };
  }
}

export type OtpVerifyResult =
  | { ok: true; tokens: Tokens }
  | { ok: false; code?: string };

export async function otpVerify(email: string, code: string): Promise<OtpVerifyResult> {
  try {
    const res = await post('/api/auth/otp/verify', { email, code });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as {
        error?: { code?: string };
      };
      return { ok: false, code: body.error?.code };
    }
    const body = (await res.json()) as { data?: Tokens & { user_id?: string; email?: string } };
    if (body.data === undefined) return { ok: false };

    await guardarTokens(body.data);
    await secureStorage.guardar('auth:metodo', 'otp');
    await secureStorage.guardar('auth:email', body.data.email ?? email);
    if (typeof body.data.user_id === 'string') {
      await secureStorage.guardar('auth:user_id', body.data.user_id);
    }
    return { ok: true, tokens: body.data };
  } catch {
    return { ok: false };
  }
}

// ── Passkeys (WebAuthn) ──────────────────────────────────────────────

function base64UrlToBuffer(b64url: string): ArrayBuffer {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function passkeyRegisterOptions(token?: string): Promise<{ options: unknown; user_id: string; is_new: boolean } | null> {
  try {
    const res = await post('/api/auth/passkey/register/options', {}, token);
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: { options: unknown; user_id: string; is_new: boolean } };
    return body.data ?? null;
  } catch {
    return null;
  }
}

export async function passkeyRegisterVerify(userId: string, credential: unknown, token?: string): Promise<Tokens & { recovery_codes?: string[] } | null> {
  try {
    const res = await post('/api/auth/passkey/register/verify', { user_id: userId, response: credential }, token);
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: Tokens & { recovery_codes?: string[]; user_id?: string } };
    if (body.data !== undefined) {
      await guardarTokens(body.data);
      await secureStorage.guardar('auth:metodo', 'passkey');
      if (typeof body.data.user_id === 'string') {
        await secureStorage.guardar('auth:user_id', body.data.user_id);
      }
    }
    return body.data ?? null;
  } catch {
    return null;
  }
}

export async function passkeyLoginOptions(): Promise<{ options: unknown; challenge_id: string } | null> {
  try {
    const res = await post('/api/auth/passkey/login/options', {});
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: { options: unknown; challenge_id: string } };
    return body.data ?? null;
  } catch {
    return null;
  }
}

export async function passkeyLoginVerify(challengeId: string, credential: unknown): Promise<Tokens | null> {
  try {
    const res = await post('/api/auth/passkey/login/verify', { challenge_id: challengeId, response: credential });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: Tokens & { user_id?: string } };
    if (body.data !== undefined) {
      await guardarTokens(body.data);
      await secureStorage.guardar('auth:metodo', 'passkey');
      if (typeof body.data.user_id === 'string') {
        await secureStorage.guardar('auth:user_id', body.data.user_id);
      }
    }
    return body.data ?? null;
  } catch {
    return null;
  }
}

// ── WebAuthn helpers (navegador) ─────────────────────────────────────

export async function registrarPasskey(token?: string): Promise<{ recovery_codes?: string[] } | null> {
  const data = await passkeyRegisterOptions(token);
  if (data === null) return null;

  const options = data.options as Record<string, unknown>;
  const pubKey = options.publicKey as Record<string, unknown>;

  // Convertir challenge y user.id a ArrayBuffer
  if (typeof pubKey.challenge === 'string') {
    pubKey.challenge = base64UrlToBuffer(pubKey.challenge);
  }
  const user = pubKey.user as Record<string, unknown>;
  if (typeof user.id === 'string') {
    user.id = base64UrlToBuffer(user.id);
  }

  let credential: PublicKeyCredential;
  try {
    credential = (await navigator.credentials.create({ publicKey: pubKey as unknown as PublicKeyCredentialCreationOptions })) as PublicKeyCredential;
  } catch {
    return null;
  }

  const response = credential.response as AuthenticatorAttestationResponse;
  const credentialJson = {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      attestationObject: bufferToBase64Url(response.attestationObject),
      transports: response.getTransports?.() ?? [],
    },
  };

  const result = await passkeyRegisterVerify(data.user_id, credentialJson, token);
  if (result === null) return null;
  return { recovery_codes: result.recovery_codes };
}

export async function loginConPasskey(): Promise<Tokens | null> {
  const data = await passkeyLoginOptions();
  if (data === null) return null;

  const options = data.options as Record<string, unknown>;
  const pubKey = options.publicKey as Record<string, unknown>;

  if (typeof pubKey.challenge === 'string') {
    pubKey.challenge = base64UrlToBuffer(pubKey.challenge);
  }

  let credential: PublicKeyCredential;
  try {
    credential = (await navigator.credentials.get({ publicKey: pubKey as unknown as PublicKeyCredentialRequestOptions })) as PublicKeyCredential;
  } catch {
    return null;
  }

  const response = credential.response as AuthenticatorAssertionResponse;
  const credentialJson = {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      authenticatorData: bufferToBase64Url(response.authenticatorData),
      signature: bufferToBase64Url(response.signature),
      userHandle: response.userHandle ? bufferToBase64Url(response.userHandle) : null,
    },
  };

  return passkeyLoginVerify(data.challenge_id, credentialJson);
}

// ── Access token ─────────────────────────────────────────────────────

export async function obtenerAccessToken(): Promise<string | null> {
  return leerAccessToken();
}

export async function estaAutenticado(): Promise<boolean> {
  const token = await leerAccessToken();
  return token !== null && token !== '';
}

// ── Migración ────────────────────────────────────────────────────────

export async function migrarAEmail(email: string): Promise<{ ok: boolean; user_id?: string; error?: string }> {
  const token = await leerAccessToken();
  if (token === null) return { ok: false, error: 'No autenticado' };
  return otpRequest(email, token);
}

// ── Handoff al navegador (Android y PC) ─────────────────────────────

const SS_VERIFIER = 'handoff:verifier';
const SS_DEVICE = 'handoff:device';

export type HandoffInicio = {
  device_code: string;
  login_url: string;
  expires_in: number;
  interval: number;
};

export type HandoffResultado =
  | { estado: 'pendiente' }
  | { estado: 'ok' }
  | { estado: 'expirado' }
  | { estado: 'error' };

function bytesABase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function crearVerificador(): Promise<{ verifier: string; challenge: string }> {
  const verifier = bytesABase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: hex(new Uint8Array(digest)) };
}

function limpiarHandoff(): void {
  try {
    sessionStorage.removeItem(SS_VERIFIER);
    sessionStorage.removeItem(SS_DEVICE);
  } catch {
    /* almacenamiento no disponible */
  }
}

/** Abre una URL en el navegador del sistema (Custom Tab en Android). */
export async function abrirNavegador(url: string): Promise<boolean> {
  const plataforma = Capacitor.getPlatform();
  if (plataforma === 'android' || plataforma === 'ios') {
    try {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url });
      return true;
    } catch {
      return false;
    }
  }
  try {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
}

/** Crea el handoff y devuelve la URL de login para el navegador. */
export async function iniciarHandoff(): Promise<HandoffInicio | null> {
  try {
    const { verifier, challenge } = await crearVerificador();
    const res = await post('/api/auth/handoff/start', { code_challenge: challenge });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: HandoffInicio };
    if (body.data === undefined) return null;
    sessionStorage.setItem(SS_VERIFIER, verifier);
    sessionStorage.setItem(SS_DEVICE, body.data.device_code);
    return body.data;
  } catch {
    return null;
  }
}

/** Consulta el estado del handoff. Si se aprueba, guarda los tokens. */
export async function consultarHandoff(): Promise<HandoffResultado> {
  let verifier: string | null = null;
  let device: string | null = null;
  try {
    verifier = sessionStorage.getItem(SS_VERIFIER);
    device = sessionStorage.getItem(SS_DEVICE);
  } catch {
    return { estado: 'error' };
  }
  if (verifier === null || device === null) return { estado: 'error' };

  try {
    const res = await post('/api/auth/handoff/poll', {
      device_code: device,
      code_verifier: verifier,
    });
    if (res.status === 410) {
      limpiarHandoff();
      return { estado: 'expirado' };
    }
    if (!res.ok) return { estado: 'error' };

    const body = (await res.json()) as {
      data?: {
        status?: string;
        access_token?: string;
        refresh_token?: string;
        user_id?: string;
        email?: string | null;
      };
    };
    if (body.data?.status === 'pending') return { estado: 'pendiente' };

    if (typeof body.data?.access_token === 'string' && typeof body.data.refresh_token === 'string') {
      await guardarTokens({
        access_token: body.data.access_token,
        refresh_token: body.data.refresh_token,
      });
      await secureStorage.guardar('auth:metodo', 'handoff');
      if (typeof body.data.email === 'string') {
        await secureStorage.guardar('auth:email', body.data.email);
      }
      if (typeof body.data.user_id === 'string') {
        await secureStorage.guardar('auth:user_id', body.data.user_id);
      }
      limpiarHandoff();
      return { estado: 'ok' };
    }
    return { estado: 'error' };
  } catch {
    return { estado: 'error' };
  }
}
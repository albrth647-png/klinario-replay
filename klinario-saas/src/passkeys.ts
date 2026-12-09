import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { Env } from './env.ts';
import {
  cors,
  fail,
  json,
  nowSeconds,
  readJson,
  sha256Hex,
} from './http.ts';
import { crearAccessToken, crearSesion, requireUser } from './auth.ts';

const CHALLENGE_TTL = 300;
const TRIAL_DAYS = 7;

type RpConfig = { rpID: string; rpName: string; origin: string };

function rpConfig(env: Env): RpConfig {
  const origin = env.RP_ORIGIN ?? 'http://localhost:8787';
  let rpID = env.RP_ID;
  if (rpID === undefined) {
    try {
      rpID = new URL(origin).hostname;
    } catch {
      rpID = 'localhost';
    }
  }
  const rpName = env.RP_NAME ?? 'Klinario Replay';
  return { rpID, rpName, origin };
}

function generarRecoveryCodes(cantidad = 10): string[] {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes: string[] = [];
  for (let i = 0; i < cantidad; i += 1) {
    const bytes = new Uint8Array(10);
    crypto.getRandomValues(bytes);
    let raw = '';
    for (const byte of bytes) raw += alfabeto[byte % alfabeto.length];
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 10)}`);
  }
  return codes;
}

function normalizarBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return new Uint8Array(0);
}

export async function passkeyRegisterOptions(request: Request, env: Env): Promise<Response> {
  if (env.AUTH_SECRET === undefined || env.AUTH_SECRET.length < 32) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  const header = request.headers.get('Authorization');
  let userId: string;
  let isNew = false;

  if (header !== null && header.startsWith('Bearer ')) {
    const auth = await requireUser(request, env);
    if (auth instanceof Response) return auth;
    userId = auth.userId;
  } else {
    userId = crypto.randomUUID();
    const now = nowSeconds();
    const trialEnds = now + TRIAL_DAYS * 24 * 60 * 60;
    await env.DB.prepare(
      'INSERT INTO users (id, email, trial_ends_at, created_at) VALUES (?, NULL, ?, ?)',
    )
      .bind(userId, trialEnds, now)
      .run();
    isNew = true;
  }

  const { results } = await env.DB.prepare(
    'SELECT id FROM credentials WHERE user_id = ?',
  )
    .bind(userId)
    .all<{ id: string }>();

  const excludeCredentials = results.map((row) => ({ id: row.id }));

  const { rpID, rpName } = rpConfig(env);
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: userId,
    userDisplayName: 'Klinario User',
    userID: new TextEncoder().encode(userId),
    attestationType: 'none',
    excludeCredentials,
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
  });

  await env.CHALLENGES.put(`challenge:reg:${userId}`, options.challenge, {
    expirationTtl: CHALLENGE_TTL,
  });

  return json(
    { data: { options, user_id: userId, is_new: isNew } },
    200,
    cors(request, env),
  );
}

export async function passkeyRegisterVerify(request: Request, env: Env): Promise<Response> {
  if (env.AUTH_SECRET === undefined || env.AUTH_SECRET.length < 32) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  const body = await readJson(request);
  const userId = body?.['user_id'];
  const response = body?.['response'];

  if (typeof userId !== 'string' || response === null || typeof response !== 'object') {
    return fail(request, env, 400, 'invalid_request', 'user_id and response are required');
  }

  const challenge = await env.CHALLENGES.get(`challenge:reg:${userId}`);
  if (challenge === null) {
    return fail(request, env, 400, 'invalid_challenge', 'Challenge expired or missing');
  }

  const { rpID, origin } = rpConfig(env);

  let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
  try {
    verification = await verifyRegistrationResponse({
      response: response as never,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
    });
  } catch {
    return fail(request, env, 400, 'verification_failed', 'Registration verification failed');
  }

  if (!verification.verified || verification.registrationInfo === undefined) {
    return fail(request, env, 400, 'verification_failed', 'Registration verification failed');
  }

  const info = verification.registrationInfo;
  const now = nowSeconds();

  await env.DB.prepare(
    'INSERT INTO credentials (id, user_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(info.credentialID, userId, info.credentialPublicKey, info.counter, null, now)
    .run();

  await env.CHALLENGES.delete(`challenge:reg:${userId}`);

  await env.DB.prepare(
    'UPDATE users SET trial_ends_at = COALESCE(trial_ends_at, ?) WHERE id = ?',
  )
    .bind(now + TRIAL_DAYS * 24 * 60 * 60, userId)
    .run();

  const { count } = (await env.DB.prepare(
    'SELECT COUNT(*) AS count FROM credentials WHERE user_id = ?',
  )
    .bind(userId)
    .first<{ count: number }>()) ?? { count: 0 };

  let recoveryCodes: string[] | undefined;
  if (count <= 1) {
    recoveryCodes = generarRecoveryCodes(10);
    // sha256Hex es async: hay que resolver los hashes antes de enlazarlos.
    // Enlazar una Promise a D1 falla con un error de tipo.
    const hashes = await Promise.all(recoveryCodes.map((code) => sha256Hex(code)));
    const statements = recoveryCodes.map((_code, index) =>
      env.DB.prepare(
        'INSERT INTO recovery_codes (id, user_id, code_hash, used_at, created_at) VALUES (?, ?, ?, NULL, ?)',
      ).bind(crypto.randomUUID(), userId, hashes[index], now),
    );
    await env.DB.batch(statements);
  }

  const familyId = crypto.randomUUID();
  const { sessionId, refreshToken } = await crearSesion(env, request, userId, familyId);
  const accessToken = await crearAccessToken(env, userId, sessionId);

  const payload: Record<string, unknown> = {
    verified: true,
    user_id: userId,
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: 900,
  };
  if (recoveryCodes !== undefined) payload['recovery_codes'] = recoveryCodes;

  return json({ data: payload }, 201, cors(request, env));
}

export async function passkeyLoginOptions(request: Request, env: Env): Promise<Response> {
  const { rpID } = rpConfig(env);
  const challengeId = crypto.randomUUID();

  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'preferred',
  });

  await env.CHALLENGES.put(`challenge:login:${challengeId}`, options.challenge, {
    expirationTtl: CHALLENGE_TTL,
  });

  return json(
    { data: { options, challenge_id: challengeId } },
    200,
    cors(request, env),
  );
}

export async function passkeyLoginVerify(request: Request, env: Env): Promise<Response> {
  if (env.AUTH_SECRET === undefined || env.AUTH_SECRET.length < 32) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  const body = await readJson(request);
  const challengeId = body?.['challenge_id'];
  const response = body?.['response'];

  if (typeof challengeId !== 'string' || response === null || typeof response !== 'object') {
    return fail(request, env, 400, 'invalid_request', 'challenge_id and response are required');
  }

  const challenge = await env.CHALLENGES.get(`challenge:login:${challengeId}`);
  if (challenge === null) {
    return fail(request, env, 400, 'invalid_challenge', 'Challenge expired or missing');
  }

  const credentialId = (response as { id?: unknown }).id;
  if (typeof credentialId !== 'string') {
    return fail(request, env, 400, 'invalid_request', 'response.id is required');
  }

  const cred = await env.DB.prepare(
    'SELECT id, user_id, public_key, counter FROM credentials WHERE id = ?',
  )
    .bind(credentialId)
    .first<{ id: string; user_id: string; public_key: unknown; counter: number }>();

  if (cred === null) {
    return fail(request, env, 401, 'invalid_credential', 'Unknown credential');
  }

  const { rpID, origin } = rpConfig(env);

  const authenticator = {
    credentialID: cred.id,
    credentialPublicKey: normalizarBytes(cred.public_key),
    counter: cred.counter,
    transports: [] as AuthenticatorTransport[],
  };

  let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
  try {
    verification = await verifyAuthenticationResponse({
      response: response as never,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      authenticator,
    });
  } catch {
    return fail(request, env, 400, 'verification_failed', 'Authentication verification failed');
  }

  if (!verification.verified) {
    return fail(request, env, 400, 'verification_failed', 'Authentication verification failed');
  }

  const now = nowSeconds();
  await env.DB.prepare(
    'UPDATE credentials SET counter = ?, last_used_at = ? WHERE id = ?',
  )
    .bind(verification.authenticationInfo.newCounter, now, cred.id)
    .run();

  await env.CHALLENGES.delete(`challenge:login:${challengeId}`);

  const userId = cred.user_id;
  const familyId = crypto.randomUUID();
  const { sessionId, refreshToken } = await crearSesion(env, request, userId, familyId);
  const accessToken = await crearAccessToken(env, userId, sessionId);

  return json(
    {
      data: {
        user_id: userId,
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: 900,
      },
    },
    200,
    cors(request, env),
  );
}

type AuthenticatorTransport = 'ble' | 'cable' | 'hybrid' | 'internal' | 'nfc' | 'smart-card' | 'usb';

const OTP_TTL_SECONDS = 10 * 60;
const OTP_LIMIT = 10;
const OTP_WINDOW_SECONDS = 10 * 60;
// Un código de 6 dígitos tiene un millón de combinaciones: sin límite de
// intentos, el rate limit del envío no impide probarlos todos. Tras 5 fallos
// el código se invalida y hay que pedir uno nuevo.
const OTP_MAX_ATTEMPTS = 5;

function generarOtp(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const numero = (((bytes[0] ?? 0) << 24) >>> 0) % 1_000_000;
  return String(numero).padStart(6, '0');
}

/** Compara dos códigos sin filtrar por tiempo cuántos caracteres coinciden. */
function igualesTiempoConstante(a: string, b: string): boolean {
  const ba = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  let diferencia = ba.length ^ bb.length;
  const largo = Math.max(ba.length, bb.length);
  for (let i = 0; i < largo; i += 1) {
    diferencia |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diferencia === 0;
}

async function limitarOtp(env: Env, request: Request): Promise<boolean> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const bucket = Math.floor(nowSeconds() / OTP_WINDOW_SECONDS);
  const key = `rl:otp:${ip}:${bucket}`;
  const raw = await env.CHALLENGES.get(key);
  const actual = raw === null ? 0 : Number.parseInt(raw, 10);
  const count = Number.isFinite(actual) ? actual : 0;
  if (count >= OTP_LIMIT) return false;
  await env.CHALLENGES.put(key, String(count + 1), {
    expirationTtl: OTP_WINDOW_SECONDS * 2,
  });
  return true;
}

function correoOtpHtml(code: string): string {
  return `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:0;background:#0b0e13;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0e13;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:420px;background:#12161d;border:1px solid #1e242e;border-radius:18px;padding:30px;">
            <tr><td style="font:700 13px/1.4 ui-sans-serif,system-ui,Segoe UI,Roboto,sans-serif;color:#f2a93b;letter-spacing:.04em;text-transform:uppercase;">Klinario Replay</td></tr>
            <tr><td style="font:700 21px/1.3 ui-sans-serif,system-ui,Segoe UI,Roboto,sans-serif;color:#e7ecf3;padding-top:10px;">Tu código de acceso</td></tr>
            <tr><td style="font:400 14px/1.6 ui-sans-serif,system-ui,Segoe UI,Roboto,sans-serif;color:#8b97a8;padding-top:8px;">Escribe este código en la app para entrar. Caduca en 10 minutos.</td></tr>
            <tr><td style="padding-top:22px;">
              <div style="font:700 34px/1 ui-sans-serif,system-ui,Segoe UI,Roboto,sans-serif;letter-spacing:10px;color:#e7ecf3;background:#0e1219;border:1px solid #1e242e;border-radius:12px;padding:18px 10px;text-align:center;">${code}</div>
            </td></tr>
            <tr><td style="font:400 12px/1.6 ui-sans-serif,system-ui,Segoe UI,Roboto,sans-serif;color:#8b97a8;padding-top:20px;">Si no solicitaste este código, ignora este mensaje. Nadie puede entrar sin él.</td></tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function otpRequest(request: Request, env: Env): Promise<Response> {
  if (env.AUTH_SECRET === undefined || env.AUTH_SECRET.length < 32) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  const body = await readJson(request);
  const email = body?.['email'];
  if (typeof email !== 'string' || !email.includes('@') || email.length > 254) {
    return fail(request, env, 400, 'invalid_request', 'valid email is required');
  }

  if (!(await limitarOtp(env, request))) {
    return fail(request, env, 429, 'rate_limited', 'Too many requests');
  }

  const now = nowSeconds();

  // Si el usuario está autenticado (cuenta de dispositivo), vinculamos el
  // email a su cuenta existente en lugar de crear una nueva. Esto permite
  // la migración de cuenta de dispositivo → cuenta con email + passkey.
  const header = request.headers.get('Authorization');
  let userId: string;

  if (header !== null && header.startsWith('Bearer ')) {
    const auth = await requireUser(request, env);
    if (auth instanceof Response) return auth;
    userId = auth.userId;

    // Verificar que el email no esté ya usado por otro usuario.
    const existente = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
      .bind(email)
      .first<{ id: string }>();
    if (existente !== null && existente.id !== userId) {
      return fail(request, env, 409, 'email_taken', 'Email already in use');
    }

    await env.DB.prepare('UPDATE users SET email = ? WHERE id = ?')
      .bind(email, userId)
      .run();
  } else {
    let row = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
      .bind(email)
      .first<{ id: string }>();

    if (row === null) {
      userId = crypto.randomUUID();
      const trialEnds = now + TRIAL_DAYS * 24 * 60 * 60;
      await env.DB.prepare(
        'INSERT INTO users (id, email, trial_ends_at, created_at) VALUES (?, ?, ?, ?)',
      )
        .bind(userId, email, trialEnds, now)
        .run();
    } else {
      userId = row.id;
    }
  }

  const code = generarOtp();
  await env.CHALLENGES.put(`otp:${email}`, code, { expirationTtl: OTP_TTL_SECONDS });
  // Un código nuevo empieza con el contador de intentos a cero.
  await env.CHALLENGES.delete(`otp_attempts:${email}`);

  let enviado = false;
  let errorEnvio: string | null = null;
  const tieneResend = env.RESEND_API_KEY !== undefined && env.RESEND_API_KEY !== '';
  if (!tieneResend && env.ENVIRONMENT === 'production') {
    // Sin proveedor de email configurado: no podemos enviar el código.
    console.error('otp_no_email_provider');
    return fail(request, env, 503, 'email_not_configured', 'El envío de correo no está configurado en el servidor');
  }
  if (tieneResend) {
    try {
      const respuesta = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: env.RESEND_FROM ?? 'Klinario <onboarding@resend.dev>',
          to: [email],
          subject: `${code} es tu código de acceso a Klinario Replay`,
          html: correoOtpHtml(code),
          text: `Tu código de acceso a Klinario Replay es ${code}. Caduca en 10 minutos.`,
        }),
      });
      enviado = respuesta.ok;
      if (!respuesta.ok) {
        errorEnvio = `resend_${respuesta.status}`;
        console.error('otp_email_failed', respuesta.status, await respuesta.text().catch(() => ''));
      }
    } catch (cause) {
      errorEnvio = 'resend_network_error';
      console.error('otp_email_error', cause);
    }
  } else if (env.ENVIRONMENT === 'development') {
    // Solo en desarrollo: facilitar pruebas sin proveedor de email.
    console.log('otp_requested_dev', email, code);
  }

  // Si Resend está configurado pero falló el envío, no devolvemos ok:true
  // silencioso: informamos al cliente para que pueda reintentar o avisar.
  if (env.RESEND_API_KEY !== undefined && env.RESEND_API_KEY !== '' && !enviado) {
    return fail(request, env, 502, 'email_delivery_failed', errorEnvio ?? 'No se pudo enviar el correo');
  }

  const payload: Record<string, unknown> = { ok: true, user_id: userId };
  if (env.ENVIRONMENT === 'development' && !enviado) {
    payload['dev_code'] = code;
  }

  return json({ data: payload }, 200, cors(request, env));
}

export async function otpVerify(request: Request, env: Env): Promise<Response> {
  if (env.AUTH_SECRET === undefined || env.AUTH_SECRET.length < 32) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  const body = await readJson(request);
  const email = body?.['email'];
  const code = body?.['code'];

  if (typeof email !== 'string' || typeof code !== 'string') {
    return fail(request, env, 400, 'invalid_request', 'email and code are required');
  }

  const claveIntentos = `otp_attempts:${email}`;
  const stored = await env.CHALLENGES.get(`otp:${email}`);
  if (stored === null || !igualesTiempoConstante(stored, code.trim())) {
    const raw = await env.CHALLENGES.get(claveIntentos);
    const previos = raw === null ? 0 : Number.parseInt(raw, 10);
    const intentos = (Number.isFinite(previos) ? previos : 0) + 1;

    if (intentos >= OTP_MAX_ATTEMPTS) {
      await env.CHALLENGES.delete(`otp:${email}`);
      await env.CHALLENGES.delete(claveIntentos);
      return fail(request, env, 401, 'too_many_attempts', 'Too many attempts for this code');
    }

    await env.CHALLENGES.put(claveIntentos, String(intentos), {
      expirationTtl: OTP_TTL_SECONDS,
    });
    return fail(request, env, 401, 'invalid_otp', 'Invalid or expired code');
  }

  await env.CHALLENGES.delete(`otp:${email}`);
  await env.CHALLENGES.delete(claveIntentos);

  const row = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string }>();
  if (row === null) {
    return fail(request, env, 401, 'invalid_otp', 'Invalid or expired code');
  }

  const userId = row.id;
  const familyId = crypto.randomUUID();
  const { sessionId, refreshToken } = await crearSesion(env, request, userId, familyId);
  const accessToken = await crearAccessToken(env, userId, sessionId);

  return json(
    {
      data: {
        user_id: userId,
        email,
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: 900,
      },
    },
    200,
    cors(request, env),
  );
}

export async function passkeyRecoveryVerify(request: Request, env: Env): Promise<Response> {
  if (env.AUTH_SECRET === undefined || env.AUTH_SECRET.length < 32) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  const body = await readJson(request);
  const code = body?.['code'];
  const userId = body?.['user_id'];

  if (typeof code !== 'string' || typeof userId !== 'string') {
    return fail(request, env, 400, 'invalid_request', 'user_id and code are required');
  }

  const codeHash = await sha256Hex(code.trim().toUpperCase());
  const row = await env.DB.prepare(
    'SELECT id FROM recovery_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL',
  )
    .bind(userId, codeHash)
    .first<{ id: string }>();

  if (row === null) {
    return fail(request, env, 401, 'invalid_recovery_code', 'Invalid or used recovery code');
  }

  const now = nowSeconds();
  await env.DB.prepare('UPDATE recovery_codes SET used_at = ? WHERE id = ?')
    .bind(now, row.id)
    .run();

  const familyId = crypto.randomUUID();
  const { sessionId, refreshToken } = await crearSesion(env, request, userId, familyId);
  const accessToken = await crearAccessToken(env, userId, sessionId);

  return json(
    {
      data: {
        user_id: userId,
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: 900,
      },
    },
    200,
    cors(request, env),
  );
}

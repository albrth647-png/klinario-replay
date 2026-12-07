import { SignJWT, jwtVerify } from 'jose';
import type { Env } from './env.ts';
import {
  cors,
  fail,
  json,
  nowSeconds,
  randomToken,
  readJson,
  sha256Hex,
} from './http.ts';

const ACCESS_TTL = '15m';
const REFRESH_TTL_SECONDS = 60 * 24 * 60 * 60;
const MIN_SECRET_LENGTH = 32;
const DEVICE_LIMIT = 10;
const DEVICE_WINDOW_SECONDS = 60 * 60;

type SessionRow = {
  id: string;
  user_id: string;
  family_id: string;
  expires_at: number;
  revoked_at: number | null;
};

export type Auth = {
  userId: string;
  sessionId: string;
};

function secreto(env: Env): Uint8Array | null {
  if (env.AUTH_SECRET === undefined || env.AUTH_SECRET.length < MIN_SECRET_LENGTH) {
    return null;
  }
  return new TextEncoder().encode(env.AUTH_SECRET);
}

export async function crearAccessToken(env: Env, userId: string, sessionId: string): Promise<string> {
  const secret = secreto(env);
  if (secret === null) throw new Error('AUTH_SECRET missing or too short');

  return await new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(ACCESS_TTL)
    .sign(secret);
}

export async function crearSesion(
  env: Env,
  request: Request,
  userId: string,
  familyId: string,
): Promise<{ sessionId: string; refreshToken: string }> {
  const sessionId = crypto.randomUUID();
  const refreshToken = randomToken();
  const tokenHash = await sha256Hex(refreshToken);
  const now = nowSeconds();

  await env.DB.prepare(
    `INSERT INTO sessions
      (id, user_id, token_hash, family_id, expires_at, revoked_at, created_at, user_agent, ip)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
  )
    .bind(
      sessionId,
      userId,
      tokenHash,
      familyId,
      now + REFRESH_TTL_SECONDS,
      now,
      request.headers.get('user-agent'),
      request.headers.get('cf-connecting-ip'),
    )
    .run();

  return { sessionId, refreshToken };
}

async function limitarDispositivo(env: Env, request: Request): Promise<boolean> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const bucket = Math.floor(nowSeconds() / DEVICE_WINDOW_SECONDS);
  const key = `rl:device:${ip}:${bucket}`;
  const raw = await env.CHALLENGES.get(key);
  const actual = raw === null ? 0 : Number.parseInt(raw, 10);
  const count = Number.isFinite(actual) ? actual : 0;

  if (count >= DEVICE_LIMIT) return false;

  await env.CHALLENGES.put(key, String(count + 1), {
    expirationTtl: DEVICE_WINDOW_SECONDS * 2,
  });
  return true;
}

async function revocarFamilia(env: Env, familyId: string): Promise<void> {
  await env.DB.prepare(
    'UPDATE sessions SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL',
  )
    .bind(nowSeconds(), familyId)
    .run();
}

/**
 * Crea una cuenta de dispositivo.
 *
 * Es la identidad mínima mientras se implementan passkeys/email: el usuario
 * existe en el servidor y la sesión se puede rotar. No hay recuperación entre
 * dispositivos todavía.
 */
export async function deviceAuth(request: Request, env: Env): Promise<Response> {
  if (secreto(env) === null) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  if (!(await limitarDispositivo(env, request))) {
    return fail(request, env, 429, 'rate_limited', 'Too many requests');
  }

  const userId = crypto.randomUUID();
  const now = nowSeconds();

  const trialEnds = now + 7 * 24 * 60 * 60;
  await env.DB.prepare(
    'INSERT INTO users (id, email, trial_ends_at, created_at) VALUES (?, NULL, ?, ?)',
  )
    .bind(userId, trialEnds, now)
    .run();

  const { sessionId, refreshToken } = await crearSesion(env, request, userId, crypto.randomUUID());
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
    201,
    cors(request, env),
  );
}

export async function refreshAuth(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const token = body?.['refresh_token'];

  if (typeof token !== 'string' || token.length < 20) {
    return fail(request, env, 400, 'invalid_request', 'refresh_token is required');
  }

  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    'SELECT id, user_id, family_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?',
  )
    .bind(tokenHash)
    .first<SessionRow>();

  if (row === null) {
    return fail(request, env, 401, 'invalid_refresh', 'Invalid refresh token');
  }

  if (row.revoked_at !== null) {
    await revocarFamilia(env, row.family_id);
    return fail(request, env, 401, 'invalid_refresh', 'Invalid refresh token');
  }

  const now = nowSeconds();
  if (row.expires_at <= now) {
    return fail(request, env, 401, 'invalid_refresh', 'Invalid refresh token');
  }

  const updated = await env.DB.prepare(
    'UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
  )
    .bind(now, row.id)
    .run();

  if (updated.meta.changes !== 1) {
    await revocarFamilia(env, row.family_id);
    return fail(request, env, 401, 'invalid_refresh', 'Invalid refresh token');
  }

  const next = await crearSesion(env, request, row.user_id, row.family_id);
  const accessToken = await crearAccessToken(env, row.user_id, next.sessionId);

  return json(
    {
      data: {
        access_token: accessToken,
        refresh_token: next.refreshToken,
        expires_in: 900,
      },
    },
    200,
    cors(request, env),
  );
}

export async function logoutAuth(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const token = body?.['refresh_token'];

  if (typeof token === 'string' && token.length >= 20) {
    const tokenHash = await sha256Hex(token);
    const row = await env.DB.prepare('SELECT family_id FROM sessions WHERE token_hash = ?')
      .bind(tokenHash)
      .first<{ family_id: string }>();
    if (row !== null) await revocarFamilia(env, row.family_id);
  }

  return new Response(null, { status: 204, headers: cors(request, env) });
}

export async function requireUser(request: Request, env: Env): Promise<Auth | Response> {
  const secret = secreto(env);
  if (secret === null) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  const header = request.headers.get('Authorization');
  if (header === null || !header.startsWith('Bearer ')) {
    return fail(request, env, 401, 'unauthorized', 'Unauthorized');
  }

  const token = header.slice('Bearer '.length).trim();
  if (token === '') {
    return fail(request, env, 401, 'unauthorized', 'Unauthorized');
  }

  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    const userId = payload.sub;
    const sessionId = payload['sid'];

    if (typeof userId !== 'string' || typeof sessionId !== 'string') {
      return fail(request, env, 401, 'unauthorized', 'Unauthorized');
    }

    const session = await env.DB.prepare(
      'SELECT id FROM sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?',
    )
      .bind(sessionId, userId, nowSeconds())
      .first<{ id: string }>();

    if (session === null) {
      return fail(request, env, 401, 'unauthorized', 'Unauthorized');
    }

    return { userId, sessionId };
  } catch {
    return fail(request, env, 401, 'unauthorized', 'Unauthorized');
  }
}

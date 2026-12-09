/**
 * Handoff de login al navegador del sistema.
 *
 * La app crea un `device_code` y un `code_verifier` (PKCE). Abre `/login?h=...`
 * en el navegador, el usuario entra con OTP o passkey, y la app consulta el
 * estado hasta recibir los tokens. Sin deep links ni plugins nativos: funciona
 * igual en Android y en PC.
 */

import type { Env } from './env.ts';
import { crearAccessToken, crearSesion, requireUser } from './auth.ts';
import {
  cors,
  fail,
  json,
  nowSeconds,
  randomToken,
  readJson,
  sha256Hex,
} from './http.ts';

const HANDOFF_TTL_SECONDS = 10 * 60;
const HANDOFF_START_LIMIT = 10;
const HANDOFF_WINDOW_SECONDS = 60 * 60;
const DEVICE_CODE_RE = /^[A-Za-z0-9_-]{20,128}$/;
const CHALLENGE_RE = /^[a-f0-9]{64}$/;
const VERIFIER_MIN = 32;
const VERIFIER_MAX = 128;

type Handoff = {
  challenge: string;
  status: 'pending' | 'approved';
  user_id: string | null;
  created_at: number;
  expires_at: number;
};

function clave(deviceCode: string): string {
  return `handoff:${deviceCode}`;
}

async function leer(env: Env, deviceCode: string): Promise<Handoff | null> {
  const raw = await env.CHALLENGES.get(clave(deviceCode));
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    return parsed as Handoff;
  } catch {
    return null;
  }
}

async function limitarInicio(env: Env, request: Request): Promise<boolean> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const bucket = Math.floor(nowSeconds() / HANDOFF_WINDOW_SECONDS);
  const key = `rl:handoff:${ip}:${bucket}`;
  const raw = await env.CHALLENGES.get(key);
  const actual = raw === null ? 0 : Number.parseInt(raw, 10);
  const count = Number.isFinite(actual) ? actual : 0;
  if (count >= HANDOFF_START_LIMIT) return false;
  await env.CHALLENGES.put(key, String(count + 1), {
    expirationTtl: HANDOFF_WINDOW_SECONDS * 2,
  });
  return true;
}

function urlLogin(request: Request, deviceCode: string): string {
  const base = new URL(request.url);
  return `${base.origin}/login?h=${encodeURIComponent(deviceCode)}`;
}

/** POST /api/auth/handoff/start */
export async function handoffStart(request: Request, env: Env): Promise<Response> {
  if (env.AUTH_SECRET === undefined || env.AUTH_SECRET.length < 32) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  const body = await readJson(request);
  const challenge = body?.['code_challenge'];
  if (typeof challenge !== 'string' || !CHALLENGE_RE.test(challenge)) {
    return fail(request, env, 400, 'invalid_request', 'code_challenge must be a SHA-256 hex digest');
  }

  if (!(await limitarInicio(env, request))) {
    return fail(request, env, 429, 'rate_limited', 'Too many requests');
  }

  const deviceCode = randomToken(32);
  const now = nowSeconds();
  const handoff: Handoff = {
    challenge,
    status: 'pending',
    user_id: null,
    created_at: now,
    expires_at: now + HANDOFF_TTL_SECONDS,
  };

  await env.CHALLENGES.put(clave(deviceCode), JSON.stringify(handoff), {
    expirationTtl: HANDOFF_TTL_SECONDS,
  });

  return json(
    {
      data: {
        device_code: deviceCode,
        login_url: urlLogin(request, deviceCode),
        expires_in: HANDOFF_TTL_SECONDS,
        interval: 2,
      },
    },
    201,
    cors(request, env),
  );
}

/** POST /api/auth/handoff/approve (requiere sesión del navegador) */
export async function handoffApprove(request: Request, env: Env): Promise<Response> {
  const auth = await requireUser(request, env);
  if (auth instanceof Response) return auth;

  const body = await readJson(request);
  const deviceCode = body?.['device_code'];
  if (typeof deviceCode !== 'string' || !DEVICE_CODE_RE.test(deviceCode)) {
    return fail(request, env, 400, 'invalid_request', 'device_code is required');
  }

  const handoff = await leer(env, deviceCode);
  if (handoff === null) {
    return fail(request, env, 410, 'expired', 'Handoff expired or unknown');
  }
  if (handoff.expires_at <= nowSeconds()) {
    await env.CHALLENGES.delete(clave(deviceCode));
    return fail(request, env, 410, 'expired', 'Handoff expired or unknown');
  }
  if (handoff.status === 'approved' && handoff.user_id !== auth.userId) {
    return fail(request, env, 409, 'already_approved', 'Handoff already approved');
  }

  const ttl = Math.max(1, handoff.expires_at - nowSeconds());
  await env.CHALLENGES.put(
    clave(deviceCode),
    JSON.stringify({ ...handoff, status: 'approved', user_id: auth.userId }),
    { expirationTtl: ttl },
  );

  return json({ data: { ok: true } }, 200, cors(request, env));
}

/** POST /api/auth/handoff/poll */
export async function handoffPoll(request: Request, env: Env): Promise<Response> {
  if (env.AUTH_SECRET === undefined || env.AUTH_SECRET.length < 32) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  const body = await readJson(request);
  const deviceCode = body?.['device_code'];
  const verifier = body?.['code_verifier'];

  if (typeof deviceCode !== 'string' || !DEVICE_CODE_RE.test(deviceCode)) {
    return fail(request, env, 400, 'invalid_request', 'device_code is required');
  }
  if (typeof verifier !== 'string' || verifier.length < VERIFIER_MIN || verifier.length > VERIFIER_MAX) {
    return fail(request, env, 400, 'invalid_request', 'code_verifier is required');
  }

  const handoff = await leer(env, deviceCode);
  if (handoff === null) {
    return fail(request, env, 410, 'expired', 'Handoff expired or unknown');
  }
  if (handoff.expires_at <= nowSeconds()) {
    await env.CHALLENGES.delete(clave(deviceCode));
    return fail(request, env, 410, 'expired', 'Handoff expired or unknown');
  }

  const expected = await sha256Hex(verifier);
  if (expected !== handoff.challenge) {
    return fail(request, env, 401, 'invalid_verifier', 'Invalid code verifier');
  }

  if (handoff.status !== 'approved' || handoff.user_id === null) {
    return json(
      { data: { status: 'pending', expires_in: handoff.expires_at - nowSeconds() } },
      200,
      cors(request, env),
    );
  }

  // Un solo uso: consumir antes de emitir.
  await env.CHALLENGES.delete(clave(deviceCode));

  const familyId = crypto.randomUUID();
  const { sessionId, refreshToken } = await crearSesion(
    env,
    request,
    handoff.user_id,
    familyId,
  );
  const accessToken = await crearAccessToken(env, handoff.user_id, sessionId);
  const usuario = await env.DB.prepare('SELECT email FROM users WHERE id = ?')
    .bind(handoff.user_id)
    .first<{ email: string | null }>();

  return json(
    {
      data: {
        status: 'approved',
        user_id: handoff.user_id,
        email: usuario?.email ?? null,
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: 900,
      },
    },
    200,
    cors(request, env),
  );
}

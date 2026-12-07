import { SignJWT, importPKCS8 } from 'jose';
import type { Auth } from './auth.ts';
import type { Env } from './env.ts';
import { cors, fail, json, nowSeconds } from './http.ts';

const FEATURES = ['replay', 'journal', 'export', 'import', 'coach'] as const;
const ENTITLEMENT_TTL_SECONDS = 7 * 24 * 60 * 60;

type Estado = 'none' | 'trial' | 'active' | 'expired' | 'cancelled';

type EntitlementRow = {
  plan_id: string;
  status: string;
  starts_at: number;
  expires_at: number | null;
};

type TrialRow = {
  trial_ends_at: number | null;
};

async function firmarEntitlement(
  env: Env,
  userId: string,
  status: Estado,
  plan: string | null,
  expiresAt: number | null,
  features: readonly string[],
): Promise<string | null> {
  if (env.ENTITLEMENT_PRIVATE_KEY === undefined) {
    throw new Error('ENTITLEMENT_PRIVATE_KEY missing');
  }

  const lineas = env.ENTITLEMENT_PRIVATE_KEY.match(/.{1,64}/g)?.join('\n') ?? '';
  const pem = `-----BEGIN PRIVATE KEY-----\n${lineas}\n-----END PRIVATE KEY-----`;
  const key = await importPKCS8(pem, 'EdDSA');
  const now = nowSeconds();
  const limite = now + ENTITLEMENT_TTL_SECONDS;
  const exp = expiresAt === null ? limite : Math.min(limite, expiresAt);
  if (exp <= now) return null;

  return await new SignJWT({ plan, status, features })
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
    .setSubject(userId)
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(key);
}

export async function getEntitlement(
  request: Request,
  env: Env,
  auth: Auth,
): Promise<Response> {
  const row = await env.DB.prepare(
    'SELECT plan_id, status, starts_at, expires_at FROM entitlements WHERE user_id = ?',
  )
    .bind(auth.userId)
    .first<EntitlementRow>();

  const now = nowSeconds();
  let status: Estado = 'none';
  let plan: string | null = null;
  let expiresAt: number | null = null;

  if (row !== null) {
    plan = row.plan_id;
    expiresAt = row.expires_at;

    if (row.status === 'cancelled') {
      status = 'cancelled';
    } else if (row.expires_at !== null && row.expires_at <= now) {
      status = 'expired';
    } else if (row.status === 'trial' || row.status === 'active') {
      status = row.status;
    } else {
      status = 'expired';
    }
  }

  // La prueba de 7 días vive en users.trial_ends_at. Sin este paso, la cuenta
  // recién creada tendría status 'none' aunque su trial esté vigente.
  if (status === 'none' || status === 'expired') {
    const trial = await env.DB.prepare('SELECT trial_ends_at FROM users WHERE id = ?')
      .bind(auth.userId)
      .first<TrialRow>();
    if (trial !== null && trial.trial_ends_at !== null && trial.trial_ends_at > now) {
      status = 'trial';
      plan = null;
      expiresAt = trial.trial_ends_at;
    }
  }

  const features = status === 'active' || status === 'trial' ? [...FEATURES] : [];
  let token: string | null = null;

  if (features.length > 0) {
    if (env.ENTITLEMENT_PRIVATE_KEY === undefined) {
      return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
    }
    token = await firmarEntitlement(env, auth.userId, status, plan, expiresAt, features);
  }

  return json(
    {
      data: {
        status,
        plan,
        expires_at: expiresAt,
        features,
        token,
      },
    },
    200,
    cors(request, env),
  );
}

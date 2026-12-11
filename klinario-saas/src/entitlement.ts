import { SignJWT, importPKCS8 } from 'jose';
import type { Auth } from './auth.ts';
import type { Env } from './env.ts';
import { cors, fail, json, nowSeconds } from './http.ts';

// Features por nivel (docs/plan_suscripcion_pagos.md §4). Fase 1: Esencial
// no recibe 'export' — el cupo de descarga Binance (1 activo) se cablea en
// Fase 2 sobre el permiso único export/import (B2), no se abre aquí.
// script/mt5 solo en Arsenal; coach desde Precisión.
const FEATURES_ESENCIAL = ['replay', 'journal', 'import'] as const;
const FEATURES_PULSO = [...FEATURES_ESENCIAL, 'export'] as const;
const FEATURES_PRECISION = [...FEATURES_PULSO, 'coach'] as const;
const FEATURES_ARSENAL = [...FEATURES_PRECISION, 'script', 'mt5'] as const;
const ENTITLEMENT_TTL_SECONDS = 7 * 24 * 60 * 60;

// plan_id pagado -> features. Un id viejo/desconocido con fila activa vigente
// (p. ej. '1m' aún no vencido en una BD anterior a la migración) recibe las
// de Pulso por compatibilidad temporal: nunca coach/script/mt5.
function featuresParaPlan(planId: string): readonly string[] {
  if (planId === 'arsenal') return FEATURES_ARSENAL;
  if (planId === 'precision') return FEATURES_PRECISION;
  return FEATURES_PULSO;
}

type Estado = 'none' | 'active' | 'expired' | 'cancelled';

type EntitlementRow = {
  plan_id: string;
  status: string;
  starts_at: number;
  expires_at: number | null;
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
  let features: readonly string[] = FEATURES_ESENCIAL;

  // Sin pago activo la cuenta es Esencial (gratis permanente): token firmado
  // con sus features y sin vencimiento de plan (el JWT vive por el TTL de 7d).
  // Esencial no es un bloqueo: al vencer un pago se vuelve aquí.
  if (row !== null) {
    if (row.status === 'active' && row.expires_at !== null && row.expires_at > now) {
      status = 'active';
      plan = row.plan_id;
      expiresAt = row.expires_at;
      features = featuresParaPlan(row.plan_id);
    } else if (row.status === 'cancelled') {
      status = 'cancelled';
      plan = 'esencial';
    } else if (row.expires_at !== null && row.expires_at <= now) {
      status = 'expired';
      plan = 'esencial';
    } else {
      plan = 'esencial';
    }
  } else {
    plan = 'esencial';
  }

  if (env.ENTITLEMENT_PRIVATE_KEY === undefined) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }
  const token = await firmarEntitlement(env, auth.userId, status, plan, expiresAt, features);

  return json(
    {
      data: {
        status,
        plan,
        expires_at: expiresAt,
        features: [...features],
        token,
      },
    },
    200,
    cors(request, env),
  );
}

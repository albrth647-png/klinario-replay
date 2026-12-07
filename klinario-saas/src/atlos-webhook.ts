import type { Env } from './env.ts';
import { fail, json, nowSeconds, sha256Hex } from './http.ts';

const MAX_BODY_BYTES = 32 * 1024;

type Postback = {
  TransactionId: string;
  MerchantId: string;
  OrderId: string;
  OrderAmount: number;
  OrderCurrency: string;
  Status: number;
};

type OrderRow = {
  id: string;
  user_id: string | null;
  plan_id: string;
  amount_centavos: number;
  status: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsePostback(raw: string): Postback | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return null;

    const transactionId = value['TransactionId'];
    const merchantId = value['MerchantId'];
    const orderId = value['OrderId'];
    const orderAmount = value['OrderAmount'];
    const orderCurrency = value['OrderCurrency'];
    const status = value['Status'];

    if (
      typeof transactionId !== 'string' ||
      typeof merchantId !== 'string' ||
      typeof orderId !== 'string' ||
      typeof orderAmount !== 'number' ||
      typeof orderCurrency !== 'string' ||
      typeof status !== 'number'
    ) {
      return null;
    }

    return {
      TransactionId: transactionId,
      MerchantId: merchantId,
      OrderId: orderId,
      OrderAmount: orderAmount,
      OrderCurrency: orderCurrency,
      Status: status,
    };
  } catch {
    return null;
  }
}

function igualdadConstante(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;

  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return diff === 0;
}

async function firmaValida(
  apiSecret: string,
  signature: string,
  rawBody: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, rawBody as BufferSource);
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return igualdadConstante(expected, signature);
}

export async function atlosWebhook(request: Request, env: Env): Promise<Response> {
  if (env.ATLOS_API_SECRET === undefined || env.ATLOS_MERCHANT_ID === undefined) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  const rawBytes = await request.arrayBuffer();
  if (rawBytes.byteLength > MAX_BODY_BYTES) {
    return fail(request, env, 413, 'payload_too_large', 'Payload too large');
  }

  const raw = new TextDecoder().decode(rawBytes);
  const signature = request.headers.get('Signature');
  if (
    signature === null ||
    !(await firmaValida(env.ATLOS_API_SECRET, signature, new Uint8Array(rawBytes)))
  ) {
    return fail(request, env, 401, 'invalid_signature', 'Invalid signature');
  }

  const payload = parsePostback(raw);
  if (payload === null) {
    return fail(request, env, 400, 'invalid_payload', 'Invalid payload');
  }

  if (payload.MerchantId !== env.ATLOS_MERCHANT_ID) {
    console.error('atlos_merchant_mismatch', payload.OrderId);
    return json({ ok: true, ignored: 'merchant' }, 200);
  }

  if (payload.Status !== 100) {
    return json({ ok: true, ignored: 'status' }, 200);
  }

  const order = await env.DB.prepare(
    'SELECT id, user_id, plan_id, amount_centavos, status FROM orders WHERE atlos_order_id = ?',
  )
    .bind(payload.OrderId)
    .first<OrderRow>();

  if (order === null) {
    console.error('atlos_unknown_order', payload.OrderId);
    return json({ ok: true, ignored: 'unknown_order' }, 200);
  }

  const amountCentavos = Math.round(payload.OrderAmount * 100);
  if (
    !Number.isFinite(amountCentavos) ||
    amountCentavos !== order.amount_centavos ||
    payload.OrderCurrency !== 'USD'
  ) {
    console.error('atlos_amount_mismatch', order.id);
    return json({ ok: true, ignored: 'amount_mismatch' }, 200);
  }

  const duplicate = await env.DB.prepare(
    'SELECT transaction_id FROM postbacks WHERE transaction_id = ?',
  )
    .bind(payload.TransactionId)
    .first<{ transaction_id: string }>();

  if (duplicate !== null) {
    return json({ ok: true, duplicate: true }, 200);
  }

  if (order.status !== 'pending') {
    return json({ ok: true, ignored: 'order_status' }, 200);
  }

  if (order.user_id === null) {
    console.error('atlos_order_without_user', order.id);
    return json({ ok: true, ignored: 'missing_user' }, 200);
  }

  const plan = await env.DB.prepare('SELECT dias FROM plans WHERE id = ?')
    .bind(order.plan_id)
    .first<{ dias: number }>();

  if (plan === null) {
    console.error('atlos_plan_missing', order.plan_id);
    return json({ ok: true, ignored: 'missing_plan' }, 200);
  }

  const actual = await env.DB.prepare(
    'SELECT status, expires_at FROM entitlements WHERE user_id = ?',
  )
    .bind(order.user_id)
    .first<{ status: string; expires_at: number | null }>();

  const now = nowSeconds();
  const base =
    actual !== null &&
    (actual.status === 'active' || actual.status === 'trial') &&
    actual.expires_at !== null &&
    actual.expires_at > now
      ? actual.expires_at
      : now;
  const expiresAt = base + plan.dias * 86_400;
  const payloadHash = await sha256Hex(raw);

  try {
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO postbacks (transaction_id, order_id, received_at, payload_hash) VALUES (?, ?, ?, ?)',
      ).bind(payload.TransactionId, order.id, now, payloadHash),
      env.DB.prepare(
        "UPDATE orders SET status = 'paid', atlos_transaction_id = ?, paid_at = ? WHERE id = ? AND status = 'pending'",
      ).bind(payload.TransactionId, now, order.id),
      env.DB.prepare(
        `INSERT INTO entitlements (user_id, plan_id, status, starts_at, expires_at, updated_at)
         VALUES (?, ?, 'active', ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           plan_id = excluded.plan_id,
           status = 'active',
           starts_at = excluded.starts_at,
           expires_at = excluded.expires_at,
           updated_at = excluded.updated_at`,
      ).bind(order.user_id, order.plan_id, base, expiresAt, now),
    ]);
  } catch (cause) {
    const mensaje = cause instanceof Error ? cause.message : String(cause);
    if (mensaje.includes('UNIQUE')) {
      return json({ ok: true, duplicate: true }, 200);
    }
    console.error('atlos_batch_failed', cause);
    return fail(request, env, 500, 'internal_error', 'Internal error');
  }

  return json({ ok: true, order_id: order.id, expires_at: expiresAt }, 200);
}

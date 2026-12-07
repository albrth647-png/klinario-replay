import type { Auth } from './auth.ts';
import type { Env } from './env.ts';
import { cors, fail, json, nowSeconds, readJson } from './http.ts';

const DEFAULT_API_BASE = 'https://api.atlos.io/gateway/rest/';

type PlanRow = {
  id: string;
  dias: number;
  centavos: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function esUrlAtlos(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'atlos.io' || url.hostname === 'www.atlos.io')
    );
  } catch {
    return false;
  }
}

export async function createCheckout(
  request: Request,
  env: Env,
  auth: Auth,
): Promise<Response> {
  const body = await readJson(request);
  const planIdRaw = body?.['planId'] ?? body?.['plan_id'];

  if (typeof planIdRaw !== 'string' || planIdRaw.length === 0) {
    return fail(request, env, 400, 'invalid_request', 'planId is required');
  }

  const plan = await env.DB.prepare('SELECT id, dias, centavos FROM plans WHERE id = ?')
    .bind(planIdRaw)
    .first<PlanRow>();

  if (plan === null) {
    return fail(request, env, 400, 'invalid_plan', 'Unknown plan');
  }

  if (env.ATLOS_MERCHANT_ID === undefined || env.ATLOS_API_SECRET === undefined) {
    return fail(request, env, 500, 'server_misconfigured', 'Server misconfigured');
  }

  const refRaw = body?.['ref'];
  const ref =
    typeof refRaw === 'string' && refRaw.trim() !== '' ? refRaw.trim().slice(0, 64) : null;

  const orderId = crypto.randomUUID();
  const now = nowSeconds();

  await env.DB.prepare(
    `INSERT INTO orders
      (id, user_id, plan_id, atlos_order_id, atlos_transaction_id, amount_centavos, status, ref, created_at, paid_at)
     VALUES (?, ?, ?, ?, NULL, ?, 'pending', ?, ?, NULL)`,
  )
    .bind(orderId, auth.userId, plan.id, orderId, plan.centavos, ref, now)
    .run();

  const invoice: Record<string, unknown> = {
    MerchantId: env.ATLOS_MERCHANT_ID,
    OrderId: orderId,
    OrderAmount: plan.centavos / 100,
    OrderCurrency: 'USD',
    Memo: `Klinario Replay - ${plan.id}`,
    TimeExpire: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };

  if (env.ATLOS_POSTBACK_URL !== undefined) {
    invoice['PostbackUrl'] = env.ATLOS_POSTBACK_URL;
  }

  let response: Response;
  try {
    response = await fetch(new URL('Invoice/Create', env.ATLOS_API_BASE ?? DEFAULT_API_BASE), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ApiSecret: env.ATLOS_API_SECRET,
      },
      body: JSON.stringify(invoice),
    });
  } catch (cause) {
    console.error('atlos_invoice_network', cause);
    return fail(request, env, 502, 'atlos_error', 'Payment provider error');
  }

  const rawText = await response.text();
  console.error('atlos_invoice_status', response.status);
  console.error('atlos_invoice_body', rawText.slice(0, 500));

  if (!response.ok) {
    return fail(request, env, 502, 'atlos_error', 'Payment provider error');
  }
  let data: unknown;
  try {
    data = JSON.parse(rawText);
  } catch {
    return fail(request, env, 502, 'atlos_error', 'Payment provider error');
  }

  const paymentLink = isRecord(data) ? data['PaymentLink'] : undefined;
  if (typeof paymentLink !== 'string' || !esUrlAtlos(paymentLink)) {
    console.error('atlos_invoice_invalid_link');
    return fail(request, env, 502, 'atlos_error', 'Payment provider error');
  }

  return json(
    {
      data: {
        order_id: orderId,
        payment_url: paymentLink,
        amount_centavos: plan.centavos,
        currency: 'USD',
      },
    },
    201,
    cors(request, env),
  );
}

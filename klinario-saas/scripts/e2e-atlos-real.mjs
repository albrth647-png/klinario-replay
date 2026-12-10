// E2E contra el ATLOS real. Requiere:
//   ATLOS_MERCHANT_ID y ATLOS_API_SECRET en el entorno.
// Crea UNA factura real de $9.99 (la cancela al final) y simula el postback
// firmado con el secreto real.
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.ts';
import { runScheduled } from '../src/cron.ts';

const MID = process.env.ATLOS_MERCHANT_ID;
const SECRET = process.env.ATLOS_API_SECRET;
if (!MID || !SECRET) {
  console.error('Faltan ATLOS_MERCHANT_ID / ATLOS_API_SECRET en el entorno.');
  process.exit(2);
}

const raiz = new URL('..', import.meta.url);
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('schema.sql', raiz), 'utf8'));
db.exec(readFileSync(new URL('seed.sql', raiz), 'utf8'));

const d1 = {
  prepare(sql) {
    let args = [];
    const api = {
      bind(...next) {
        args = next;
        return api;
      },
      async first() {
        return db.prepare(sql).get(...args) ?? null;
      },
      async all() {
        return { results: db.prepare(sql).all(...args) };
      },
      async run() {
        const r = db.prepare(sql).run(...args);
        return { meta: { changes: Number(r.changes) } };
      },
    };
    return api;
  },
  async batch(statements) {
    db.exec('BEGIN');
    try {
      const out = [];
      for (const s of statements) out.push(await s.run());
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  },
};

const kv = new Map();
const { privateKey } = generateKeyPairSync('ed25519');
const env = {
  DB: d1,
  CHALLENGES: {
    async get(k) { return kv.get(k) ?? null; },
    async put(k, v) { kv.set(k, v); },
    async delete(k) { kv.delete(k); },
  },
  ENVIRONMENT: 'e2e',
  AUTH_SECRET: 'e2e-secret-con-mas-de-32-caracteres-para-hmac',
  ENTITLEMENT_PRIVATE_KEY: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  ATLOS_MERCHANT_ID: MID,
  ATLOS_API_SECRET: SECRET,
  ATLOS_POSTBACK_URL: 'https://klinario-saas.yurislay9.workers.dev/webhook/atlos',
};

let pasadas = 0;
const fallos = [];
function check(cond, nombre, detalle = '') {
  if (cond) {
    pasadas += 1;
    console.log(`ok ${pasadas} - ${nombre}`);
  } else {
    fallos.push(nombre);
    console.log(`NO OK - ${nombre}${detalle ? ` :: ${detalle}` : ''}`);
  }
}
function req(path, { method = 'GET', body, token, raw, signature } = {}) {
  const headers = {};
  let payload;
  if (token) headers.authorization = `Bearer ${token}`;
  if (raw !== undefined) {
    headers['content-type'] = 'application/json';
    if (signature) headers.signature = signature;
    payload = raw;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  return new Request(`http://local${path}`, { method, headers, body: payload });
}
const json = async (r) => r.json();

async function atlos(metodo, cuerpo) {
  const r = await fetch(`https://api.atlos.io/gateway/rest/${metodo}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ApiSecret: SECRET },
    body: JSON.stringify(cuerpo),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

// ---------- 1. salud y sesión real ----------
const salud = await worker.fetch(req('/api/health'), env);
check(salud.status === 200, 'health responde 200');

const device = await worker.fetch(req('/api/auth/device', { method: 'POST', body: {} }), env);
const sesion = (await json(device)).data;
check(device.status === 201 && typeof sesion.access_token === 'string', 'device crea sesión');

// ---------- 2. checkout contra ATLOS real ----------
const checkout = await worker.fetch(
  req('/api/checkout', { method: 'POST', body: { planId: '1m' }, token: sesion.access_token }),
  env,
);
const checkoutData = (await json(checkout)).data;
check(checkout.status === 201, 'checkout responde 201', `status=${checkout.status}`);
const link = checkoutData?.payment_url ?? '';
check(/^https:\/\/atlos\.io\/payment\/[A-Za-z0-9]+$/.test(link), 'payment_url es de atlos.io', link);

const invoiceId = link.split('/').pop();
const orden = db.prepare('SELECT status, amount_centavos, atlos_order_id FROM orders WHERE id = ?')
  .get(checkoutData.order_id);
check(orden?.status === 'pending' && orden.amount_centavos === 999, 'orden local pending por 999 centavos');

// ---------- 3. la factura existe en ATLOS de verdad ----------
const factura = await atlos('Invoice/Get', { MerchantId: MID, InvoiceId: invoiceId });
check(factura.status === 200, 'Invoice/Get encuentra la factura', JSON.stringify(factura.body).slice(0, 200));
const inv = factura.body ?? {};
check(inv.OrderId === checkoutData.order_id, 'OrderId coincide en ATLOS', `${inv.OrderId}`);
check(Number(inv.AmountTotal) === 9.99, 'monto coincide en ATLOS', `${inv.AmountTotal}`);
check(inv.OrderCurrency === 'USD', 'moneda USD en ATLOS', `${inv.OrderCurrency}`);

const pagina = await fetch(link, { redirect: 'follow' });
check(pagina.status === 200, 'la página de pago carga', `status=${pagina.status}`);

// ---------- 4. webhook firmado con el secreto REAL ----------
function postback(extra = {}) {
  return {
    TransactionId: `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    SubscriptionId: null,
    MerchantId: MID,
    OrderId: checkoutData.order_id,
    Amount: 9.99,
    Fee: '0.10',
    Asset: 'USDC',
    Blockchain: 'ETH',
    OrderAmount: 9.99,
    OrderCurrency: 'USD',
    PaidAmount: 9.99,
    Status: 100,
    ...extra,
  };
}

const pb = postback();
const raw = JSON.stringify(pb);
const firma = createHmac('sha256', SECRET).update(raw).digest('base64');

const malFirma = await worker.fetch(
  req('/webhook/atlos', { method: 'POST', raw, signature: 'ZmlybWEtZmFsc2E=' }),
  env,
);
check(malFirma.status === 401, 'firma inválida rechazada con 401', `status=${malFirma.status}`);

const webhook = await worker.fetch(req('/webhook/atlos', { method: 'POST', raw, signature: firma }), env);
const webhookData = await json(webhook);
check(webhook.status === 200 && webhookData.ok === true, 'webhook válido responde ok');

const pagada = db.prepare('SELECT status, atlos_transaction_id FROM orders WHERE id = ?')
  .get(checkoutData.order_id);
check(pagada.status === 'paid', 'la orden queda paid');
check(pagada.atlos_transaction_id === pb.TransactionId, 'guarda el TransactionId real');

const ent = db.prepare('SELECT status, plan_id, expires_at FROM entitlements WHERE user_id = ?')
  .get(sesion.user_id);
const dias = (ent.expires_at - Math.floor(Date.now() / 1000)) / 86400;
check(ent.status === 'active' && ent.plan_id === '1m', 'entitlement activo en plan 1m');
check(dias > 29.9 && dias <= 30.1, 'extiende 30 días', `dias=${dias.toFixed(2)}`);

// ---------- 5. idempotencia y casos negativos ----------
const replay = await worker.fetch(req('/webhook/atlos', { method: 'POST', raw, signature: firma }), env);
const replayData = await json(replay);
check(replay.status === 200 && replayData.duplicate === true, 'replay es duplicado');
const ent2 = db.prepare('SELECT expires_at FROM entitlements WHERE user_id = ?').get(sesion.user_id);
check(ent2.expires_at === ent.expires_at, 'el duplicado no extiende otra vez');

// orden sintética para los negativos (sin factura en ATLOS)
const otraId = 'e2e-otra-orden';
db.prepare(
  `INSERT INTO orders (id, user_id, plan_id, atlos_order_id, atlos_transaction_id, amount_centavos, status, ref, created_at, paid_at)
   VALUES (?, ?, '1m', ?, NULL, 999, 'pending', NULL, ?, NULL)`,
).run(otraId, sesion.user_id, otraId, Math.floor(Date.now() / 1000));

const pbMonto = { ...postback({ OrderId: otraId }), OrderAmount: 0.01 };
const rawMonto = JSON.stringify(pbMonto);
const rMonto = await worker.fetch(
  req('/webhook/atlos', {
    method: 'POST', raw: rawMonto,
    signature: createHmac('sha256', SECRET).update(rawMonto).digest('base64'),
  }),
  env,
);
check((await json(rMonto)).ignored === 'amount_mismatch', 'monto distinto se ignora');
check(db.prepare('SELECT status FROM orders WHERE id = ?').get(otraId).status === 'pending', 'monto distinto no marca paid');

const pbMerchant = { ...postback({ OrderId: otraId }), MerchantId: 'OTROMERCHANT' };
const rawMerchant = JSON.stringify(pbMerchant);
const rMerchant = await worker.fetch(
  req('/webhook/atlos', {
    method: 'POST', raw: rawMerchant,
    signature: createHmac('sha256', SECRET).update(rawMerchant).digest('base64'),
  }),
  env,
);
check((await json(rMerchant)).ignored === 'merchant', 'merchant distinto se ignora');

const pbStatus = { ...postback({ OrderId: otraId }), Status: 50 };
const rawStatus = JSON.stringify(pbStatus);
const rStatus = await worker.fetch(
  req('/webhook/atlos', {
    method: 'POST', raw: rawStatus,
    signature: createHmac('sha256', SECRET).update(rawStatus).digest('base64'),
  }),
  env,
);
check((await json(rStatus)).ignored === 'status', 'status != 100 se ignora');

// ---------- 6. cron real contra ATLOS ----------
const ahora = Math.floor(Date.now() / 1000);
db.prepare('INSERT INTO users (id, email, trial_ends_at, created_at) VALUES (?, NULL, NULL, ?)')
  .run('usuario-vencido', ahora - 100);
db.prepare(
  `INSERT INTO entitlements (user_id, plan_id, status, starts_at, expires_at, updated_at)
   VALUES (?, '1m', 'active', ?, ?, ?)`,
).run('usuario-vencido', ahora - 100, ahora - 10, ahora - 100);

try {
  await runScheduled(env);
  check(true, 'runScheduled termina sin excepción contra ATLOS real');
} catch (e) {
  check(false, 'runScheduled termina sin excepción contra ATLOS real', String(e));
}
const vencido = db.prepare("SELECT status FROM entitlements WHERE user_id = 'usuario-vencido'").get();
check(vencido.status === 'expired', 'cron expira entitlements vencidos');

// ---------- 7. limpieza: cancelar la factura real ----------
const cancel = await atlos('Invoice/Cancel', { MerchantId: MID, InvoiceId: invoiceId });
check(cancel.status === 200, 'factura de prueba cancelada en ATLOS', JSON.stringify(cancel.body).slice(0, 160));

console.log(`\n${pasadas} comprobaciones pasaron, ${fallos.length} fallaron.`);
if (fallos.length > 0) {
  console.log('Fallos:', fallos.join(' | '));
  process.exit(1);
}

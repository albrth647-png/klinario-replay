import assert from 'node:assert/strict';
import { createHash, createHmac, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { importSPKI, jwtVerify } from 'jose';
import worker from '../src/index.ts';

const raiz = new URL('..', import.meta.url);
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('schema.sql', raiz), 'utf8'));
db.exec(readFileSync(new URL('seed.sql', raiz), 'utf8'));

function d1Adapter(database) {
  return {
    prepare(sql) {
      let args = [];
      const api = {
        bind(...next) {
          args = next;
          return api;
        },
        async first() {
          return database.prepare(sql).get(...args) ?? null;
        },
        async all() {
          return { results: database.prepare(sql).all(...args) };
        },
        async run() {
          const result = database.prepare(sql).run(...args);
          return { meta: { changes: Number(result.changes) } };
        },
      };
      return api;
    },
    async batch(statements) {
      database.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        database.exec('COMMIT');
        return results;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const privatePkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
const publicSpki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

const atlosRecibido = [];
const atlosServer = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => {
    raw += chunk;
  });
  req.on('end', () => {
    atlosRecibido.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: JSON.parse(raw),
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ Id: 'inv_test', PaymentLink: 'https://atlos.io/payment/inv_test' }));
  });
});
await new Promise((resolve) => atlosServer.listen(0, '127.0.0.1', resolve));
const direccion = atlosServer.address();
const puertoAtlos = typeof direccion === 'object' && direccion !== null ? direccion.port : 0;

const kv = new Map();
const env = {
  DB: d1Adapter(db),
  CHALLENGES: {
    async get(key) {
      return kv.get(key) ?? null;
    },
    async put(key, value) {
      kv.set(key, value);
    },
    async delete(key) {
      kv.delete(key);
    },
  },
  ENVIRONMENT: 'test',
  AUTH_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres',
  ENTITLEMENT_PRIVATE_KEY: privatePkcs8,
  ATLOS_MERCHANT_ID: 'merchant_test',
  ATLOS_API_SECRET: 'atlos_test_secret',
  ATLOS_POSTBACK_URL: 'https://example.test/webhook/atlos',
  ATLOS_API_BASE: `http://127.0.0.1:${puertoAtlos}/`,
};

function request(path, options = {}) {
  const headers = {};
  let payload;

  if (options.ip !== undefined) headers['cf-connecting-ip'] = options.ip;
  if (options.token !== undefined) headers.authorization = `Bearer ${options.token}`;

  if (options.raw !== undefined) {
    headers['content-type'] = 'application/json';
    if (options.signature !== undefined) headers.signature = options.signature;
    payload = options.raw;
  } else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(options.body);
  }

  return new Request(`http://local${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: payload,
  });
}

async function body(response) {
  return await response.json();
}

let pruebas = 0;
function check(condition, message) {
  assert.ok(condition, message);
  pruebas += 1;
  console.log(`ok ${pruebas} - ${message}`);
}

const salud = await worker.fetch(request('/api/health'), env);
check(salud.status === 200, 'health responde 200');

const planes = await worker.fetch(request('/api/plans'), env);
const listaPlanes = (await body(planes)).data;
check(planes.status === 200 && listaPlanes.length === 3, 'plans devuelve los 3 planes');
check(
  listaPlanes.map((p) => p.id).join(',') === 'pulso,precision,arsenal',
  'plans ordenados por precio: pulso, precision, arsenal',
);
check(
  listaPlanes.map((p) => p.centavos).join(',') === '999,1999,2999' &&
    listaPlanes.every((p) => p.dias === 30),
  'precios 999/1999/2999 y 30 dias cada plan',
);

const sinToken = await worker.fetch(request('/api/entitlement'), env);
check(sinToken.status === 401, 'entitlement exige Bearer');

const dispositivo = await worker.fetch(request('/api/auth/device', { method: 'POST', body: {} }), env);
const sesion = (await body(dispositivo)).data;
check(dispositivo.status === 201, 'device crea la cuenta');
check(typeof sesion.access_token === 'string', 'device devuelve access token');
check(typeof sesion.refresh_token === 'string', 'device devuelve refresh token');

const usuarioCreado = db
  .prepare('SELECT id, email, created_at FROM users WHERE id = ?')
  .get(sesion.user_id);
check(usuarioCreado.id === sesion.user_id, 'device crea el usuario sin trial');

const opcionesRegistro = await worker.fetch(
  request('/api/auth/passkey/register/options', {
    method: 'POST',
    body: {},
    token: sesion.access_token,
  }),
  env,
);
const datosRegistro = (await body(opcionesRegistro)).data;
check(opcionesRegistro.status === 200, 'passkey register options responde 200');
check(
  typeof datosRegistro.options?.challenge === 'string',
  'passkey register options devuelve challenge',
);
check(datosRegistro.user_id === sesion.user_id, 'passkey register options usa el usuario autenticado');

const verifyRegistroInvalido = await worker.fetch(
  request('/api/auth/passkey/register/verify', {
    method: 'POST',
    body: { user_id: sesion.user_id, response: { id: 'x' } },
    token: sesion.access_token,
  }),
  env,
);
check(verifyRegistroInvalido.status === 400, 'passkey register verify rechaza payload inválido');

const opcionesLogin = await worker.fetch(
  request('/api/auth/passkey/login/options', { method: 'POST', body: {} }),
  env,
);
const datosLogin = (await body(opcionesLogin)).data;
check(opcionesLogin.status === 200, 'passkey login options responde 200');
check(
  typeof datosLogin.challenge_id === 'string',
  'passkey login options devuelve challenge_id',
);

const verifyLoginInvalido = await worker.fetch(
  request('/api/auth/passkey/login/verify', {
    method: 'POST',
    body: { challenge_id: datosLogin.challenge_id, response: {} },
  }),
  env,
);
check(verifyLoginInvalido.status === 400, 'passkey login verify rechaza payload inválido');

const recoveryInvalido = await worker.fetch(
  request('/api/auth/passkey/recovery/verify', {
    method: 'POST',
    body: { user_id: sesion.user_id, code: 'XXXX-XXXX-XX' },
  }),
  env,
);
check(recoveryInvalido.status === 401, 'recovery verify rechaza código inválido');

const otpSolicitud = await worker.fetch(
  request('/api/auth/otp/request', { method: 'POST', body: { email: 'prueba@example.com' } }),
  env,
);
check(otpSolicitud.status === 200, 'otp request responde 200');

const otpInvalido = await worker.fetch(
  request('/api/auth/otp/verify', {
    method: 'POST',
    body: { email: 'prueba@example.com', code: '000000' },
  }),
  env,
);
check(otpInvalido.status === 401, 'otp verify rechaza código inválido');

// --- Migración: cuenta de dispositivo → cuenta con email ---
const migracionDispositivo = await worker.fetch(
  request('/api/auth/device', { method: 'POST', body: {}, ip: '203.0.113.20' }),
  env,
);
const sesionMigracion = (await body(migracionDispositivo)).data;
check(migracionDispositivo.status === 201, 'device crea cuenta para migración');

const otpMigracion = await worker.fetch(
  request('/api/auth/otp/request', {
    method: 'POST',
    body: { email: 'migracion@example.com' },
    token: sesionMigracion.access_token,
  }),
  env,
);
check(otpMigracion.status === 200, 'otp request autenticado vincula email');

const usuarioMigrado = db
  .prepare('SELECT email FROM users WHERE id = ?')
  .get(sesionMigracion.user_id);
check(
  usuarioMigrado.email === 'migracion@example.com',
  'el email se vincula a la cuenta de dispositivo',
);

// Verificar que el email no se puede usar por otro usuario.
const emailTomado = await worker.fetch(
  request('/api/auth/otp/request', {
    method: 'POST',
    body: { email: 'migracion@example.com' },
  }),
  env,
);
check(emailTomado.status === 200, 'otp request anónimo con email existente es OK (mismo usuario)');

const otraCuenta = await worker.fetch(
  request('/api/auth/device', { method: 'POST', body: {}, ip: '203.0.113.21' }),
  env,
);
const sesionOtra = (await body(otraCuenta)).data;
const emailDuplicado = await worker.fetch(
  request('/api/auth/otp/request', {
    method: 'POST',
    body: { email: 'migracion@example.com' },
    token: sesionOtra.access_token,
  }),
  env,
);
check(emailDuplicado.status === 409, 'otp request rechaza email ya usado por otro usuario');

const opcionesRegistroAnonimo = await worker.fetch(
  request('/api/auth/passkey/register/options', { method: 'POST', body: {} }),
  env,
);
const datosRegistroAnonimo = (await body(opcionesRegistroAnonimo)).data;
check(opcionesRegistroAnonimo.status === 200, 'passkey register options anónimo crea usuario');
check(
  typeof datosRegistroAnonimo.user_id === 'string' &&
    datosRegistroAnonimo.is_new === true,
  'passkey register options anónimo marca is_new',
);

const sinDerecho = await worker.fetch(
  request('/api/entitlement', { token: sesion.access_token }),
  env,
);
const estadoVacio = (await body(sinDerecho)).data;
check(estadoVacio.status === 'none', 'cuenta nueva arranca sin pago (Esencial)');
check(estadoVacio.plan === 'esencial', 'cuenta nueva es plan Esencial');
check(
  estadoVacio.features.join(',') === 'replay,journal,import',
  'Esencial incluye replay, journal e import (sin export ni coach)',
);
check(typeof estadoVacio.token === 'string', 'Esencial devuelve entitlement firmado');

const ahora = Math.floor(Date.now() / 1000);
db.prepare(
  'INSERT INTO entitlements (user_id, plan_id, status, starts_at, expires_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
).run(sesion.user_id, 'pulso', 'active', ahora, ahora + 30 * 86400, ahora);

const conDerecho = await worker.fetch(
  request('/api/entitlement', { token: sesion.access_token }),
  env,
);
const activo = (await body(conDerecho)).data;
check(activo.status === 'active', 'con compra el estado es active');
check(activo.plan === 'pulso', 'el plan es pulso');
check(
  activo.features.join(',') === 'replay,journal,import,export',
  'Pulso incluye export y no coach/script/mt5',
);
check(typeof activo.token === 'string', 'active devuelve entitlement firmado');

const lineasPublicas = publicSpki.match(/.{1,64}/g).join('\n');
const clavePublica = await importSPKI(
  `-----BEGIN PUBLIC KEY-----\n${lineasPublicas}\n-----END PUBLIC KEY-----`,
  'EdDSA',
);
const verificado = await jwtVerify(activo.token, clavePublica, { algorithms: ['EdDSA'] });
check(verificado.payload.sub === sesion.user_id, 'el entitlement está firmado para el usuario');
check(Array.isArray(verificado.payload.features), 'el entitlement incluye features');

const checkout = await worker.fetch(
  request('/api/checkout', {
    method: 'POST',
    body: { planId: 'pulso', ref: 'amigo' },
    token: sesion.access_token,
  }),
  env,
);
const checkoutData = (await body(checkout)).data;
check(checkout.status === 201, 'checkout crea la orden');
check(typeof checkoutData.order_id === 'string', 'checkout devuelve order_id');
check(
  checkoutData.payment_url === 'https://atlos.io/payment/inv_test',
  'checkout devuelve payment link',
);
check(atlosRecibido.length === 1, 'checkout llama a ATLOS una vez');

const invoice = atlosRecibido[0];
check(invoice.body.OrderId === checkoutData.order_id, 'la orden usa el mismo OrderId');
check(invoice.body.OrderAmount === 9.99, 'el monto se envía en USD');
check(invoice.body.OrderCurrency === 'USD', 'la moneda es USD');
check(invoice.headers.apisecret === 'atlos_test_secret', 'checkout autentica con ApiSecret');
check(
  invoice.body.PostbackUrl === 'https://example.test/webhook/atlos',
  'checkout envía postbackUrl',
);

const postback = {
  TransactionId: 'tx_test_1',
  SubscriptionId: null,
  MerchantId: 'merchant_test',
  OrderId: checkoutData.order_id,
  Amount: 9.99,
  Fee: '0.10',
  Asset: 'USDT',
  Blockchain: 'ETH',
  OrderAmount: 9.99,
  OrderCurrency: 'USD',
  PaidAmount: 9.99,
  Status: 100,
};
const rawPostback = JSON.stringify(postback);
const firma = createHmac('sha256', 'atlos_test_secret').update(rawPostback).digest('base64');

const webhook = await worker.fetch(
  request('/webhook/atlos', { method: 'POST', raw: rawPostback, signature: firma }),
  env,
);
check(webhook.status === 200, 'webhook acepta firma válida');
check((await body(webhook)).ok === true, 'webhook responde ok');

const ordenPagada = db
  .prepare('SELECT status, atlos_transaction_id FROM orders WHERE id = ?')
  .get(checkoutData.order_id);
check(ordenPagada.status === 'paid', 'la orden queda paid');
check(ordenPagada.atlos_transaction_id === 'tx_test_1', 'se guarda TransactionId');

const entitlementPagado = db
  .prepare('SELECT expires_at FROM entitlements WHERE user_id = ?')
  .get(sesion.user_id);
check(
  entitlementPagado.expires_at === ahora + 60 * 86400,
  'la renovacion suma 30 dias sobre el vencimiento vigente (no desde ahora)',
);

const duplicado = await worker.fetch(
  request('/webhook/atlos', { method: 'POST', raw: rawPostback, signature: firma }),
  env,
);
check(duplicado.status === 200, 'webhook duplicado responde 200');
check((await body(duplicado)).duplicate === true, 'webhook duplicado es idempotente');

const entitlementDuplicado = db
  .prepare('SELECT expires_at FROM entitlements WHERE user_id = ?')
  .get(sesion.user_id);
check(
  entitlementDuplicado.expires_at === entitlementPagado.expires_at,
  'el duplicado no extiende otra vez',
);

const firmaInvalida = await worker.fetch(
  request('/webhook/atlos', { method: 'POST', raw: rawPostback, signature: 'firma-invalida' }),
  env,
);
check(firmaInvalida.status === 401, 'webhook rechaza firma inválida');

const rawMontoMal = JSON.stringify({
  ...postback,
  TransactionId: 'tx_test_2',
  OrderAmount: 1,
});
const firmaMontoMal = createHmac('sha256', 'atlos_test_secret')
  .update(rawMontoMal)
  .digest('base64');
const montoMal = await worker.fetch(
  request('/webhook/atlos', {
    method: 'POST',
    raw: rawMontoMal,
    signature: firmaMontoMal,
  }),
  env,
);
check(montoMal.status === 200, 'monto incorrecto responde 200');
check((await body(montoMal)).ignored === 'amount_mismatch', 'monto incorrecto se ignora');

const rawOrdenDesconocida = JSON.stringify({
  ...postback,
  TransactionId: 'tx_test_3',
  OrderId: 'orden-inexistente',
});
const firmaOrdenDesconocida = createHmac('sha256', 'atlos_test_secret')
  .update(rawOrdenDesconocida)
  .digest('base64');
const ordenDesconocida = await worker.fetch(
  request('/webhook/atlos', {
    method: 'POST',
    raw: rawOrdenDesconocida,
    signature: firmaOrdenDesconocida,
  }),
  env,
);
check(ordenDesconocida.status === 200, 'orden desconocida responde 200');
check(
  (await body(ordenDesconocida)).ignored === 'unknown_order',
  'orden desconocida se ignora',
);

// Niveles por plan: misma cuenta, cambiando solo la fila de entitlement.
db.prepare("UPDATE entitlements SET plan_id = 'precision' WHERE user_id = ?").run(sesion.user_id);
const enPrecision = (await body(await worker.fetch(request('/api/entitlement', { token: sesion.access_token }), env))).data;
check(
  enPrecision.features.join(',') === 'replay,journal,import,export,coach',
  'Precision suma coach y no script/mt5',
);
db.prepare("UPDATE entitlements SET plan_id = 'arsenal' WHERE user_id = ?").run(sesion.user_id);
const enArsenal = (await body(await worker.fetch(request('/api/entitlement', { token: sesion.access_token }), env))).data;
check(
  enArsenal.features.join(',') === 'replay,journal,import,export,coach,script,mt5',
  'Arsenal suma script y mt5',
);
db.prepare("UPDATE entitlements SET plan_id = 'pulso' WHERE user_id = ?").run(sesion.user_id);
db.prepare('UPDATE entitlements SET expires_at = ? WHERE user_id = ?').run(ahora - 10, sesion.user_id);
const vencidoEsEsencial = (await body(await worker.fetch(request('/api/entitlement', { token: sesion.access_token }), env))).data;
check(
  vencidoEsEsencial.status === 'expired' && vencidoEsEsencial.plan === 'esencial' &&
    vencidoEsEsencial.features.join(',') === 'replay,journal,import',
  'al vencer vuelve a Esencial (no queda bloqueado)',
);

const refresco = await worker.fetch(
  request('/api/auth/refresh', { method: 'POST', body: { refresh_token: sesion.refresh_token } }),
  env,
);
const segunda = (await body(refresco)).data;
check(refresco.status === 200, 'refresh rota la sesión');

const reuso = await worker.fetch(
  request('/api/auth/refresh', { method: 'POST', body: { refresh_token: sesion.refresh_token } }),
  env,
);
check(reuso.status === 401, 'reusar el refresh viejo falla');

const revocada = await worker.fetch(
  request('/api/entitlement', { token: segunda.access_token }),
  env,
);
check(revocada.status === 401, 'el reuso revoca toda la familia de sesiones');

const otra = await worker.fetch(request('/api/auth/device', { method: 'POST', body: {} }), env);
const otraSesion = (await body(otra)).data;
const salida = await worker.fetch(
  request('/api/auth/logout', { method: 'POST', body: { refresh_token: otraSesion.refresh_token } }),
  env,
);
check(salida.status === 204, 'logout responde 204');

const trasSalir = await worker.fetch(
  request('/api/auth/refresh', { method: 'POST', body: { refresh_token: otraSesion.refresh_token } }),
  env,
);
check(trasSalir.status === 401, 'logout revoca el refresh');

// --- Handoff al navegador (Android y PC) ---
const paginaLogin = await worker.fetch(request('/login'), env);
check(paginaLogin.status === 200, 'login sirve la página');
check(
  (paginaLogin.headers.get('content-type') ?? '').includes('text/html'),
  'login devuelve HTML',
);

const handoffInvalido = await worker.fetch(
  request('/api/auth/handoff/start', { method: 'POST', body: { code_challenge: 'x' } }),
  env,
);
check(handoffInvalido.status === 400, 'handoff start valida code_challenge');

const verifier = 'v'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('hex');
const handoffInicio = await worker.fetch(
  request('/api/auth/handoff/start', { method: 'POST', body: { code_challenge: challenge } }),
  env,
);
const handoff = (await body(handoffInicio)).data;
check(handoffInicio.status === 201, 'handoff start crea device_code');
check(
  typeof handoff.login_url === 'string' && handoff.login_url.includes('/login?h='),
  'handoff devuelve login_url',
);

const handoffPendiente = await worker.fetch(
  request('/api/auth/handoff/poll', {
    method: 'POST',
    body: { device_code: handoff.device_code, code_verifier: verifier },
  }),
  env,
);
check((await body(handoffPendiente)).data.status === 'pending', 'handoff poll pendiente');

const handoffMalVerifier = await worker.fetch(
  request('/api/auth/handoff/poll', {
    method: 'POST',
    body: { device_code: handoff.device_code, code_verifier: 'w'.repeat(43) },
  }),
  env,
);
check(handoffMalVerifier.status === 401, 'handoff rechaza verifier incorrecto');

const handoffSinToken = await worker.fetch(
  request('/api/auth/handoff/approve', {
    method: 'POST',
    body: { device_code: handoff.device_code },
  }),
  env,
);
check(handoffSinToken.status === 401, 'handoff approve exige sesión');

const usuarioHandoff = await worker.fetch(
  request('/api/auth/device', { method: 'POST', body: {}, ip: '203.0.113.30' }),
  env,
);
const sesionHandoff = (await body(usuarioHandoff)).data;
const aprobado = await worker.fetch(
  request('/api/auth/handoff/approve', {
    method: 'POST',
    body: { device_code: handoff.device_code },
    token: sesionHandoff.access_token,
  }),
  env,
);
check(aprobado.status === 200, 'handoff approve autoriza');

const handoffListo = await worker.fetch(
  request('/api/auth/handoff/poll', {
    method: 'POST',
    body: { device_code: handoff.device_code, code_verifier: verifier },
    ip: '203.0.113.31',
  }),
  env,
);
const sesionHandoffFinal = (await body(handoffListo)).data;
check(
  handoffListo.status === 200 && sesionHandoffFinal.status === 'approved',
  'handoff poll entrega la sesión',
);
check(sesionHandoffFinal.user_id === sesionHandoff.user_id, 'handoff entrega el usuario que aprobó');
check(typeof sesionHandoffFinal.access_token === 'string', 'handoff entrega access token');

const handoffReusado = await worker.fetch(
  request('/api/auth/handoff/poll', {
    method: 'POST',
    body: { device_code: handoff.device_code, code_verifier: verifier },
  }),
  env,
);
check(handoffReusado.status === 410, 'handoff es de un solo uso');

for (let intento = 0; intento < 10; intento += 1) {
  const creada = await worker.fetch(
    request('/api/auth/device', { method: 'POST', body: {}, ip: '203.0.113.10' }),
    env,
  );
  check(creada.status === 201, `device permite la creación ${intento + 1} desde la IP del límite`);
}

const limitada = await worker.fetch(
  request('/api/auth/device', { method: 'POST', body: {}, ip: '203.0.113.10' }),
  env,
);
check(limitada.status === 429, 'device limita a 10 cuentas por IP y hora');

atlosServer.closeAllConnections();
await new Promise((resolve, reject) => {
  atlosServer.close((error) => (error ? reject(error) : resolve()));
});

console.log(`\n${pruebas} comprobaciones pasaron.`);

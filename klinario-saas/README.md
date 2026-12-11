# klinario-saas

Backend del modelo SaaS de Klinario Replay: Cloudflare Worker + D1 + KV.

**Estado:** fase 3. Incluye salud, planes, cuenta de dispositivo con sesiones
rotativas, `GET /api/entitlement` firmado con Ed25519 (sin trial: la cuenta
nueva nace en **Esencial**, gratis permanente, y al vencer un pago vuelve a
él),
checkout con `Invoice/Create` de ATLOS, webhook firmado e idempotente, passkeys
(registro/login/recuperación), OTP por email con Resend (correo con marca y
`GET /api/auth/me` para leer el correo de la sesión), cron de expiración y
reconciliación con `Transaction/List`, y `/.well-known/assetlinks.json`.

El login de la app es **email-first**: el primer código crea la cuenta (en
Esencial gratis) y los siguientes inician sesión. CORS acepta el origen de `ALLOWED_ORIGIN`
además de `localhost`, `127.0.0.1` y el WebView de Capacitor.

Incluye **handoff de login al navegador** (`/login?h=...` + device code con
PKCE), para que Android y PC usen passkeys en el navegador del sistema sin
plugins nativos ni deep links.

## Requisitos

- Node 22+
- Cuenta de Cloudflare. Workers y D1 en plan free no piden tarjeta ni teléfono;
  solo hay que verificar el email.

## Puesta en marcha

```bash
npm install
npx wrangler login
npx wrangler d1 create klinario-db
npx wrangler kv namespace create CHALLENGES
```

Copia el `database_id` y el `id` de KV que devuelven esos comandos en
`wrangler.toml`, en los placeholders marcados.

## Secretos locales

Genera el secreto de sesión y el par Ed25519:

```bash
npm run keys
```

Copia `AUTH_SECRET` y `ENTITLEMENT_PRIVATE_KEY` en `.dev.vars` (ignorado por
git). La clave pública que imprime el comando se embebe en la app para verificar
el entitlement offline. En producción se configuran como secretos de Wrangler,
no en `.dev.vars`.

Para ATLOS copia también `ATLOS_MERCHANT_ID`, `ATLOS_API_SECRET` y
`ATLOS_POSTBACK_URL` en `.dev.vars`. El postback debe apuntar a
`https://<tu-worker>/webhook/atlos`.

## Datos

```bash
npm run db:local    # crea tablas y siembra planes en D1 local
npm run db:remote   # aplica lo mismo en la D1 remota
```

El Worker es el mismo en local y en Cloudflare; lo que cambia es el entorno.
`wrangler dev` usa Miniflare y una D1 local; `wrangler deploy` publica el Worker
y usa la D1 remota. Los datos locales **no** se suben solos: el esquema y el seed
hay que aplicarlos también en remoto antes de desplegar.

Recordatorio de límites del plan free de D1: 5 M filas leídas/día, 100 000
escritas/día, 5 GB y 10 bases. Desde el 1 de septiembre de 2026 los límites se
aplican: al excederse, las queries fallan hasta medianoche UTC.

## Desarrollo local

```bash
npm run dev
curl http://127.0.0.1:8787/api/health
curl http://127.0.0.1:8787/api/plans
```

## Endpoints

| Método | Ruta | Respuesta |
|---|---|---|
| `POST` | `/api/auth/device` | Crea una cuenta de dispositivo y devuelve `access_token`, `refresh_token` y `user_id` |
| `POST` | `/api/auth/refresh` | Rota el refresh token; detecta reuso y revoca la familia |
| `POST` | `/api/auth/logout` | Revoca la familia de sesiones; responde `204` |
| `GET` | `/api/entitlement` | Requiere `Authorization: Bearer`; devuelve estado, plan, features y token EdDSA |
| `POST` | `/api/checkout` | Requiere Bearer; crea la orden y devuelve el `payment_url` de ATLOS |
| `POST` | `/webhook/atlos` | Verifica `Signature`, aplica idempotencia y activa el entitlement |
| `POST` | `/api/auth/passkey/register/options` | Opciones WebAuthn de registro; con Bearer vincula a la cuenta existente |
| `POST` | `/api/auth/passkey/register/verify` | Crea la credencial y devuelve tokens + códigos de recuperación |
| `POST` | `/api/auth/passkey/login/options` | Challenge de login con passkey |
| `POST` | `/api/auth/passkey/login/verify` | Verifica la assertion y devuelve tokens |
| `POST` | `/api/auth/passkey/recovery/verify` | Canjea un código de recuperación de un solo uso |
| `POST` | `/api/auth/otp/request` | Envía OTP por email (Resend); con Bearer migra la cuenta de dispositivo |
| `POST` | `/api/auth/otp/verify` | Verifica el OTP y devuelve tokens + `email` |
| `GET` | `/api/auth/me` | Requiere Bearer; devuelve `user_id`, `email` y `created_at` |
| `GET` | `/login?h=<device_code>` | Página de acceso para el handoff (OTP o passkey) |
| `POST` | `/api/auth/handoff/start` | Crea el device code y devuelve `login_url` |
| `POST` | `/api/auth/handoff/approve` | Requiere Bearer del navegador; autoriza el device code |
| `POST` | `/api/auth/handoff/poll` | Consulta el estado con el `code_verifier`; entrega tokens al aprobar |
| `GET` | `/.well-known/assetlinks.json` | Digital Asset Links para passkeys Android |
| `GET` | `/api/plans` | `{ data: [{ id, dias, centavos }] }` — Pulso 9,99 $, Precisión 19,99 $ y Arsenal 29,99 $, 30 días cada uno, ordenados por precio |
| `GET` | `/api/health` | `{ ok, service, version, environment }` |

La cuenta de dispositivo es provisional: sirve para probar el flujo antes de
añadir passkeys y recuperación por email. El access token dura 15 minutos; el
refresh, 60 días y se rota en cada uso. Los tokens se guardan hasheados con
SHA-256, nunca en claro. `/api/auth/device` está limitado a 10 cuentas por IP y
hora usando el KV `CHALLENGES`.

Los errores usan `{ error: { code, message } }` y códigos HTTP reales. Si
Resend no está configurado en producción, `otp/request` devuelve `503
email_not_configured`; si está configurado pero el envío falla, `502
email_delivery_failed` (nunca un `ok:true` silencioso).

## Pruebas

```bash
npm test
```

El smoke test usa `node:sqlite` para simular D1 y un servidor HTTP local para
simular ATLOS. Prueba salud, planes, cuenta, entitlement, firma EdDSA, rotación,
reuso, logout, checkout, webhook, idempotencia, monto incorrecto, orden
desconocida y el handoff completo (creación, verifier, aprobación y un solo
uso). No necesita `wrangler dev`.

## Despliegue

```bash
npm run typecheck
npm test
npx wrangler secret put AUTH_SECRET
npx wrangler secret put ENTITLEMENT_PRIVATE_KEY
npx wrangler secret put ATLOS_MERCHANT_ID
npx wrangler secret put ATLOS_API_SECRET
npx wrangler secret put ATLOS_POSTBACK_URL
npm run deploy
```

Wrangler publica en `https://klinario-saas.<subdominio>.workers.dev`.

## Siguiente

1. Configurar el fingerprint Android (`ANDROID_SHA256_FINGERPRINT`) para `assetlinks.json`.
2. Recordatorios de vencimiento por email (7/3/1 días).
3. Vesting de referidos (30 días) y snapshot firmado.
4. Passkeys nativas en Android: el handoff al navegador ya las cubre en Android y PC; un plugin nativo exigiría subir a Capacitor 8 y configurar el fingerprint.

## Secretos

| Secreto | Uso |
|---|---|
| `AUTH_SECRET` | Firma HS256 de los access tokens; mínimo 32 caracteres |
| `ENTITLEMENT_PRIVATE_KEY` | Clave privada Ed25519 (PKCS8 base64) para firmar entitlements |
| `ATLOS_MERCHANT_ID` | Merchant ID de ATLOS |
| `ATLOS_API_SECRET` | Secreto de API de ATLOS; también verifica la firma del postback |
| `ATLOS_POSTBACK_URL` | URL pública `https://<worker>/webhook/atlos` |

```bash
npx wrangler secret put AUTH_SECRET
npx wrangler secret put ENTITLEMENT_PRIVATE_KEY
npx wrangler secret put ATLOS_MERCHANT_ID
npx wrangler secret put ATLOS_API_SECRET
npx wrangler secret put ATLOS_POSTBACK_URL
```

Nunca en `wrangler.toml` ni en el repositorio.

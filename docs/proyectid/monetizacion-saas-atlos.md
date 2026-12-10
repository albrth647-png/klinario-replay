# Monetización SaaS para klinario-replay — ATLOS (USDT, sin KYC)

> Documento de investigación y arquitectura. Revisado el 6 de diciembre de 2026.
> Proyecto objetivo: `klinario-replay` (Android, APK directo, TypeScript + Vite + Capacitor).
> Pasarela principal: **ATLOS** (USDT, no-KYC, non-custodial, **1 % de comisión**).
> Distribución: **APK directo, sin Google Play**.
>
> Este documento reemplaza la versión anterior. Los datos de ATLOS están
> verificados contra la documentación oficial; los del código, contra el árbol
> actual de `klinario-replay`.

---

## 1. Resumen ejecutivo

- **Pasarela principal:** ATLOS. No exige KYC, es non-custodial (los fondos van
  directo a la wallet del comercio), cobra **1 % por transacción** —no 0 %— y
  permite webhooks firmados, suscripciones recurrentes y consulta de
  transacciones por API.
- **Modelo:** freemium con prueba de 7 días y cuatro planes aprobados en el
  código: 1, 3, 6 y 12 meses (9,99 / 25,47 / 44,96 / 77,92 USDT).
- **Arquitectura:** Cloudflare Worker + D1 + KV + Cron Triggers. El pago entra
  por webhook firmado y se reconcilia por API; el acceso se calcula en el
  servidor y la app solo obedece un entitlement firmado.
- **Autenticación:** passkeys (WebAuthn) como credencial principal, refresh
  tokens opacos con rotación y detección de reuso, y recuperación por segundo
  passkey, códigos de un solo uso o email. La contraseña local y la frase BIP39
  actuales no son una base segura.
- **Offline-first:** la app sigue funcionando sin red. El entitlement se cachea
  como JWT firmado por el Worker y se verifica en el dispositivo; si caduca y no
  hay red, la app pasa a modo lectura. Nunca se abre por defecto.
- **Distribución:** APK directo. Sin Google Play, sin Play Billing y sin
  developer verification de Play. La actualización se resuelve con releases
  propios y aviso dentro de la app.
- **Ingreso realista año 1:** 500–2 000 USD/mes. Son benchmarks de terceros, no
  una promesa: dependen de adquisición y retención.

---

## 2. Contexto real del proyecto

- **Producto:** replay manual de mercados y diario de operaciones para Android,
  100 % local.
- **Stack:** TypeScript, Vite, Capacitor, IndexedDB, `@tradecanvas/chart`,
  `hash-wasm`, `jose`, `@noble/hashes`, `@scure/bip39`.
- **Estado de pruebas (6 dic 2026):** `npx vitest run` → **78 archivos, 880
  tests verdes**.
- **Sistema de licencias:** el emisor y verificador de `.lic` ya no existen como
  módulo propio. **`src/pago/` no existe.** Lo que queda es
  `src/shared/pago/` con primitivas que **sí se siguen usando**:
  `base64url.ts`, `canonical.ts`, `eip55.ts`, `pubkey.ts`, `plans.ts` y
  `types.ts` (este último todavía describe el token `.lic` y está pendiente de
  limpieza).
- **Consecuencia importante:** no hay que borrar `src/shared/pago/` en bloque.
  `snapshot-archivo.ts` importa `base64url.ts` y `pubkey.ts`, y `dinero.ts`
  importa `plans.ts`. Borrarlo rompe los referidos y la verificación de
  snapshots.
- **`README.md` está desactualizado:** sigue describiendo la compra de una
  licencia offline y su verificación on-chain. La corrección va en el mismo
  cambio que el resto del modelo SaaS.

---

## 3. ATLOS: lo que dice la documentación oficial

### 3.1 Datos verificados

| Dato | Valor real | Fuente |
|---|---|---|
| Comisión | **1 %** por transacción | <https://atlos.io/pricing> |
| Custodia | Non-custodial: el pago va a la wallet del comercio | <https://atlos.io/faq> |
| KYC | No para el comercio | <https://atlos.io/pricing> |
| Cabecera de firma del postback | **`Signature`** (no `X-Signature`) | <https://atlos.io/docs/postback/signature> |
| Algoritmo | HMAC-SHA256 del **cuerpo crudo**, codificado en **base64** | misma página |
| Idempotencia | **No hay cabecera de idempotencia**; se usa `TransactionId` | <https://atlos.io/docs/postback/fields> |
| Reconciliación | Obligatoria: no depender solo del postback | <https://atlos.io/docs/postback/url> |
| API REST | `https://api.atlos.io/gateway/rest/` | <https://atlos.io/docs/api/overview> |
| Autenticación de API | Cabecera **`ApiSecret`** | misma página |
| Suscripciones | Recurrencia `day`/`week`/`month`/`year` | <https://atlos.io/docs/subscriptions/basic> |
| Payouts | `POST Wallet/SendToken`, solo tokens ERC-20, sin custodia | <https://atlos.io/docs/payouts> |

### 3.2 La comisión del 1 % tiene matices

ATLOS cobra dentro de la transacción cuando puede. Si el pago es manual y no
puede tomar la comisión en ese momento, **acumula saldo pendiente** y lo cobra
en la siguiente transacción que sí lo permita. Por eso el `Fee` de un postback
puede ser mayor que el 1 % de ese pago. El desglose está en el panel de
comisiones del comercio.

Para el modelo de negocio esto significa:

- **No calcular ingresos netos como `Amount × 0,99` sin mirar `Fee`.**
- El precio del plan se define en USD y el usuario paga ese monto en el activo
  que elija; la comisión la cobra ATLOS aparte.
- La app no debe inferir el importe pagado a partir de lo que muestra el widget.

### 3.3 Campos del postback que importan

Ejemplo oficial:

```json
{
  "TransactionId": "rxoI1U24RCFUvS",
  "SubscriptionId": "agEnF4OrzEHP",
  "MerchantId": "8XOZ64KC9X",
  "OrderId": "123456",
  "Amount": 20.00,
  "Fee": "0.200000",
  "Blockchain": "ETH",
  "Asset": "USDC",
  "BlockchainHash": "0x677c...fdd8",
  "UserWallet": "0x22d4...e32b",
  "UserEmail": "name@email.com",
  "OrderAmount": 19.95,
  "OrderCurrency": "USD",
  "PaidAmount": 20.00,
  "TimeSent": "2024-06-02T02:17:04Z",
  "Status": 100
}
```

Uso correcto:

- `OrderId` es **el que enviamos nosotros** al crear la orden: sirve para
  encontrar la orden pendiente.
- `TransactionId` es la clave de idempotencia. Es único y se guarda en
  `orders.atlos_transaction_id` con índice único.
- `Status: 100` aparece en el ejemplo oficial como pago completado. **Validar la
  tabla de estados vigente antes de producción**; si hay duda, confirmar con
  `Transaction/List` en lugar de asumir.
- `Amount`, `Fee`, `PaidAmount` y `OrderAmount` pueden diferir. La orden se
  valida contra `OrderAmount` / `OrderCurrency` y contra el precio esperado.

### 3.4 Comparativa de pasarelas (referencia, no decisión)

| Pasarela | Comisión pública | KYC | Nota |
|---|---|---|---|
| **ATLOS** | **1 %** | No | Non-custodial, postback firmado, API de consulta |
| CryptAPI | 0,25–1 % | No | Multi-chain, API simple |
| Paymento | ~0,5 % | No estándar | Verificar condiciones |
| MercanPay | ~0,4 % | No | Enfocada a TRX/USDT TRC-20 |
| BTCPay Server | 0 % | No | Self-hosted: exige infraestructura propia |
| NOWPayments / BitPay / CoinPayments | Variable | Sí | Descartadas por KYC |
| CryptumPay | 1 % → 0,5 % | Sí en retiros | Descartada |

Las comisiones de terceros cambian sin aviso. Antes de contratar, confirmar en
la página de precios del proveedor. **ATLOS es la única verificada en este
documento.**

---

## 4. Precios de competidores (referencia)

| App | Precio público |
|---|---|
| TradeZella | 35–99 USD/mes |
| Tradervue | 29,95–49,95 USD/mes |
| Edgewonk | 35 USD/mes o 197 USD/año |
| TraderSync | 29,95–79,95 USD/mes |
| TradesViz | 14,99–29,99 USD/mes |
| FX Replay | 15–35 USD/mes |

**Posicionamiento:** por debajo del promedio del nicho, con prueba gratuita para
reducir fricción. Los planes actuales del código ya cumplen eso: el mensual de
9,99 USD es el más barato de la lista.

---

## 5. Ingresos esperados (benchmarks, no promesas)

- Mediana de earners del nicho: ~254 USD/mes.
- ~15 % supera 1 000 USD/mes.
- RevenueCat: mediana de app ~72 USD/mes; top 10 % ~2 574 USD/mes.

**Para klinario-replay:** 500–2 000 USD/mes en el año 1 es un escenario
razonable si hay adquisición constante; el techo de ~2 500 USD/mes exige
retención de suscripción, no solo picos de venta.

---

## 6. Modelo de monetización

### 6.1 Planes aprobados (los del código)

Estos son los valores reales de `src/shared/pago/plans.ts`. Cualquier documento
o precio que no coincida con esta tabla está mal.

| `PlanId` | Duración | Centavos | Precio | Ahorro vs. mensual |
|---|---|---|---|---|
| `1m` | 30 días | 999 | **9,99 USDT** | — |
| `3m` | 90 días | 2 547 | **25,47 USDT** | 15 % |
| `6m` | 180 días | 4 496 | **44,96 USDT** | 25 % |
| `12m` | 365 días | 7 792 | **77,92 USDT** | 35 % |

- Los precios van en **centavos enteros**. No usar `REAL` ni coma flotante para
  dinero.
- La conversión a unidades mínimas se hace con `BigInt`
  (`montoEsperado(plan, red)`).
- **Prueba de 7 días:** implementada. El registro (device, passkey y OTP)
  escribe `users.trial_ends_at = now + 7 días` y `GET /api/entitlement`
  devuelve `status: 'trial'` mientras esté vigente. El smoke test lo verifica
  (`cuenta nueva arranca en trial`) y en producción devuelve las 5 features con
  token firmado.

### 6.2 Renovación

1. **Recordatorio + pago manual (recomendado para empezar).** El cron avisa 7, 3
   y 1 días antes. El usuario paga desde el checkout de ATLOS. Menos
   complejidad y cero custodia.
2. **Suscripción recurrente de ATLOS.** Se pasa `recurrence` al widget
   (`RECURRENCE_MONTH` o `RECURRENCE_YEAR`). ATLOS puede **retirar fondos de la
   wallet del usuario automáticamente** para la suscripción, previa autorización
   en el checkout. No hay que construir un auto-debito EVM propio. Aun así,
   **cada cobro llega como un postback**: se trata como una orden nueva y se
   extiende el entitlement. No asumir que el cobro ocurrirá.
3. **Prepago manual.** El usuario paga períodos por adelantado. Es el más
   simple y no depende de autorizaciones de retiro.

**Regla:** el cron de expiración es la fuente de verdad. Si no llegó un pago
válido, el entitlement expira aunque la suscripción siga “activa” en ATLOS.

### 6.3 Distribución: APK directo, sin Google Play

- La app se distribuye como **APK firmado**, fuera de Google Play.
- **No se usa Play Billing.** El cobro es 100 % ATLOS dentro de un checkout web
  abierto desde la app (Custom Tab / navegador externo).
- La verificación de desarrollador de Google Play (enero 2027) **no aplica**:
  no hay ficha, no hay instalación desde Play y no hay dependencia de sus
  servicios de facturación.
- Consecuencias operativas:
  - El usuario debe permitir “instalar apps de origen desconocido”.
  - La actualización se resuelve con releases propios (GitHub Releases u otro
    host) y un aviso dentro de la app.
  - El deep link de vuelta desde el checkout usa un esquema propio
    (`klinario://checkout/...`). No requiere App Links, pero hay que validar que
    el navegador no lo bloquee.
  - No hay recuperación automática de la app desde una tienda: el backup local
    y la cuenta (passkey/email) son la única vía.

---

## 7. Arquitectura SaaS

### 7.1 Principio

El servidor decide. La app **no** calcula su propio acceso ni confía en un
booleano local. Recibe un entitlement firmado, lo verifica y lo cachea para
funcionar sin red.

### 7.2 Componentes

| Componente | Responsabilidad |
|---|---|
| Cloudflare Worker | API HTTPS: auth, checkout, webhook, entitlement, referidos |
| D1 | Usuarios, credenciales, sesiones, órdenes, entitlements, referidos |
| KV | Caché de entitlement y challenges WebAuthn con TTL corto |
| Cron Trigger | Expiración, recordatorios, vesting y reconciliación con ATLOS |
| App Android | Login, caché de entitlement firmado, gating de UI |

### 7.3 Esquema D1 canónico

SQLite no tiene `UUID`, `TIMESTAMPTZ` ni `NUMERIC`. Se usan `TEXT` para ids y
`INTEGER` para segundos Unix y centavos.

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id             TEXT PRIMARY KEY,          -- UUID v4
  email          TEXT UNIQUE,               -- NULL si solo passkey
  trial_ends_at  INTEGER,                   -- segundos Unix; NULL = sin trial
  created_at     INTEGER NOT NULL
);

CREATE TABLE credentials (
  id            TEXT PRIMARY KEY,           -- credential ID (base64url)
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key    BLOB NOT NULL,              -- clave COSE
  counter       INTEGER NOT NULL DEFAULT 0,
  transports    TEXT,
  created_at    INTEGER NOT NULL,
  last_used_at  INTEGER
);
CREATE INDEX idx_credentials_user ON credentials(user_id);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,             -- UUID de la sesión
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,         -- SHA-256 del refresh token
  family_id   TEXT NOT NULL,                -- rotación: misma familia
  expires_at  INTEGER NOT NULL,
  revoked_at  INTEGER,
  created_at  INTEGER NOT NULL,
  user_agent  TEXT,
  ip          TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_family ON sessions(family_id);

CREATE TABLE plans (
  id        TEXT PRIMARY KEY,               -- 1m | 3m | 6m | 12m
  dias      INTEGER NOT NULL,
  centavos  INTEGER NOT NULL
);

CREATE TABLE orders (
  id                    TEXT PRIMARY KEY,   -- UUID; se envía como OrderId
  user_id               TEXT REFERENCES users(id),
  plan_id               TEXT NOT NULL REFERENCES plans(id),
  atlos_order_id        TEXT UNIQUE,        -- OrderId que enviamos (copia de id)
  atlos_transaction_id  TEXT UNIQUE,        -- TransactionId del postback
  amount_centavos       INTEGER NOT NULL,
  status                TEXT NOT NULL DEFAULT 'pending',
                                            -- pending|paid|failed|refunded
  ref                   TEXT,               -- código de referido
  created_at            INTEGER NOT NULL,
  paid_at               INTEGER
);
CREATE INDEX idx_orders_user ON orders(user_id);
CREATE INDEX idx_orders_ref ON orders(ref);

CREATE TABLE entitlements (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan_id     TEXT NOT NULL REFERENCES plans(id),
  status      TEXT NOT NULL,                -- active|trial|expired|cancelled
  starts_at   INTEGER NOT NULL,
  expires_at  INTEGER,                      -- NULL = perpetua
  updated_at  INTEGER NOT NULL
);

CREATE TABLE postbacks (
  transaction_id  TEXT PRIMARY KEY,         -- idempotencia real
  order_id        TEXT,
  received_at     INTEGER NOT NULL,
  payload_hash    TEXT NOT NULL
);
```

**Semilla de planes** (debe copiar exactamente `plans.ts`):

```sql
INSERT INTO plans (id, dias, centavos) VALUES
  ('1m',  30,   999),
  ('3m',  90,  2547),
  ('6m', 180,  4496),
  ('12m',365,  7792);
```

### 7.4 Flujo de pago

```
1. La app pide POST /api/checkout { planId, ref } con Bearer token.
2. El Worker crea orders(status='pending') con id = UUID.
3. El Worker llama a `Invoice/Create` con MerchantId, OrderId, OrderAmount
   (USD), OrderCurrency='USD', Memo y PostbackUrl. ATLOS devuelve `PaymentLink`.
4. La app abre el `PaymentLink` en Custom Tab / navegador.
5. El usuario paga en USDT.
6. ATLOS envía POST al webhook con la cabecera Signature.
7. El Worker verifica la firma sobre el cuerpo crudo.
8. El Worker inserta postbacks(transaction_id) — si ya existe, responde 200.
9. El Worker valida la orden: existe, sigue pending, monto y moneda coinciden.
10. El Worker marca la orden paid y extiende el entitlement.
11. Responde 200.
12. La app consulta GET /api/entitlement y recibe el JWT firmado.
```

### 7.5 Webhook: verificación correcta

```ts
// El cuerpo debe leerse como texto crudo, NO como JSON re-serializado.
async function firmaValida(
  apiSecret: string,
  signatureHeader: string,
  rawBody: string,
): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));

  // Comparación en tiempo constante.
  const a = new TextEncoder().encode(expected);
  const b = new TextEncoder().encode(signatureHeader);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}
```

Reglas:

- **Cabecera `Signature`.** No existe `X-Signature` ni `X-IDMP-Key`.
- Firmar/verificar el **body crudo**. Si el framework parsea y re-serializa,
  la firma falla.
- Idempotencia con `TransactionId`, no con una cabecera inventada.
- Responder 200 rápido y procesar lo pesado después si hace falta. ATLOS
  reintenta; un 500 persistente no arregla nada.

### 7.6 Reconciliación (obligatoria)

ATLOS lo dice explícitamente: si el servidor o la red fallan, el postback se
pierde. El cron debe llamar a `Transaction/List` con la cabecera `ApiSecret`
cada 15 minutos, recorrer las transacciones desde el último cursor y procesar
las que no estén en `postbacks`. El mismo handler del webhook se reutiliza; la
idempotencia evita duplicados.

Sin reconciliación, un pago perdido es un cliente enojado y un referido sin
devengar.

### 7.7 Extensión del entitlement

```ts
const ahora = Math.floor(Date.now() / 1000);
const base = Math.max(ahora, entitlement?.expires_at ?? 0);
const expiresAt = base + plan.dias * 86_400;
```

- Si el plan es perpetuo, `expires_at = NULL`.
- Si el usuario tenía un entitlement activo, se **suma** desde su vencimiento,
  no desde “ahora”, para no regalar ni quitar días.
- Reembolso (`refunded`): recalcular desde las órdenes pagadas restantes. Si
  ninguna cubre el período, marcar `expired`.

### 7.8 Endpoint de entitlement

```
GET /api/entitlement
Authorization: Bearer <access JWT>

200 {
  "status": "active" | "trial" | "expired" | "none",
  "plan": "1m" | "3m" | "6m" | "12m" | null,
  "expires_at": 1798761600,
  "features": ["replay", "journal", "export", "import", "coach"],
  "token": "<entitlement JWT firmado>"
}
```

- `features` lo decide el servidor. La app no deriva permisos de `plan`.
- El `token` es un JWT firmado con Ed25519 por el Worker. La app lo verifica
  offline con la clave pública embebida.
- `expires_at` va en **segundos Unix**, igual que el resto del código.

### 7.9 Estado actual del cliente (implementado)

`src/features/suscripcion/api.ts` ya cumple el contrato:

- Lee `expires_at` en **segundos Unix** y verifica el JWT EdDSA con la clave
  pública embebida.
- Envía `Authorization: Bearer`; en 401 refresca una vez y reintenta con
  `src/auth/servidor.ts` (tokens en `secureStorage`).
- Es **fail-closed**: sin token válido, sin red y sin caché vigente → modo
  lectura. Un APK de producción sin `VITE_KLINARIO_API` también cae en lectura;
  solo `import.meta.env.DEV` conserva el modo desbloqueado.
- Respeta `features` del token firmado para los gates (`replay`, `export`,
  `import`, `coach`).

Riesgo residual: los tokens se guardan en `secureStorage`; en web eso es
cifrado de origen derivado del navegador, no un Keystore real. En Android el
adaptador usa Keystore.

---

## 8. Autenticación y login (foco principal)

### 8.1 Dos capas que no hay que confundir

| Capa | Pregunta que responde | Dónde vive |
|---|---|---|
| **Desbloqueo local** | ¿Esta persona puede abrir los datos de este dispositivo? | Android Keystore + PIN/biometría |
| **Cuenta** | ¿Quién es ante el servidor y qué compró? | Worker + D1 + passkey |

Hoy el código mezcla ambas: usa la contraseña local para firmar un JWT que el
servidor no puede verificar. Se separan.

### 8.2 Estado actual verificado (y por qué no sirve)

| Archivo | Qué hace hoy | Problema |
|---|---|---|
| `src/auth/biometric.ts:73-87` | `cifrarConBiometria` devuelve la clave **sin cifrar** | Cualquiera que lea el almacenamiento obtiene la clave derivada |
| `src/auth/recuperacion.ts:19-51` | Deriva clave con la contraseña **nueva** y un salt tomado de la frase | El token guardado se cifró con la contraseña vieja y otro salt: la recuperación **siempre falla**; además el salt queda predecible |
| `src/auth/sesion.ts:28-44` | `verificarSesion()` solo decodifica `exp` | No verifica firma; un JWT editado con `exp` futuro pasa |
| `src/auth/sesion.ts:10-26` | HS256 con clave derivada de la contraseña del usuario | El servidor no puede verificar ese token; no sirve para API |
| `src/platform/android-keystore.ts:9` | `declare const SecureStoragePlugin` sin import ni dependencia | En Android real: `ReferenceError` |
| `src/platform/web-crypto.ts:34,46` | Clave derivada de `userAgent + origin` con salt cero | No es un secreto: cualquiera con el mismo origen la deriva |
| `src/auth/almacenamiento.ts:12-25` | El backup incluye `auth:token`, `auth:sesion`, `auth:clave-biometrica` | Exporta credenciales y la clave biométrica |
| `src/auth/login.ts:10-45` | Login solo con contraseña local | No hay cuenta, no hay servidor, no hay rate limit |
| `src/auth/index.ts` | Exporta auth, pero **nadie llama a `verificarSesion()`** | No hay comprobación de sesión en el arranque |
| `src/app/orchestrator.ts:87-91` | Solo abre el diálogo de auth si **no hay cuenta** | Con cuenta creada, la app abre sin pedir contraseña |
| `src/features/shell/orchestrator.ts:286` | Refresca el entitlement solo al arrancar | Sesión y compra quedan viejas durante la sesión |

### 8.3 Diseño recomendado

#### Capa A — desbloqueo local (offline)

1. Al primer arranque se genera una **DEK aleatoria** (32 bytes) que cifra los
   datos locales.
2. El PIN/contraseña del usuario se deriva con **Argon2id** (mínimo 64 MiB,
   t=3, p=1) y produce una KEK que **envuelve** la DEK.
3. La DEK envuelta se guarda en el almacenamiento seguro; la DEK en claro nunca
   se persiste.
4. En Android, la clave del Keystore se crea con
   `setUserAuthenticationRequired(true)` para biometría. La biometría
   **desbloquea la clave del Keystore**, no “descifra” un base64.
5. Tras 5 intentos fallidos: backoff exponencial; tras 10, borrado local con
   confirmación explícita.
6. El backup **excluye** DEK, refresh tokens y claves. Solo exporta datos de
   usuario cifrados con una contraseña de exportación.

#### Capa B — cuenta y sesión (online)

1. **Registro con passkey.** `navigator.credentials.create()` a través de un
   plugin nativo (Android Credential Manager). El servidor guarda
   `credentialId`, clave pública COSE, contador y transports.
2. **Login con passkey.** El servidor emite un challenge de un solo uso (KV,
   TTL 5 min). La app llama a `navigator.credentials.get()`. El servidor
   verifica `origin`, `rpId`, firma y contador.
3. **Tokens.**
   - Access JWT **HS256** firmado con `AUTH_SECRET`, 15 minutos, con `sub`,
     `sid`, `iat` y `exp`. Solo lo verifica el Worker; no se usa offline.
   - Refresh token **opaco** de 32 bytes, guardado **hasheado** (SHA-256) en
     `sessions`.
   - **Rotación en cada uso.** Si llega un refresh ya rotado → se revoca toda la
     familia (`family_id`) y se fuerza login. Eso detecta robo de token.
4. **Almacenamiento en la app.** Access token solo en memoria. Refresh token en
   Keystore/EncryptedSharedPreferences. Nunca en `localStorage`, IndexedDB ni
   backup.
5. **Gate real.** Al arrancar: si no hay sesión válida → pantalla de login. Si
   hay sesión pero el refresh falla → logout. `verificarSesion()` se reemplaza
   por una verificación de firma real o se elimina.
6. **Rate limiting.** 10 req/min por IP en `/api/auth/*`; 5 fallos por cuenta →
   bloqueo temporal de 15 min. Usar el binding de Rate Limiting de Workers
   (gratis, aproximado) y un contador en D1 para lo estricto.
7. **Recuperación.** En este orden:
   - **Segundo passkey** en otro dispositivo (el principal).
   - **10 códigos de recuperación** de un solo uso, mostrados una vez y
     guardados hasheados.
   - **Email OTP** como último recurso (Resend), si el usuario registró email.
   - **Se elimina la frase BIP39** como mecanismo de recuperación: no aporta
     nada que el passkey no dé y hoy está roto.

#### Passkeys sin Google Play

- WebAuthn **no depende de la tienda**. Depende de que el dominio declaration
  (`/.well-known/assetlinks.json`) esté publicado en el dominio del `rpId`.
- `rpId` debe ser un dominio propio (por ejemplo `klinario.app`), no
  `*.workers.dev`, porque los subdominios de workers.dev no son registrables
  para asociación.
- En WebView, WebAuthn requiere integración nativa (Credential Manager). Un
  WebView genérico no siempre expone `navigator.credentials`. Hay que usar un
  plugin de Capacitor o abrir el flujo en Custom Tabs.
- Plan B si el plugin da problemas: **email OTP** con código de 6 dígitos y TTL
  de 10 minutos. Menos fuerte que passkey, pero mucho mejor que la contraseña
  local actual.

### 8.4 Endpoints de auth

```
POST /api/auth/register/options   → challenge + user handle
POST /api/auth/register/verify    → crea user + credential, devuelve tokens
POST /api/auth/login/options      → challenge
POST /api/auth/login/verify       → verifica assertion, devuelve tokens
POST /api/auth/refresh            → rota refresh, devuelve access nuevo
POST /api/auth/logout             → revoca familia
POST /api/auth/recovery/verify    → código de recuperación o email OTP
```

Mientras se implementan passkeys, el backend expone `POST /api/auth/device`:
crea un usuario sin credencial y devuelve tokens. Es una identidad provisional
para probar checkout y entitlement; no tiene recuperación entre dispositivos.

Respuesta de tokens:

```json
{
  "access_token": "<JWT HS256, 15 min>",
  "refresh_token": "<opaco, 60 días>",
  "expires_in": 900
}
```

### 8.5 Entitlement offline correcto

En vez de “sin red = acceso total”:

1. El Worker firma un **entitlement JWT** con `sub`, `plan`, `features`, `exp`
   (máximo 7 días).
2. La app lo guarda y lo verifica con la clave pública Ed25519 embebida.
3. Sin red y con token vigente → acceso según `features`.
4. Sin red y token vencido → **modo lectura**.
5. Con red → se refresca; si el servidor dice `expired`, se cierra.

Eso da offline-first de verdad sin abrir la app a cualquiera.

### 8.6 Orden de implementación

1. **Arreglar el almacenamiento local:** Keystore real, plugin importado, DEK
   envuelta, backup sin secretos.
2. **Worker de auth:** D1 (`users`, `credentials`, `sessions`), challenges en
   KV, JWT EdDSA, rotación de refresh.
3. **Cliente de auth en la app:** tokens en memoria + Keystore, refresh en 401,
   logout.
4. **Gate de la app:** el login debe ser obligatorio; hoy no lo es.
5. **Recuperación:** códigos + email; retirar BIP39.
6. **Migración:** usuarios locales existentes conservan sus datos; se les pide
   crear passkey la primera vez que haya red.
7. **Pruebas:** rotación/reuso de refresh, firma inválida, replay de challenge,
   expiración offline. WebAuthn no se prueba en jsdom: hace falta emulador o
   dispositivo.

---

## 9. Plan de implementación

### Fase 0 — Limpieza y verdad

1. Corregir `README.md` (licencias offline → SaaS).
2. Marcar `src/shared/pago/types.ts` como legado o limpiarlo.
3. Confirmar que no queda ningún import de `src/pago/`.

### Fase 1 — Infraestructura

4. Crear Worker, D1 y KV (`npm create cloudflare@latest`, no `wrangler init`).
5. Aplicar el esquema de §7.3 y la semilla de planes.
6. Configurar secretos: `ATLOS_API_SECRET`, `JWT_PRIVATE_KEY`,
   `ENTITLEMENT_PRIVATE_KEY`.

### Fase 2 — Cobro

7. `POST /api/checkout` con orden pendiente.
8. `POST /webhook/atlos` con `Signature`, `TransactionId` y validación de monto.
9. Cron de reconciliación con `Transaction/List`.
10. Cron de expiración y recordatorios.

### Fase 3 — Auth

11. Passkeys (registro/login) y sesiones con rotación.
12. Gate de la app y refresh en 401.
13. Recuperación por códigos/email.

### Fase 4 — App

14. Cliente de entitlement fail-closed con `Authorization` y `features`.
15. Caché de entitlement firmado y modo lectura offline.
16. Checkout en Custom Tab y deep link de vuelta.

### Fase 5 — Producción

17. Probar en Android real con Keystore y passkey.
18. Simular postback perdido y confirmar que la reconciliación lo recupera.
19. Backup/export de D1 y alertas de errores.

---

## 10. Archivos relevantes (estado real)

| Ruta | Estado |
|---|---|
| `src/features/suscripcion/api.ts` | Cliente fail-open; corregir |
| `src/features/suscripcion/model.ts` | `refrescarDerecho` ya convierte error en `null`; conservar |
| `src/features/shell/orchestrator.ts` | Refresco solo al arranque (`:286`); añadir refresco periódico |
| `src/shared/entitlement.ts` | Tipos y `permisosDe`; conectar `features` |
| `src/shared/pago/plans.ts` | **Fuente de verdad de precios**; no duplicar |
| `src/shared/pago/base64url.ts`, `pubkey.ts` | Necesarios para snapshots de referidos; conservar |
| `src/auth/*` | Rehacer: passkeys, sesiones, recuperación |
| `src/platform/android-keystore.ts` | Importar el plugin real |
| `src/platform/web-crypto.ts` | No usar para secretos en producción |
| `src/referidos/*` | Reutilizable; ver `referidos-en-saas.md` |
| `tools/panel/*` | Administración; no hay CLI de referidos |

---

## 11. Riesgos

| Riesgo | Mitigación |
|---|---|
| Postback perdido | Reconciliación cada 15 min con `Transaction/List` |
| Postback duplicado | `postbacks.transaction_id` como PK |
| Firma mal verificada | Body crudo + `Signature` + comparación en tiempo constante |
| Monto manipulado | Validar contra la orden y el precio en centavos |
| Cliente fail-open | Entitlement firmado + modo lectura por defecto |
| Robo de refresh token | Rotación + detección de reuso + revocación de familia |
| Biometría falsa | Keystore con autenticación obligatoria; nunca base64 |
| Pérdida de datos | Time Travel de D1 + export periódico |
| Comisión real > 1 % | Mirar `Fee` y el panel de comisiones; no prometer neto exacto |
| Dependencia de ATLOS | La orden y el entitlement son propios; migrar de pasarela no toca la app |

---

## 12. Fuentes

- ATLOS Pricing: <https://atlos.io/pricing>
- ATLOS FAQ (comisión acumulada): <https://atlos.io/faq>
- ATLOS Postback Signature: <https://atlos.io/docs/postback/signature>
- ATLOS Postback Fields: <https://atlos.io/docs/postback/fields>
- ATLOS Set Postback URL (reconciliación): <https://atlos.io/docs/postback/url>
- ATLOS API Overview: <https://atlos.io/docs/api/overview>
- ATLOS Basic Subscriptions: <https://atlos.io/docs/subscriptions/basic>
- ATLOS Payouts: <https://atlos.io/docs/payouts>
- ATLOS SendToken: <https://atlos.io/docs/api/wallet/send-token>
- Cloudflare Workers Limits: <https://developers.cloudflare.com/workers/platform/limits/>
- Cloudflare D1 Limits: <https://developers.cloudflare.com/d1/platform/limits/>
- OWASP Passkeys: <https://cheatsheetseries.owasp.org/cheatsheets/Passkey_Security_Cheat_Sheet.html>
- OWASP Session Management: <https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html>
- OWASP Authentication: <https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html>
- W3C WebAuthn: <https://www.w3.org/TR/webauthn-3/>

---

*Fin del documento.*

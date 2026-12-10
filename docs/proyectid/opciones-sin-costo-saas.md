# Infraestructura SaaS sin costo ni VPS — klinario-replay + ATLOS

> Opciones para implementar el modelo SaaS de entitlements y login con ATLOS
> (USDT) sin invertir dinero ni usar VPS. Revisado el 6 de diciembre de 2026.
>
> AFIRMACIÓN CENTRAL: **Cloudflare Workers + D1 + KV + Cron Triggers** cubre
> este caso con el plan gratuito. Los límites de este documento están
> verificados contra la documentación oficial; los de proveedores alternativos
> se marcan como “verificar antes de contratar”.

---

## 1. Problema

- Sin VPS, sin tarjeta de crédito y sin presupuesto inicial.
- Se necesita:
  - HTTPS público para el postback de ATLOS.
  - Base de datos para usuarios, credenciales, sesiones, órdenes,
    entitlements y referidos.
  - `GET /api/entitlement` autenticado.
  - Endpoints de login con passkeys y refresh tokens.
  - Cron para expiración, recordatorios, vesting y reconciliación.
- Volumen esperado: cientos de usuarios, no miles. Consultas de entitlement y
  postbacks de pago.

---

## 2. Opción recomendada: Cloudflare Workers + D1 + KV + Cron

### 2.1 Por qué

- Un solo proveedor, sin VPS y **sin tarjeta**.
- HTTPS automático en `*.workers.dev` o dominio propio.
- Sin cold starts significativos para HTTP.
- D1 es SQLite serverless: suficiente para este volumen.
- KV para challenges WebAuthn y caché de entitlement.
- Cron Triggers incluidos en el plan gratuito.
- El runtime soporta `crypto.subtle` (HMAC, SHA-256, Ed25519) sin dependencias.

### 2.2 Límites reales del plan gratuito (verificados)

| Servicio | Límite free | Suficiente |
|---|---|---|
| Workers requests | 100 000/día | Sí, para cientos de usuarios |
| Workers CPU | **10 ms por invocación** (HTTP y cron) | Ajustado; medir auth y HMAC |
| Workers memoria | 128 MB/isolate | Sí |
| Workers subrequests | 50/petición | Sí |
| Workers por cuenta | 100 | Sí |
| Variables de entorno | 64 por Worker, 5 KB cada una | Sí |
| Tamaño del Worker | 64 MiB | Sí |
| Cron Triggers | 5 por cuenta | Sí (4 tareas) |
| D1 bases | 10 por cuenta | Sí (1 principal) |
| D1 almacenamiento | 500 MB por base; 5 GB total | Sí |
| D1 filas leídas | 5 000 000/día | Sí |
| D1 filas escritas | 100 000/día | Sí |
| D1 consultas por invocación | 50 | Sí, si se agrupan |
| D1 Time Travel | 7 días | Sí, con export adicional |
| KV lecturas | 100 000/día | Sí |
| KV escrituras | 1 000/día | Sí para challenges, no para todo |
| KV almacenamiento | 1 GB | Sí |
| Durable Objects | Free solo con backend SQLite | No hacen falta |
| Rate Limiting binding | Incluido, aproximado por ubicación | Sí como primer filtro |
| Tarjeta de crédito | No requerida | Sí |

Fuentes oficiales:
<https://developers.cloudflare.com/workers/platform/limits/>,
<https://developers.cloudflare.com/d1/platform/limits/>,
<https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/>.

**Cambio operativo:** desde el 1 de septiembre de 2026, D1 aplica los límites
diarios del plan free. Al superar las filas leídas o escritas, las queries
fallan hasta las 00:00 UTC; los datos no se pierden. No es un cambio de precio:
el plan free sigue existiendo y no pide tarjeta.

### 2.3 Advertencias sobre los 10 ms de CPU

10 ms es CPU, **no tiempo de reloj**. Esperar una query de D1 o una respuesta
de red no consume CPU. Aun así:

- Verificar HMAC-SHA256 de un body pequeño: ~0,1–0,5 ms.
- Verificar un JWT Ed25519: ~0,5–1 ms.
- Serializar JSON grande: puede acercarse al límite.
- **No hacer bucles largos en un cron.** Procesar como máximo 100 filas por
  ejecución y volver a correr en 15 minutos. Si se necesita más, particionar.

Si el CPU se queda corto de forma sostenida, Workers Paid son 5 USD/mes y
5 minutos de CPU. Es el único upgrade que probablemente haga falta.

### 2.4 Arquitectura

```
┌──────────────────────────────────────────────────────────────┐
│ App Android (APK directo, sin Google Play)                    │
│  - Login con passkey / email OTP                              │
│  - Access token en memoria; refresh en Keystore               │
│  - GET /api/entitlement (Bearer)                              │
│  - Caché de entitlement firmado para uso offline              │
└───────────────────────────┬──────────────────────────────────┘
                            │ HTTPS
                            ▼
┌──────────────────────────────────────────────────────────────┐
│ Cloudflare Worker                                            │
│  /api/auth/*        registro, login, refresh, logout          │
│  /api/checkout      crea orden y URL del widget               │
│  /api/entitlement   devuelve estado + JWT firmado             │
│  /api/referidos/*   snapshot firmado                          │
│  /webhook/atlos     postback firmado                          │
│  Cron: expiración, recordatorios, vesting, reconciliación     │
└───────────┬──────────────────────────────┬───────────────────┘
            │                              │
            ▼                              ▼
┌───────────────────────────┐   ┌──────────────────────────────┐
│ D1 (SQLite)               │   │ KV                           │
│ users, credentials,       │   │ challenges WebAuthn (TTL 5m) │
│ sessions, orders,         │   │ caché de entitlement (TTL 5m)│
│ entitlements, postbacks,  │   └──────────────────────────────┘
│ referrers, referral_*     │
└───────────────────────────┘
            ▲
            │ POST firmado (Signature)
┌───────────┴──────────────────────────────────────────────────┐
│ ATLOS                                                         │
│  - Postback con cabecera Signature (HMAC-SHA256, base64)      │
│  - TransactionId como clave de idempotencia                   │
│  - Transaction/List para reconciliación                       │
└──────────────────────────────────────────────────────────────┘
```

### 2.5 Flujo del postback (correcto)

```
1. La app crea la orden: POST /api/checkout.
2. El Worker guarda orders(status='pending', id=UUID).
3. El usuario paga en el checkout de ATLOS.
4. ATLOS envía POST /webhook/atlos con la cabecera `Signature`.
5. El Worker lee el cuerpo CRUDO y verifica HMAC-SHA256 en base64.
6. Busca `TransactionId` en postbacks. Si existe → 200 y fin.
7. Busca la orden por `OrderId`. Debe existir y seguir `pending`.
8. Valida `OrderAmount`/`OrderCurrency` contra la orden y el precio en centavos.
9. Marca la orden `paid`, guarda `atlos_transaction_id` y `postbacks`.
10. Extiende el entitlement y responde 200.
```

**No existe `X-Signature` ni `X-IDMP-Key`.** Esos nombres estaban inventados en
la versión anterior de estos documentos. La cabecera es `Signature` y la
idempotencia se hace con `TransactionId`.

### 2.6 Reconciliación

El postback puede perderse si el Worker o la red fallan. ATLOS lo advierte en
<https://atlos.io/docs/postback/url>. Un cron cada 15 minutos:

1. Llama a `Transaction/List` con la cabecera `ApiSecret`.
2. Recorre desde el último cursor guardado en D1.
3. Procesa las transacciones que no estén en `postbacks`.
4. Reutiliza el mismo handler del webhook.

Sin esto, un pago puede quedar sin entitlement para siempre.

### 2.7 Cron: cuatro tareas, cinco triggers

| Cron | Frecuencia | Trabajo |
|---|---|---|
| Expiración | cada hora | `entitlements.expires_at < now` → `expired` |
| Recordatorios | 1 vez/día | avisa a 7, 3 y 1 días del vencimiento |
| Reconciliación | cada 15 min | `Transaction/List` + postbacks perdidos |
| Vesting | cada hora | devengos con 30 días → `disponible` |

Se pueden agrupar en 2–3 expresiones cron. El plan free permite 5.

**Cada ejecución debe ser idempotente.** El cron puede repetirse o solaparse.
Ejemplo: el `id` del evento de vesting es `vest_<devengo_id>` y se inserta con
`ON CONFLICT DO NOTHING`.

### 2.8 Limitaciones y mitigaciones

| Limitación | Impacto | Mitigación |
|---|---|---|
| 10 ms CPU | Auth y HMAC deben ser eficientes | `crypto.subtle`, queries simples, sin bucles largos |
| 50 queries por invocación | No hacer N+1 | `batch()` de D1 y una transacción |
| 100 000 escrituras D1/día | Suficiente, pero no para logs detallados | Guardar solo eventos de negocio |
| KV 1 000 escrituras/día | No usar KV como cola | KV solo para challenges y caché |
| Sin logs persistentes | Debugging histórico difícil | `wrangler tail` en desarrollo; eventos críticos en D1 |
| Rate limiting aproximado | No es un contador exacto | Binding como primer filtro + contador en D1 para login |
| WebSocket persistente | Requiere Durable Objects | No hace falta: polling de entitlement cada 15 min |
| D1 500 MB | Límite por base | Export y archivo de órdenes viejas si crece |

**Corrección respecto a la versión anterior:** los Workers free **sí** pueden
usar WebSocket y Durable Objects (solo con backend SQLite), pero este producto
no los necesita. El entitlement se consulta por polling y el postback es HTTP.

---

## 3. Alternativas

### 3.1 Turso + Workers

- SQLite distribuido; plan free con más almacenamiento que D1.
- **Riesgo:** Turso fue adquirido por Supabase; el plan y la hoja de ruta pueden
  cambiar.
- **Veredicto:** backup si D1 se queda corto. Añade un proveedor y una cuenta
  más; no simplifica.

### 3.2 Supabase (Postgres + Auth + Edge Functions)

- Free: 500 MB Postgres, 2 proyectos activos, Auth incluido.
- **Problema crítico:** los proyectos free se **pausan tras 7 días de
  inactividad**. Un webhook de pago contra un proyecto pausado falla.
- **Veredicto:** descartado para producción de pagos. Útil para prototipar el
  modelo de datos.

### 3.3 Neon + Workers

- Postgres serverless con free tier limitado por cómputo.
- Cold start tras inactividad y necesidad de pooling (Hyperdrive) en Workers.
- **Veredicto:** viable si se necesita Postgres; más complejo que D1 para este
  caso.

### 3.4 Vercel Hobby + Neon

- Hobby es **solo para uso personal/no comercial** según los términos.
- **Veredicto:** descartado para un SaaS de pago.

### 3.5 Render Free

- 750 h/mes, sleep a los 15 min y base de datos free que expira a los 30 días.
- **Veredicto:** descartado para producción.

### 3.6 Deno Deploy

- **Se apaga en abril de 2027.** El aviso oficial dice “sunset in April 2027”,
  sin día exacto; el anuncio de octubre de 2026 hablaba de seis meses.
- El runtime Deno sigue open source, pero el hosting gratuito no.
- **Veredicto:** no invertir tiempo. Cloudflare Workers es el destino natural.

Fuentes: <https://deno.com/blog/cloudflare>, <https://docs.deno.com/deploy>.

### 3.7 Google Cloud Run / AWS Lambda

- Free tier amplio, pero **requieren tarjeta** para activar y añaden IAM,
  API Gateway y CloudWatch.
- **Veredicto:** solo si se acepta tarjeta. No es “sin costo” en la práctica
  operativa.

### 3.8 Comparativa

| Opción | Costo | Tarjeta | Sleep/cold start | Complejidad | Recomendado |
|---|---|---|---|---|---|
| **Cloudflare Workers + D1** | 0 | No | No | Baja | **Sí** |
| Turso + Workers | 0 | No | No | Media | Backup |
| Supabase | 0 | No | Pausa a los 7 días | Baja | No para pagos |
| Neon + Workers | 0 | No | Cold start | Media | Backup |
| Vercel Hobby + Neon | 0 | No | Cold start | Baja | No (no comercial) |
| Render Free | 0 | No | Sleep + DB expira | Baja | No |
| Deno Deploy | 0 | Sí | No | Baja | No (cierra 2027) |
| Cloud Run / Lambda | 0 | Sí | Cold start | Alta | Solo con tarjeta |

---

## 4. Servicios complementarios

| Servicio | Uso | Free tier | Tarjeta |
|---|---|---|---|
| **Resend** | Email OTP y recordatorios | 3 000 emails/mes (100/día) | No |
| **Mailtrap** | Probar emails en desarrollo | 1 000 emails/mes en sandbox | No |
| **Telegram Bot API** | Avisos al dueño y a referidores | Sin costo; límites de tasa | No |
| **Cloudflare Pages** | Landing y página de descarga del APK | Estático ilimitado | No |
| **GitHub Releases** | Distribución del APK y actualizaciones | Público, sin costo | No |

**Recomendación:** email para el usuario (OTP y recibos) y Telegram para el
dueño (errores, pagos, auditoría). El código actual de referidos ya tiene avisos
por Telegram (`src/referidos/aviso.ts`), pero **no** un bot configurado.

---

## 5. Implementación paso a paso

### Fase 1 — Cuenta y proyecto (~1 hora)

```bash
# Wrangler 4: `wrangler init` ya no se usa.
npm create cloudflare@latest klinario-saas -- --type=hello-world
cd klinario-saas
npx wrangler login
npx wrangler d1 create klinario-db
npx wrangler kv namespace create CHALLENGES
```

No se pide tarjeta para el plan free.

### Fase 2 — Datos (~medio día)

1. Pegar el esquema canónico de `monetizacion-saas-atlos.md` §7.3.
2. Sembrar `plans` con los valores de `src/shared/pago/plans.ts`.
3. Añadir tablas de referidos de `referidos-en-saas.md` §3.
4. Configurar `wrangler.toml` con los bindings `DB` y `CHALLENGES`.

### Fase 3 — Worker (~2–3 días)

1. `GET /api/entitlement` con `Authorization: Bearer`.
2. `POST /api/checkout`.
3. `POST /webhook/atlos` con `Signature` y `TransactionId`.
4. `POST /api/auth/*` (passkeys, refresh, logout).
5. Cron de expiración, recordatorios, vesting y reconciliación.
6. `npx wrangler deploy`.

### Fase 4 — App (~2 días)

1. Cliente de auth: access en memoria, refresh en Keystore.
2. Cliente de entitlement con `Authorization` y `features`.
3. Caché del entitlement firmado y modo lectura offline.
4. Login obligatorio al arrancar (hoy no existe).
5. Checkout en Custom Tab y deep link de vuelta.

### Fase 5 — Producción

1. Dominio propio (opcional; `*.workers.dev` sirve para empezar).
2. `assetlinks.json` si se usan passkeys con `rpId` propio.
3. Postback URL en el panel de ATLOS.
4. `npx wrangler tail` para verificar los primeros pagos.
5. Export periódico de D1.

---

## 6. Seguridad

| Tema | Implementación |
|---|---|
| Firma del postback | HMAC-SHA256 con la cabecera `Signature`, body crudo, base64 |
| Comparación | Tiempo constante; nunca `===` directo sobre el hash |
| Idempotencia | `postbacks.transaction_id` como PK |
| Reconciliación | `Transaction/List` con `ApiSecret` |
| Secretos | `wrangler secret put`; nunca en `wrangler.toml` ni en el repo |
| JWT de acceso | EdDSA (Ed25519), 15 min, verificado por la app con clave pública |
| Refresh token | Opaco, hasheado en D1, rotación y detección de reuso |
| Challenges WebAuthn | KV, TTL 5 min, un solo uso |
| Rate limiting | Binding de Workers + contador en D1 para login |
| Passwords | No se usan en la cuenta; el PIN local solo desbloquea datos |
| Consultas D1 | `.bind()` siempre; nunca concatenar SQL |
| Validación | Esquema para body y params; rechazar campos desconocidos |
| CORS | Solo el origen de la landing; la app nativa no envía `Origin` |
| Errores | Mensaje genérico al cliente; detalle solo en logs |
| CSRF | No hay cookies de sesión; el refresh va en body/header |
| Backups | `wrangler d1 export`; excluir tokens del backup de la app |
| Logs | No registrar tokens, secretos ni bodies completos de pago |

### 6.1 Verificación de firma en Workers

```ts
const key = await crypto.subtle.importKey(
  'raw',
  new TextEncoder().encode(env.ATLOS_API_SECRET),
  { name: 'HMAC', hash: 'SHA-256' },
  false,
  ['sign'],
);
const mac = await crypto.subtle.sign(
  'HMAC',
  key,
  new TextEncoder().encode(rawBody),
);
const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
```

`rawBody` debe ser el texto exacto recibido. Si se hace `await request.json()` y
luego `JSON.stringify`, la firma no coincide.

---

## 7. Cuándo migrar a pago

| Señal | Acción | Costo |
|---|---|---|
| > 100 000 requests/día | Workers Paid | 5 USD/mes |
| > 500 MB en D1 | Workers Paid (más storage) | 5 USD/mes |
| CPU > 10 ms de forma sostenida | Workers Paid (5 min CPU) | 5 USD/mes |
| > 5 Cron Triggers | Workers Paid (250) | 5 USD/mes |
| Necesidad real de WebSocket | Durable Objects | Incluido en Paid |
| > 1 000 escrituras KV/día | Pasar caché a D1 o Paid | 5 USD/mes |

**Regla:** migrar solo cuando los ingresos superen 50 USD/mes de forma
sostenida. Antes de eso, 5 USD pesa más que el problema que resuelve.

---

## 8. Resumen

- **Recomendado:** Cloudflare Workers + D1 + KV + Cron Triggers.
- **Costo:** 0 USD/mes, sin tarjeta y sin VPS.
- **Límites reales:** 100 000 req/día, 10 ms CPU, 128 MB, 50 subrequests,
  5 cron, D1 500 MB por base y 100 000 escrituras/día.
- **Aguanta:** cientos de usuarios, postbacks de ATLOS, login con passkeys y
  consultas de entitlement.
- **Obligatorio:** reconciliación con `Transaction/List`; el postback solo no
  alcanza.
- **Backup:** Turso + Workers si D1 se queda corto.
- **Descartado:** Supabase free (pausa), Vercel Hobby (no comercial), Deno
  Deploy (abril 2027), Render free (DB expira).

---

*Fin del documento.*

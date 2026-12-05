# Plan v2: mini servidor en el móvil + latidos + panel de administración

> Estado: propuesta, sin implementar.
> Base: código real de `klinario-replay` (revisado archivo por archivo) + investigación de
> proyectos indie en GitHub (noviembre–diciembre 2026).
> Decisión de producto: la app **sigue 100 % offline**. El servidor **solo observa**: no decide
> si la app funciona, no verifica pagos y no es requisito para usar el replay.
> Identidad, firma y confianza: `docs/decisiones_compartidas.md`.
>
> **Revisión v2 (5 dic 2026).** Cambios frente a v1:
> 1. **PocketBase no firma ni verifica ECDSA**: el JSVM (goja) no tiene WebCrypto y
>    `$security` solo ofrece JWT/AES/HMAC/hash. La firma por petición desaparece.
> 2. La respuesta pasa a ser un **manifiesto firmado** (`/api/manifiesto.json`) generado por un
>    cron Node en el mismo móvil; la app aplica solo si `seq` crece (anti-replay).
> 3. La ingesta es **tonta**: escribe `estado: 'pendiente'`; un verificador Node valida la firma
>    después y fija la `pubkey` (TOFU). Así la cripto vive donde sí existe.
> 4. Las colecciones dejan de tener "crear: público": **solo admin**; el hook escribe con `$app`.
> 5. Se fija el formato de firma: P-256, **`ieee-p1363` (raw)**, base64url, con `kid`.
> 6. Se añaden retención/agregación, supervisor real (termux-services) y seudonimización del SSAID.
> 7. Se corrigen cifras obsoletas del código (línea de `actualizarMeta`, funciones de `db.ts`,
>    versión de la app, estado real de la suite).

## 0. Resumen

Se monta un **mini servidor en un Android** (Termux + PocketBase) que recibe **latidos firmados**
de cada instalación y sirve un **panel de administración** con usuarios activos, licencias y
suscripciones. La app **nunca** depende de ese servidor: si no hay red —la app o el móvil— el
latido se guarda en una **cola persistente** y se reintenta con backoff; la app funciona igual.

Lo que se gana: ver quién está activo, detectar licencias compartidas, **revocar** y **avisar**
de actualización (con latencia: la revocación se aplica en el siguiente manifiesto exitoso).

Lo que **no** se gana: impedir que parcheen el binario; límite duro de equipos offline; identidad
fuerte sin atestación.

## 1. Revisión del código: dónde encaja cada pieza

Revisado: `src/license/*`, `src/data/db.ts`, `src/data/sources/m1store.ts`,
`src/app/{ports,events,orchestrator}.ts`, `src/referidos/{reintentos,atribucion}.ts`,
`src/features/license/view.ts`, `capacitor.config.ts`, `vite.config.ts`, `package.json`.

| Pieza del plan | Dónde encaja exactamente | Estado |
|---|---|---|
| Registro local del derecho | `src/license/store.ts` → `cargarRegistro`, `guardarRegistro` (store `meta`, clave `license`) | ✅ existe |
| Reloj anti-retroceso | `src/license/entitlement.ts` → `ajustarReloj` (tolerancia 86 400 s) | ✅ existe; se replica en el servidor |
| TXID anti-replay local | `entitlement.ts` → `usados`, `yaUsado`, `normalizarTxidUsado` | ✅ existe |
| Huella de equipo | `src/license/hwid.ts` → 16 B hex en `localStorage` | ⚠️ pasa a `install_id`; el `hwid_licencia` sale del equipo (§9) |
| Reintentos | `src/referidos/reintentos.ts` → `conReintentos`, `esErrorTransitorio` | ✅ existe y está testeado |
| Escritura atómica de la cola | `src/data/db.ts` → `actualizarMeta` (**línea 399**, transacción `readwrite`) | ✅ existe |
| Store donde vive la cola | `db.ts` → store `meta` (sin tocar `DB_VERSION = 5`) | ✅ existe |
| Hechos de UI | `src/app/events.ts` → `Hechos` | ➕ añadir `'license:latido'` |
| Contrato de la feature | `src/app/ports.ts` → `LicenseApi` | ➕ añadir `latir()`, `latidosPendientes()`, `actualizarManifiesto()` |
| Arranque | `src/app/orchestrator.ts` (tras `atribuirDesdeEnlace`, no bloqueante) | ➕ una llamada |
| Estado en pantalla | `src/features/license/view.ts` | ➕ línea "servidor" |
| URL del servidor | `vite.config.ts` (**hoy no hay `define`**) + `.env` | ➕ `KLINARIO_LATIDO_URL`, `KLINARIO_MANIFIESTO_URL` |
| Salto de CORS en Android | `capacitor.config.ts` (**hoy no hay `plugins`**) | ➕ activar `CapacitorHttp` |
| Servidor | nuevo `tools/panel/` (PocketBase + hook + cron Node) | ➕ nuevo |
| Tests | `tests/latido-cola.test.ts`, `tests/latido-protocolo.test.ts`, `tests/manifiesto.test.ts` | ➕ nuevo |

Consecuencias de esta revisión:

1. **No hay migración de base de datos.** La cola, el `install_id` y el estado del manifiesto caben
   en `meta` (`getMeta`/`setMeta`/`actualizarMeta`), así que `DB_VERSION` sigue en 5.
2. **No se escribe un segundo sistema de reintentos.** `conReintentos` ya tiene full jitter,
   tope de backoff, `esReintentable` inyectable y tests.
3. **`actualizarMeta` es la base correcta de la cola**: relee dentro de la transacción.
4. `token.ts` ya importa `../referidos/codigo.ts`, así que `license → referidos` no rompe la
   arquitectura.
5. `db.ts` tiene **19 funciones exportadas** (v1 decía 18). La app está en **1.0.0**
   (`package.json`), no en 1.4.0: los ejemplos usan 1.4.0 solo como ilustración.
6. Estado real de la suite: **91 archivos / 1027 tests**, con **1 rojo preexistente**
   (`tests/license-view-pendiente.test.ts`, determinista). El criterio "vitest verde" no se
   cumple hoy: hay que arreglarlo antes de M1.

### 1.1 Corrección sobre la firma (la parte que v1 tenía mal)

v1 decía "firma el latido con la misma llave P-256 del `.lic`" y "reutiliza exactamente el código
de `token.ts`". Ambas cosas son imposibles:

- `src/license/pubkey.ts` solo tiene la **pública**; la privada no está en el binario.
- `token.ts` **no firma**: exporta `TOKEN_PREFIX`, `verifyToken`, tipos y `LicenseError`;
  `firmaValida` es privada. El firmador real vive en `tools/generar-licencia.mjs` y
  `tools/referidos.mjs` (Node `crypto`).
- **El JSVM de PocketBase no expone WebCrypto.** `$security` ofrece JWT, AES, HMAC (HS256/HS512)
  y hashes; no hay ECDSA. Un hook no puede firmar ni verificar P-256 tal cual.

Diseño que sí funciona, con dos claves y un proceso Node:

| Clave | Quién la tiene | Para qué |
|---|---|---|
| Clave de **dispositivo** (P-256, generada en la app) | privada en el dispositivo; pública se fija por TOFU | firmar el latido y el sobre de ranking |
| Clave del **canal de control** (P-256, del dueño) | privada en `tools/panel/claves/` (0600, fuera del webroot) | firmar el manifiesto |

| Opción para la cripto del servidor | Veredicto |
|---|---|
| Plugin/build propio de PocketBase en Go | Correcto, pero añade toolchain Go al móvil |
| **Cron Node en el mismo Termux** (`tools/panel/*.mjs`) | **Elegida**: mismo `canonicalSobre` y mismo `verify` que la app; sin Go |
| Librería JS ECDSA vía `require()` en el hook | Posible (CJS), pero mete dependencia y límites de goja; no se usa |

Regla: **PocketBase nunca toca una clave privada ni verifica una firma.** Solo guarda bytes.

## 2. Arquitectura

```
┌──────────────── TU MÓVIL (servidor) ────────────────────────────┐
│ Termux (F-Droid) + Termux:Boot + termux-wake-lock               │
│ termux-services (runit) supervisa:                              │
│   ├─ PocketBase (arm64: SQLite + panel /_/ + REST)              │
│   ├─ cloudflared (túnel SOLO de salida)                         │
│   └─ cron Node cada 5 min: verificar latidos + firmar manifiesto│
│ colecciones: dispositivos / latidos / revocados / resumen       │
│ hook: POST /api/latidos → valida forma, escribe 'pendiente'     │
│ estático: /api/manifiesto.json + /api/manifiesto.sig            │
└───────────▲──────────────────────────────┬──────────────────────┘
            │ HTTPS (tu dominio)           │ panel /_/ (LAN o Access)
┌───────────┴────────────────┐   ┌──────────▼───────────┐
│ App (Android / PC)         │   │ Tú, desde el navegador│
│ cola en `meta` de SQLite   │   │ activos, licencias,   │
│ reintentos con backoff     │   │ cola, revocados       │
└────────────────────────────┘   └───────────────────────┘
```

Propiedad clave: **el cliente solo conoce dos URL HTTPS + JSON**. El host es intercambiable
(móvil, VPS, Worker) sin tocar la app. Por eso el orden es **cliente primero (M1), host después
(M2)**: si el móvil resulta frágil, no se reescribe nada.

## 3. Protocolo

### 3.1 Latido (app → servidor)

`POST {KLINARIO_LATIDO_URL}/api/latidos`, `Content-Type: application/json`, ≤ 4 KB:

```json
{
  "v": 1,
  "payload_b64": "<base64url de canonicalSobre(payload)>",
  "kid": "9f3c1a2b",
  "sig": "<base64url de ECDSA P-256 SHA-256, ieee-p1363, 64 B>",
  "payload": {
    "latido_id": "9f3c…",
    "install_id": "a1b2…",
    "equipo": { "ssaid": "9774d56d682e549c", "os": "android", "modelo": "POCO C51" },
    "app": { "version": "1.0.0", "motor": 2 },
    "derecho": { "estado": "licencia", "plan": "1m", "expiresAt": 1798761600, "codigoPropio": "KLR-7F3A9C2E" },
    "pagos": ["bsc:0xabc…"],
    "ts": 1796100000,
    "seq": 42,
    "nonce": "5d0c…"
  },
  "pubkey": { "kty": "EC", "crv": "P-256", "x": "…", "y": "…" }
}
```

Reglas:

- **La firma va sobre `payload_b64`, no sobre el objeto parseado.** El servidor **no
  re-serializa**: verifica los bytes y luego parsea. Así no hay diferencias de floats entre JS y Go.
- El campo `payload` del ejemplo es **informativo para el panel**. El verificador usa
  `payload_b64`; si `canonicalSobre(payload) !== payload_b64`, el latido se marca `invalido`.
- `pubkey` solo en el primer latido de cada `install_id`; después se resuelve por `kid` y se
  rechaza cualquier cambio (TOFU, aplicado por el verificador, no por el hook).
- `ts` es del cliente y **no se cree**: se guarda junto a `recibido_en`.
- Sin datos personales directos: ni IP en el payload (la ve el servidor), ni correo, ni geo.
  El `ssaid` se **seudonimiza** antes de guardarlo (§8).
- `install_id` = 32 hex aleatorios. Si se siembra desde `ssaid`, se hace
  `hex(sha256("klinario/install/v1" ‖ ssaid))[0..32]`, no el SSAID tal cual (tiene 16 hex).
- `nonce` se conserva por compatibilidad, pero el dedupe real es `latido_id`; no se usa para
  autorizar nada.

### 3.2 Manifiesto (servidor → app), firmado

`GET {KLINARIO_MANIFIESTO_URL}/api/manifiesto.json` (estático, cacheable):

```json
{
  "v": 1,
  "seq": 1234,
  "generado": 1796100000,
  "version_minima": "1.4.0",
  "revocados": [{ "txid": "bsc:0x…", "motivo": "reembolso", "desde": 1796000000 }],
  "avisos": [{ "para": "KLR-7F3A9C2E", "clave": "latido.vence", "params": { "dias": 5 } }],
  "sig": "<base64url de ECDSA P-256 ieee-p1363 sobre canonicalSobre(manifiesto sin sig)>",
  "kid": "7a1b2c3d"
}
```

Reglas:

- **Anti-replay:** la app guarda `meta.manifiestoSeq`; solo aplica si `seq > guardado` y la firma
  verifica. Una respuesta vieja (o un `version_minima` alto reutilizado) no hace nada.
- `revocados` se **acumula** con la lista guardada (unión por `txid`), nunca se pierde una
  revocación.
- Si la firma no verifica, **no se aplica nada** y se reintenta más tarde.
- `avisos` lleva claves de traducción, no prosa: la app traduce con `t()`.
- `version_minima` **no bloquea offline**: se muestra un aviso no bloqueante; bloquear con un
  manifiesto viejo castigaría a quien no tiene red.

### 3.3 De dónde sale cada campo

| Campo | Origen real |
|---|---|
| `derecho.*` | `LicenseRegistry.derecho` + `calcularEntitlement()` |
| `pagos` | `LicenseRegistry.usados` (normalizados) |
| `codigoPropio` | `LicenseRegistry.codigoPropio` |
| `install_id` | `meta` (migrado desde `localStorage`) |
| `ssaid` | Android: `Settings.Secure.ANDROID_ID` (§9) |
| `app.version` | `package.json` vía `define` (hay que crearlo) |
| `seq` | `meta.latidoSeq` con `actualizarMeta` |

## 4. Cola persistente y reintentos

Dos listas en `meta`, ninguna fuera de `db.ts`:

```ts
// src/license/latido-cola.ts
export const CLAVE_COLA = 'latidoCola';       // un solo registro (last-wins)
export const CLAVE_EVENTOS = 'latidoEventos'; // append-only, nunca se descarta

export type LatidoPendiente = {
  payload: LatidoPayload;
  intentos: number;
  proximoIntento: number;   // segundos Unix
  ultimoError?: string;     // 'sin-red' | 'http-503' | 'firma' | ...
  primerFallo: number;
};
```

- Un latido viejo no aporta: se guarda **el último** y se conservan `intentos`/`primerFallo`.
- Los eventos (pago aplicado, `.lic` importado, revocación aplicada) sí son append-only.
- **Nunca se lanza:** `latir()` captura todo y deja constancia en la cola.
- Tabla de espera entre arranques (jitter ±25 %): 0, 2 min, 10 min, 30 min, 2 h, 6 h, 12 h, 24 h.
- La espera **no corre con la app cerrada**; si `proximoIntento` ya pasó, se intenta al abrir.
- **Tope de vida: 60 días**; después se descarta y se incrementa `latidosDescartados`.
- Errores: transitorios (sin red, 408/425/429, 5xx, 1033, firma inválida) → reintentar;
  permanentes (400/413/422, 401/403, 404) → `descartado: true` con motivo.

### 4.1 Idempotencia

- `latido_id` es la clave primaria en el servidor.
- `seq` monotónico por `install_id`: el verificador ignora `seq` repetido o menor (margen 3).
- `actualizarMeta` garantiza que dos pestañas no escriban la cola a la vez.

### 4.2 Integración en el arranque

En `src/app/orchestrator.ts`, **después** de `atribuirDesdeEnlace`, sin bloquear:

```ts
void ctx.license.latir().catch(() => undefined);
void ctx.license.actualizarManifiesto().catch(() => undefined);
```

`LicenseApi` añade:

```ts
/** Manda un latido si toca; si falla, lo deja en la cola. Nunca lanza. */
latir(): Promise<void>;
/** Latidos en cola (0 o 1). */
latidosPendientes(): Promise<number>;
/** Descarga y aplica el manifiesto si `seq` crece y la firma verifica. Nunca lanza. */
actualizarManifiesto(): Promise<void>;
```

## 5. Casos sin red

| Caso | Qué pasa | Qué ve el usuario | Qué ve el panel |
|---|---|---|---|
| App sin red | Latido y manifiesto se encolan | «Sin conexión · se reintentará» | Nada nuevo hasta que llegue |
| Móvil-servidor sin red | Mismo fallo desde la app; el panel sigue por LAN | Lo mismo | «Última sincronización: hace N» |
| Túnel caído (1033) | Se encola | Lo mismo | Lo mismo |
| PocketBase caído | 5xx → se encola | Lo mismo | El panel no abre hasta reiniciarlo |
| Móvil apagado 5 días | Al volver se aceptan latidos atrasados con su `ts` | Nada | Ve el salto, no lo pierde |
| App desinstalada | La cola se pierde; `ssaid` sobrevive; `install_id` nuevo | Nada | «Misma máquina, instalación nueva» |
| Sin red 60 días | Se descarta el latido y se cuenta | Nada | «Instalación sin señales desde …» |

Reglas: `latir()` y `actualizarManifiesto()` **nunca lanzan**; `gates.ts` no consulta la red; el
manifiesto solo se aplica con firma y `seq` válidos.

## 6. El servidor en el móvil

### 6.1 Termux y las perillas

| Perilla | Por qué |
|---|---|
| Termux **de F-Droid o GitHub** | La de Play Store está sin mantenimiento |
| `Termux:Boot` (abrir la app una vez) | Sin eso no arranca tras reiniciar |
| `termux-wake-lock` | Sin eso muere al apagar pantalla |
| Batería **sin restricciones** + «permitir actividad en segundo plano» | En Xiaomi/One UI hay además «apps en suspensión» |
| `termux-services` (runit) | Supervisor real de PocketBase, cloudflared y el cron |

El techo es el **asesino de procesos fantasma** (Android 12+): mata procesos sin UI aunque la
batería esté libre. Por eso el servidor **puede caerse** y la app **debe** sobrevivir a eso (§5).

### 6.2 Exposición: solo salida

- El móvil está detrás de NAT/CGNAT: **no puede recibir**. `cloudflared` abre una conexión de
  salida y publica el host con HTTPS.
- **Túnel con nombre + dominio propio** (obligatorio): un *quick tunnel* cambia de URL en cada
  arranque y dejaría todas las apps apuntando a un host muerto.
- **Cloudflare Access solo en `/_/*`** (panel). **Nunca en `/api/*`**: Access exige login de
  navegador y rompería los latidos. La protección de `/api` es firma + tamaño + rate limit.
- `config.yml` con `ingress`: `/_/*` → panel (Access), `/api/*` → PocketBase, resto → 404.
- **Rate limit:** confirmar plan de Cloudflare antes de M2; en Free es limitado. Si no alcanza,
  límite en el hook por `install_id` + IP (token bucket en una tabla `limites`).

### 6.3 Lo que el servidor no puede creer

- **El reloj del cliente** (se guardan `ts` y `recibido_en`).
- **El derecho reportado** (`expiresAt` es "reportado", no verdad).
- **El `seq`** para autorizar; solo para dedupe.
- **La firma, hasta que el verificador la comprueba.** El hook no la valida.

## 7. Panel de administración

PocketBase trae panel en `/_/`: colecciones, filtros, exportación, logs. **No se escribe un panel
nuevo.** Lo que se añade es una tabla de resumen para que las consultas no recorran latidos.

### 7.1 Colecciones

| Colección | Campos clave | Regla de acceso |
|---|---|---|
| `dispositivos` | `install_id` (PK), `ssaid_hash`, `os`, `modelo`, `primera_vez`, `ultima_vez`, `seq`, `pubkey`, `estado` | **solo admin** (escribe el verificador) |
| `latidos` | `latido_id` (PK), `install_id`, `ts`, `recibido_en`, `version`, `estado` | **solo admin** (crea el hook, no la API) |
| `revocados` | `txid` (PK), `motivo`, `desde`, `por` | solo admin |
| `resumen` | `install_id` (PK), `ultima_vez`, `version`, `derecho_estado`, `dias_sin_latido` | solo admin (lo recalcula el cron) |

**Por qué admin-only:** con "crear: público", cualquiera hace
`POST /api/collections/latidos/records` y salta dedupe, límites y TOFU. La ruta propia
(`POST /api/latidos`) es la única entrada; el hook escribe con `$app`, que ignora las reglas de
API. Esto elimina el bypass.

### 7.2 Vistas que resuelven tus preguntas

| Pregunta | Filtro |
|---|---|
| Usuarios activos | `resumen.ultima_vez > ahora-7d` |
| Licencias por vencer | `licencias.expires_at` entre ahora y ahora+15d |
| Licencia compartida | `licencias.txid` con >1 `install_id` distinto |
| Prueba reiniciada | mismo `ssaid_hash` con >1 `install_id` y `primera_vez` reciente |
| Clientes atrasados | `dispositivos.version < version_minima` |
| Silenciosos | `resumen.dias_sin_latido > 30` y `derecho_estado = licencia` |

### 7.3 El hook de ingesta (sin cripto)

`pb_hooks/latidos.pb.js` en una sola ruta:

1. Valida tamaño (≤ 4 KB), forma mínima y `install_id`/`latido_id` bien formados.
2. Dedupe por `latido_id` y `seq` (rechaza repetido/menor con margen 3).
3. Escribe el latido con `estado: 'pendiente'` y `recibido_en`.
4. Responde **202** con `{ ok: true }`. No firma, no verifica, no decide.

### 7.4 El verificador y el firmador (Node, cada 5 min)

`tools/panel/verificar.mjs`:

1. Lee latidos `pendiente` (REST con token admin o SQLite en solo lectura).
2. Verifica `sig` sobre `payload_b64` con la `pubkey` del dispositivo (TOFU por `install_id`).
3. Marca `verificado` o `invalido`; actualiza `dispositivos` y `resumen`.
4. Aplica revocaciones pendientes y calcula `version_minima`.

`tools/panel/firmar-manifiesto.mjs`:

1. Construye el manifiesto con `seq = seq_anterior + 1` (persistido en `meta` del servidor).
2. Firma con la clave del canal (0600, fuera del webroot).
3. Escribe `pb_public/api/manifiesto.json` y `.sig` con **tmp + rename** atómico.

Ventaja: la lógica de confianza queda en archivos versionados y ejecutables en cualquier host,
no dentro de un hook que no puede hacer cripto.

## 8. Seguridad

| Riesgo | Mitigación |
|---|---|
| Latido falsificado con `curl` | Firma del dispositivo + TOFU de `pubkey` (verificador) |
| Replay de un latido ajeno | `latido_id` único + `seq` monotónico |
| Replay de un **manifiesto** viejo | `seq` persistido en la app, estrictamente creciente |
| Bypass de la API de colecciones | Reglas **admin-only**; escritura solo desde el hook |
| Extracción del APK → claves | El APK solo tiene públicas y la privada de dispositivo (no sirve fuera) |
| Rotación de la clave del canal | `kid` en el manifiesto; rotar = publicar nuevo `kid` y actualizar la app |
| Panel expuesto | Access en `/_/*` + 2FA del admin + `pb_data` fuera del webroot |
| Abuso de `/api` | Límite de tamaño, rate limit (Cloudflare u hook), rechazo de payload no canónico |
| Fuga de datos del panel | `ssaid_hash` con pepper, sin correo, sin IP guardada, sin geo |
| Retención | latidos > 90 días se purgan; `resumen` conserva el agregado |

**Lo que queda abierto y hay que decirlo:** un cliente parcheado puede no mandar latidos (modo
avión) o mandar los que quiera. El latido es telemetría, no prueba. La revocación es blanda.

**Privacidad:** `ssaid` es un identificador persistente; guardarlo en claro es dato personal
(pseudónimo). Se guarda `hmac(pepper, ssaid)` y se declara en Play Data Safety. Los TXID son
públicos pero enlazables: se guardan solo los aplicados.

## 9. Identidad tras reinstalar

| Identificador | ¿Reinstalar? | ¿Factory reset? | Uso |
|---|---|---|---|
| **SSAID** | ✅ (misma signing key) | ❌ | `equipo.ssaid`, seudonimizado |
| App Set ID | ✅ | ❌ | alternativa si SSAID no está |
| Advertising ID | ✅ | ❌ | **prohibido** |
| `localStorage` (`hwid.ts`) | ❌ | ❌ | pasa a `install_id` en `meta` |
| `%APPDATA%` (PC) | ✅ salvo borrado | — | `machine-uid` como `id_equipo` |

Cambios concretos:

- `src/license/hwid.ts` → `crearHwid()` sigue generando 16 B hex, pero pasa a ser `install_id`.
- Nuevo `src/license/equipo.ts` → `{ ssaid, install_id, os, modelo, id_equipo }`.
  - Android: `@capacitor/device getId()` **no está documentado como SSAID**; el plugin de
    capawesome sí dice explícitamente que devuelve `ANDROID_ID`. Usar ese o un plugin propio de
    ~20 líneas (`Settings.Secure.getString(contentResolver, ANDROID_ID)`).
  - PC: `machine-uid`.
- `hwid_licencia` = `sha256("klinario/hwid/v1" ‖ id_equipo)` truncado a 16 B (ver
  `decisiones_compartidas.md`).
- Aviso operativo: cambiar la signing key cambia todos los SSAID; se trata como evento
  disruptivo.

## 10. Lo que este diseño no hace

- No impide parchear el binario.
- No da límite **duro** de equipos: se detecta compartir, se revoca a mano.
- No da «quién está usando la app ahora»: el mínimo real en Android es 15 min y ni eso se
  garantiza.
- No sustituye la verificación de pago en cadena (`chain/index.ts`).
- No cifra nada en reposo: eso es SQLCipher + Keystore (plan de persistencia).
- No verifica la firma en la ingesta: la verificación es asíncrona (latencia de minutos).

## 11. Fases

| Fase | Qué | Archivos | Test |
|---|---|---|---|
| **M0** | Contratos, tipos y cripto común | `src/comun/cripto.ts`, `src/license/latido-tipos.ts`, `app/ports.ts`, `app/events.ts` | `latido-protocolo.test.ts` (bytes canónicos, firma raw) |
| **M1** | Cliente: payload, firma, cola, manifiesto | `src/license/{latido,latido-cola,equipo,manifiesto}.ts` | `latido-cola.test.ts`, `manifiesto.test.ts` |
| **M2** | Servidor base | `tools/panel/` (PocketBase, colecciones admin-only, hook de ingesta) | `curl` + panel |
| **M3** | Verificador y firmador Node | `tools/panel/verificar.mjs`, `firmar-manifiesto.mjs` | `manifiesto-firma.test.ts` (firma mala/seq viejo = no aplica) |
| **M4** | Panel: resumen y vistas | colecciones + índices | manual |
| **M5** | SSAID, seudonimización y migración | `equipo.ts`, `hwid.ts` | `equipo.test.ts` |
| **M6** | Robustez: runit, doctor, backup, healthcheck, retención | `tools/panel/{doctor,backup,health}.sh` | manual en el móvil |

Estimación: 10-12 días. **M6** es el de más riesgo: no es código, es que el móvil siga vivo.

## 12. Criterios de aceptación

1. Con el móvil en modo avión 3 días y la app abierta 5 veces, **no se pierde ningún latido**; al
   volver llegan con su `ts` y su `recibido_en`.
2. Con la app sin red, **funciona igual**: replay, exportación, importación, coach.
3. Un `POST` repetido con el mismo `latido_id` **no** crea dos filas.
4. Un payload con la firma cambiada queda `invalido` y **no** actualiza `dispositivos`.
5. Un manifiesto con `sig` inválida **no** aplica `revocados` ni `version_minima`.
6. Un manifiesto con `seq` menor o igual al guardado **no** se aplica (replay).
7. Un `txid` revocado deja de valer **en el siguiente manifiesto exitoso**, no antes.
8. `DB_VERSION` sigue en 5 y `tests/db.test.ts`, `tests/migration.test.ts` pasan.
9. `npx tsc --noEmit` limpio y `npx vitest run` verde. **Línea base real hoy:** 91 archivos,
   1027 tests, 1 rojo (`license-view-pendiente`); se arregla antes de M1.
10. La API de `latidos` y `dispositivos` rechaza escrituras públicas (403) y la única entrada es
    `POST /api/latidos`.

## 13. Riesgos y plan B

| Riesgo | Probabilidad | Plan B |
|---|---|---|
| El móvil muere de noche | Alta | runit + doctor; el cliente no se entera (§5) |
| El túnel cambia de URL | Media | Túnel con nombre + dominio propio |
| Se pierde el móvil | Baja | `pb_data` + claves respaldados semanalmente fuera del móvil |
| Rotación de signing key rompe SSAID | Baja | Play App Signing; evento disruptivo |
| El panel se vuelve un trabajo | Media | PocketBase `/_/` + 6 filtros guardados, no un frontend |
| Rate limit de Cloudflare insuficiente | Media | token bucket en el hook |

**Plan B sin reescribir nada:** el cliente solo conoce dos URL; el mismo código funciona contra un
VPS barato o un Worker. El móvil pasa a ser el panel que consultas.

## 14. Decisiones pendientes

- **Nombre del host** (`panel.<dominio>`) y **dónde vive la clave del canal** (móvil o PC).
- **Rate limit:** confirmar plan de Cloudflare o implementar el token bucket en el hook.
- **Retención:** 90 días de latidos y agregado diario en `resumen` (confirmar cifra).
- **SSAID:** elegir `@capawesome/capacitor-device-info` o plugin propio.

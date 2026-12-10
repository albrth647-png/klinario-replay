# Referidos en el modelo SaaS (Cloudflare Workers + D1 + ATLOS)

> Cómo se mantiene el programa de referidos de klinario-replay al pasar de
> licencias offline a entitlements SaaS. Revisado el 6 de diciembre de 2026.
>
> La versión anterior de este documento citaba archivos que **no existen**
> (`comprobante-parse.ts`, `token.ts`, `atribucion.ts`, `tools/referidos.mjs`) y
> una constante inexistente (`DIAS_CONGELACION`). Aquí está el inventario real y
> lo que hay que construir.

---

## 1. Lo que ya existe (verificado en `src/referidos/`)

| Módulo | Qué hace de verdad | ¿Sirve en el Worker? |
|---|---|---|
| `codigo.ts` | Genera y valida `KL-XXXXXX-Y` con checksum módulo 31 | Sí, puro |
| `libro.ts` | Reconstruye saldos desde eventos; decide devengos y topes | Sí, puro |
| `dinero.ts` | Comisión en USDT enteros y umbral de pago | Sí, puro |
| `auditoria.ts` | Detecta inconsistencias del libro | Sí, puro |
| `snapshot.ts` | Arma el snapshot y **verifica** que el saldo cuadre | Sí, puro |
| `snapshot-archivo.ts` | **Verifica** un `.klrsnap` firmado; no lo genera | Solo la parte de verificación |
| `enlace.ts` | Lee/construye `?ref=` y el mensaje de compartir | Sí, puro |
| `compartir.ts` | Comparte con `@capacitor/share`, `navigator.share` o portapapeles | Solo app |
| `aviso.ts` | Enlace profundo a Telegram con borrador | Solo app |
| `reintentos.ts` | Backoff para operaciones transitorias | Sí, puro |

**No existen** en el árbol actual:

- `atribucion.ts` (la atribución local ya se eliminó).
- `comprobante-parse.ts`.
- `comprobante.ts`.
- `token.ts`.
- `tools/referidos.mjs` (no hay CLI de referidos; `tools/panel/` hace otra cosa).

**La clave:** `libro.ts` no toca disco, red ni reloj. Recibe eventos y devuelve
saldos. Ese archivo corre igual en el Worker. Lo único que cambia es de dónde
salen los eventos: antes un `.jsonl`, ahora una tabla D1.

**Detalle importante:** `snapshot.ts` dice en su comentario que “la firma la pone
el CLI”, pero ese CLI no existe. El Worker será quien firme; el módulo puro solo
arma y verifica el contenido.

---

## 2. Qué cambia en el modelo SaaS

### 2.1 Atribución: de local a servidor

| Antes (offline) | Ahora (SaaS) |
|---|---|
| `?ref=` se guardaba en IndexedDB (first-touch, 90 días) | Se guarda en D1 al crear la orden (`orders.ref`) |
| El comprador escribía el código en el comprobante | El código viaja en el checkout o lo escribe en la app |
| El dueño confiaba en el comprobante | El pago llega verificado por ATLOS |
| El código se podía inventar | El servidor valida formato y lo ata a una orden concreta |

**Regla:** la atribución se fija **antes** de pagar, al crear la orden. El
postback trae `OrderId`, no el código de referido; si el código solo se guardara
al recibir el pago, se perdería.

Flujo realista sin Google Play:

1. El referidor comparte `https://klinario.app/?ref=KL-ABC123-X`.
2. La landing (Cloudflare Pages) guarda el first-touch en cookie y ofrece
   descargar el APK.
3. El enlace de descarga puede arrastrar `?ref=`; al abrir la app por primera
   vez, esta lo lee y lo guarda como atribución pendiente.
4. Si no hay enlace, el usuario puede escribir el código en el checkout.
5. Al crear la orden, la app envía `ref`; el Worker valida el checksum y guarda
   `orders.ref`.

**First-touch:** si un usuario ya tiene una atribución vigente (90 días), un
segundo código no la reemplaza. Se guarda en `referral_touches` por
`user_id`/`visitor_id`.

### 2.2 Devengo: de CLI manual a webhook

| Antes (offline) | Ahora (SaaS) |
|---|---|
| Un comando manual anotaba la venta | Webhook de ATLOS |
| Verificación on-chain desde la máquina del dueño | ATLOS ya verificó el pago; además se reconcilia por API |
| El dueño escribía el evento | El Worker ejecuta `calcularDevengo()` y escribe el evento |

Flujo:

```
Postback verificado
  → buscar order por OrderId
  → si order.status ya es 'paid' → no hacer nada
  → marcar order paid
  → si order.ref existe:
      → buscar referrer
      → comprobar que es el PRIMER pago de ese payer para ese referidor
      → calcularDevengo({ referidor, saldo, plan, eventos, ts })
      → insertar referral_events con id determinista
  → extender entitlement del comprador
  → 200 OK
```

### 2.3 La regla del “primer pago” no está en el código

`calcularDevengo()` **no** comprueba si es el primer pago. `auditarLibro()` solo
detecta `payer_repetido` **después** de que el evento ya se escribió. Si el
Worker llama a `calcularDevengo()` en cada postback, pagará comisión para
siempre.

Hay que imponerlo en el servidor, antes de insertar:

```sql
-- Un solo devengo por referidor y comprador.
CREATE UNIQUE INDEX ux_devengo_payer
  ON referral_events(codigo, payer)
  WHERE tipo = 'devengo';
```

`referral_events` necesita una columna `payer` (hoy vive dentro del `payload`
JSON). Se añade para poder indexar la regla. Alternativa sin columna nueva:
`id = 'dev_' || codigo || '_' || lower(payer)` e insertar con
`ON CONFLICT(id) DO NOTHING`.

**Reembolsos:** el índice único impide volver a devengar al mismo comprador
después de un `anulado`. Si se quiere permitir, no borrar el evento (el libro es
append-only): usar una tabla `devengo_keys(codigo, payer)` que se limpia al
anular, o un flag `vigente` y un índice parcial. Decidirlo antes de producción;
cambiarlo después obliga a migrar el libro.

### 2.4 Vesting: 30 días, pero la constante no existe

No hay `DIAS_CONGELACION` en el código. La regla de 30 días es una convención
del programa, no una constante. Hay que crearla:

```ts
// src/referidos/libro.ts
export const DIAS_VESTING = 30;
```

Cron cada hora:

```ts
const corte = Math.floor(Date.now() / 1000) - DIAS_VESTING * 86_400;

const pendientes = await env.DB.prepare(`
  SELECT id FROM referral_events
  WHERE tipo = 'devengo' AND ts <= ?
`).bind(corte).all();

for (const row of pendientes.results) {
  await env.DB.prepare(`
    INSERT INTO referral_events (id, tipo, ref, ts, payload)
    VALUES (?, 'vesting', ?, ?, '{}')
    ON CONFLICT(id) DO NOTHING
  `).bind(`vest_${row.id}`, row.id, Math.floor(Date.now() / 1000)).run();
}
```

El `id` determinista (`vest_<devengo>`) hace el cron idempotente. Sin eso, dos
ejecuciones solapadas crean dos vesting y el saldo se duplica.

### 2.5 Pago del acumulado: manual primero, Payouts después

| Antes | Ahora |
|---|---|
| Comando manual con `--simular` | Panel admin o SQL contra D1 |
| Pago en USDT BEP-20 y confirmación con `txid_salida` | Igual |

**Empezar manual, automatizar después.** El dueño paga desde su wallet y
registra `txid_salida`; `auditoria.ts` ya rechaza un `txid_salida` repetido.

ATLOS tiene una **API de Payouts no-custodial** (`POST Wallet/SendToken`) que usa
una *allowance* ERC-20: no hay que entregar la clave privada, solo autorizar un
tope desde el panel. Solo funciona con tokens ERC-20/EVM, no con TRC-20; no
cobra comisión de salida (solo gas) y reintenta cada hora si falta saldo o
allowance.

Cuándo automatizar:

1. Cuando el volumen haga pesado el pago manual.
2. Con una *allowance* limitada y monitoreada, no ilimitada.
3. Con un paso de aprobación humana para lotes grandes.

El programa paga **solo BEP-20** (`red_pago: 'bep20'`, 18 decimales). BEP-20 es
EVM, así que encaja con Payouts; aun así, la wallet debe tener BNB para el gas.
Aunque una venta se cobre en TRC-20, el payout del referidor es BEP-20.

### 2.6 Snapshot: de archivo manual a endpoint

| Antes | Ahora |
|---|---|
| Un archivo `.klrsnap` generado a mano | `GET /api/referidos/snapshot` con JWT |
| Enviado por Telegram | Descargado desde la app |
| Verificado con P-256 | La misma verificación, sin cambios |

El Worker:

1. Carga los eventos del referidor.
2. Llama a `snapshotDe(codigo, eventos, ts)`.
3. Serializa el JSON de forma canónica.
4. Firma con ECDSA P-256 (`crypto.subtle.sign`), clave privada en un secret.
5. Devuelve `KLRSNP1.<payload>.<firma>`.

La app sigue verificando con `PUBKEY_JWK` y `leerSnapshot()`. **No hay que
cambiar el formato.**

**Rotación de clave:** si se cambia la clave P-256, los snapshots viejos dejan
de verificar. Hay que mantener la clave anterior al menos hasta que caduquen los
snapshots emitidos, o incluir un `kid` en el formato.

### 2.7 Comprobante manual: ya no es el camino principal

No existe `comprobante.ts` ni `comprobante-parse.ts` en el árbol. Si se quiere
un respaldo para pagos fuera de ATLOS, hay que escribirlo desde cero. Para el
flujo normal no hace falta: el pago llega por webhook y la atribución está en
`orders.ref`.

---

## 3. Esquema D1 para referidos

Comparte la base con el esquema de `monetizacion-saas-atlos.md` §7.3. Las
órdenes son **las mismas**: no crear una tabla `orders` distinta en cada
documento.

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE referrers (
  codigo            TEXT PRIMARY KEY,
  alias             TEXT NOT NULL,
  estado            TEXT NOT NULL DEFAULT 'prueba',  -- prueba|pago|suspendido
  modo              TEXT NOT NULL DEFAULT 'dias',    -- dias|usdt
  red_pago          TEXT NOT NULL DEFAULT 'bep20',
  direccion         TEXT,
  creado            INTEGER NOT NULL,
  cambio_direccion  INTEGER
);

-- First-touch de 90 días, por usuario o visitante anónimo.
CREATE TABLE referral_touches (
  visitor_id  TEXT PRIMARY KEY,
  codigo      TEXT NOT NULL REFERENCES referrers(codigo),
  first_seen  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL               -- first_seen + 90 días
);
CREATE INDEX idx_touches_codigo ON referral_touches(codigo, expires_at);
CREATE INDEX idx_touches_expira ON referral_touches(expires_at);

-- Libro append-only. `payer` se indexa para la regla de primer pago.
CREATE TABLE referral_events (
  id       TEXT PRIMARY KEY,
  tipo     TEXT NOT NULL,   -- devengo|vesting|aplicado|pago|anulado|expiracion
  codigo   TEXT,
  ref      TEXT,            -- id del devengo referenciado
  payer    TEXT,            -- solo en devengo
  ts       INTEGER NOT NULL,
  payload  TEXT NOT NULL    -- JSON con los campos restantes
);
CREATE INDEX idx_events_codigo ON referral_events(codigo, ts);
CREATE INDEX idx_events_ref    ON referral_events(ref);
CREATE INDEX idx_events_tipo   ON referral_events(tipo, ts);
CREATE UNIQUE INDEX ux_devengo_payer
  ON referral_events(codigo, payer)
  WHERE tipo = 'devengo';
```

**No duplicar saldos en SQL.** `reconstruir()` calcula el saldo desde los
eventos, igual que hoy. Si el volumen crece, se materializa
`referral_balances` en el cron, pero no al principio.

### 3.1 Tipos y dinero

- `amount_centavos INTEGER`, nunca `REAL`. La versión anterior usaba
  `amount REAL`, que es una mala práctica para dinero.
- `ts`, `created_at`, `expires_at`: segundos Unix (`INTEGER`).
- Los ids son `TEXT` (UUID v4); SQLite no tiene tipo `UUID`.
- La comisión se guarda en **USDT enteros** (`usdt`), como ya hace `dinero.ts`.

---

## 4. Reglas económicas reales

| Regla | Valor | Dónde vive |
|---|---|---|
| Comisión modo `usdt` | 20 % del **primer pago**, en USDT enteros | `dinero.ts` (cálculo); primer pago: Worker |
| Días por conversión (modo `dias`) | 5 en prueba, 5 en pago | `libro.ts` (`DIAS_PRUEBA`, `DIAS_PAGO`) |
| Topes anuales | 45 prueba, 90 pago | `libro.ts` (`TOPE_PRUEBA`, `TOPE_ANIO`) |
| Umbral de pago | 10 USDT | `dinero.ts` (`UMBRAL_USDT`) |
| Vesting | 30 días | **No existe**; añadir `DIAS_VESTING` |
| Atribución | First-touch, 90 días | D1 (`referral_touches`) |
| Días extra al comprador | 10 % del plan, mínimo 1 | `plans.ts` (`diasExtraReferido`) |
| Red de payout | BEP-20 | `libro.ts` (`red_pago: 'bep20'`) |

### 4.1 Días extra por plan (valores reales)

| Plan | Días del plan | Días extra |
|---|---|---|
| `1m` | 30 | 3 |
| `3m` | 90 | 9 |
| `6m` | 180 | 18 |
| `12m` | 365 | 36 |

### 4.2 El redondeo de la comisión cobra más del 20 % en algunos planes

`comisionUsdt()` usa `ceil(centavos × 20 / 10000)`. Resultado real:

| Plan | Precio | 20 % exacto | Comisión | Efectivo |
|---|---|---|---|---|
| `1m` | 9,99 | 1,998 | **2 USDT** | 20,02 % |
| `3m` | 25,47 | 5,094 | **6 USDT** | **23,56 %** |
| `6m` | 44,96 | 8,992 | **9 USDT** | 20,02 % |
| `12m` | 77,92 | 15,584 | **16 USDT** | 20,53 % |

En el plan de 3 meses se paga **0,91 USDT de más** por redondeo. Opciones:

1. Aceptarlo y documentarlo (simple).
2. Pagar en centavos y convertir a USDT solo al pagar (más justo).
3. Cambiar la comisión a `floor`, que paga de menos (peor para el referidor).

**Recomendación:** aceptarlo al principio y revisar cuando haya volumen. Si se
cambia, hacerlo en `dinero.ts` y actualizar `auditoria.ts`, que compara contra
`comisionUsdt()`.

---

## 5. Migración de datos existentes

No hay CLI de referidos. Si hay datos viejos en `licencias/*.jsonl`, hay que
escribir un script de una sola vez:

```bash
# 1. Ver el estado actual (script propio; no existe tools/referidos.mjs)
node scripts/exportar-referidos.mjs --dry-run

# 2. Generar SQL:
#    referidores.jsonl → INSERT INTO referrers
#    eventos.jsonl     → INSERT INTO referral_events
#    licencias.jsonl   → INSERT INTO orders (txid como atlos_transaction_id)
```

**Los saldos no se migran:** se recalculan desde los eventos con
`reconstruir()`. Eso garantiza que no haya divergencia.

**Cuidado con los ids:** si los eventos viejos no tienen `id` determinista, hay
que generarlo y conservar el `payer` para que el índice único no falle con
duplicados históricos. Limpiar duplicados **antes** de crear el índice.

---

## 6. Flujo completo (SaaS)

```
1. El referidor comparte https://klinario.app/?ref=KL-ABC123-X
2. La landing guarda el first-touch (90 días).
3. El comprador descarga el APK e instala (sin Google Play).
4. Al crear la orden, la app envía ref; el Worker valida y guarda orders.ref.
5. El comprador paga en el checkout de ATLOS.
6. ATLOS → POST /webhook/atlos con Signature.
7. El Worker verifica HMAC, idempotencia por TransactionId y monto.
8. Marca la orden paid y extiende el entitlement del comprador
   (+10 % de días si la orden tiene ref).
9. Si es el primer pago de ese payer para ese referidor:
   calcularDevengo() → referral_events (devengo).
10. Cron cada hora:
    - vesting de devengos con 30 días;
    - expiración de entitlements;
    - reconciliación con Transaction/List.
11. El referidor consulta GET /api/referidos/snapshot (JWT).
12. La app verifica la firma P-256 y muestra el saldo.
13. Con 10 USDT disponibles, el dueño paga manualmente y registra txid_salida.
```

---

## 7. Qué se elimina y qué se conserva

### Se elimina

- Atribución en IndexedDB (ya no existe `atribucion.ts`).
- Generación manual de `.klrsnap` (nunca existió como CLI; el Worker la asume).
- El supuesto `tools/referidos.mjs` como flujo principal (no existe).
- El comprobante manual como camino normal (no hay parser).
- La frase BIP39 como recuperación de cuenta (ver documento de monetización).

### Se conserva tal cual

- `codigo.ts` — generación y validación.
- `libro.ts` — reconstrucción de saldos y topes.
- `dinero.ts` — comisión y umbral.
- `auditoria.ts` — invariantes.
- `snapshot.ts` — estructura y verificación.
- `snapshot-archivo.ts` — verificación en la app.
- `enlace.ts` — enlaces y mensajes.
- `compartir.ts` — compartir en APK/PWA.
- `aviso.ts` — deep link a Telegram.
- `reintentos.ts` — backoff.

---

## 8. Ventajas del modelo

1. **Atribución verificable:** la orden nace con `ref` y el pago se verifica
   contra esa orden.
2. **Devengo automático:** sin CLI, sin revisar la cadena a mano.
3. **Un solo libro:** eventos en D1, no archivos editables.
4. **Auditoría programada:** cron diario con `auditarLibro()` y aviso por
   Telegram.
5. **Snapshot bajo demanda:** el referidor ve su saldo firmado.
6. **Cero cambios en la app para verificar:** misma `PUBKEY_JWK` y mismo
   `libro.ts`.

---

## 9. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Pérdida de eventos en D1 | Time Travel (7 días) + `wrangler d1 export` diario |
| Webhook duplicado | `postbacks.transaction_id` como PK |
| Devengo doble al mismo comprador | Índice único `(codigo, payer)` en `devengo` |
| Vesting duplicado | `id = vest_<devengo>` + `ON CONFLICT DO NOTHING` |
| Referidor suspendido | `calcularDevengo()` ya lo rechaza |
| Pago doble al referidor | `txid_salida` único; `auditoria.ts` lo detecta |
| Atribución perdida | El comprador puede escribir el código; queda en `orders.ref` |
| Clave P-256 en el Worker | Secret de Cloudflare; nunca en el repo |
| Allowance de payout ilimitada | Tope bajo, revisión periódica y revocación a 0 |
| Payout atascado por gas | Alertar saldo de BNB; ATLOS reintenta cada hora |
| Comisión por redondeo | Documentada en §4.2; revisar con volumen |
| Datos viejos duplicados | Limpiar antes de crear índices únicos |

---

## 10. Resumen

**El libro de referidos se muda de JSONL a D1 sin cambiar su lógica:
`libro.ts`, `codigo.ts`, `dinero.ts` y `auditoria.ts` se reutilizan tal cual; la
atribución pasa a `orders.ref`; el devengo y el vesting pasan a webhook y cron;
y el snapshot firmado pasa de archivo manual a endpoint. Lo que hay que añadir
es lo que hoy no existe: la regla de primer pago, la constante de vesting, el
generador de snapshots y el índice único que impide pagar dos veces.**

---

*Fin del documento.*

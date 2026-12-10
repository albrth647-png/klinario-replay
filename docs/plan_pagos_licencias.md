# Pagos, suscripción y licencias — arquitectura definitiva

> ⚠️ **Documento histórico — obsoleto (2026-12-09).** Describe el modelo de licencias `.lic` sin servidor, ya retirado. El sistema vigente es SaaS (cuenta + servidor en `klinario-saas/`, pagos ATLOS). Se conserva como registro histórico; no seguir sus instrucciones ni rutas (`src/license/**` ya no existe).
>
> Estado: **núcleo, emisor y UI de licencias implementados** (fases A-C de
> `docs/plan_implementacion_licencias.md`); quedan pruebas E2E y pulido de documentación.
> Este documento sigue siendo la especificación de referencia.
> Fecha de la investigación: 25 de noviembre de 2026. Última revisión: 27 de noviembre de 2026.
> Alcance: cobro en **USDT TRC-20 y USDT BEP-20**, suscripción **con vencimiento** de 1 / 3 / 6 / 12 meses,
> **sin servidor**, sin Play Store, sin fiat.
>
> **Decisiones cerradas por el dueño del producto:**
>
> 1. Suscripción **con expiración** (1, 3, 6 o 12 meses). No hay débito automático.
> 2. Arranque **100% sin servidor**: sitio estático + APK. Cero base de datos, cero backend.
> 3. Se cobra **USDT TRC-20 y USDT BEP-20**.
> 4. **Nada de Play Store** por ahora.
> 5. **Solo cripto**, nada de fiat.
> 6. Las direcciones de cobro son del dueño, y el par de claves se genera **en su máquina, en local**.

---

## 1. El problema real

Vender una app de escritorio/APK sin backend obliga a resolver cuatro cosas que un servidor
resolvería gratis:

| Lo que un servidor haría | Sin servidor hay que... |
|---|---|
| Registrar quién pagó | Leer el pago de la cadena |
| Impedir que un pago se use dos veces | Llevar un registro **local** de TXID usados |
| Saber cuándo vence | Meter la fecha **dentro** de un token firmado, o recalcularla desde el pago |
| Permitir que el usuario cambie de equipo | Darle un archivo portátil, firmado |

Y hay una quinta que **no** se resuelve y hay que decirlo desde el principio: **sin servidor no
existe revocación global**. Si un pago se filtra a dos equipos, nadie lo detecta. Se mitiga con
precio bajo y ventanas cortas, no se finge que está resuelto.

---

## 2. El teorema "elegí 2 de 3"

De estas tres propiedades, cualquier diseño sin servidor solo puede tener dos:

1. **Automático** — el usuario paga y la app se activa sola, sin que el vendedor intervenga.
2. **Portátil** — la licencia sobrevive a cambiar de equipo.
3. **Sin servidor** — no hay proceso encendido en ningún lado.

| Combinación | Qué se pierde | Cómo queda este plan |
|---|---|---|
| Automático + sin servidor | La portabilidad | La licencia vive atada a la máquina |
| Portátil + sin servidor | Lo automático | Alguien tiene que firmar el archivo |
| Automático + portátil | Lo de "sin servidor" | Hace falta un backend mínimo |

**Este plan usa las dos primeras vías a la vez**, porque no compiten: el pago on-chain da lo
automático, y el token firmado da la portabilidad. Lo que no se puede tener de ninguna manera es
"automático y portátil y sin servidor" al mismo tiempo, y por eso no se promete.

---

## 3. Arquitectura: dos canales, un mismo derecho de uso

```
                    ┌──────────────────────────────┐
   Paga USDT  ─────▶│ TRON (TRC-20) o BSC (BEP-20) │
   desde su wallet  └──────────────┬───────────────┘
                                   │ el usuario copia el TXID
                                   ▼
   ┌───────────────────────────────────────────────────────────┐
   │  App (navegador / APK / escritorio)                        │
   │                                                           │
   │  1. verifica el TXID contra la cadena  ──▶ modo A         │
   │  2. o importa un archivo .lic firmado  ──▶ modo B         │
   │  3. derecho de uso = el más lejano de los dos             │
   └───────────────────────────────────────────────────────────┘
```

- **Modo A — pago en la cadena (automático).** El usuario paga y pega el TXID. La app consulta
  la transacción en un nodo público, comprueba destino, monto y contrato, y calcula el vencimiento
  como `block_timestamp + días del plan`. No hace falta que el vendedor haga nada ni que esté
  despierto. **Este es el camino normal.**
- **Modo B — token firmado `.lic` (portátil).** El dueño corre un script en su máquina y entrega
  un archivo firmado con su clave privada. Sirve para: activar sin internet, atar la licencia a un
  equipo concreto, regalar licencias, reemplazar un equipo, o mover la licencia a otra máquina.

El derecho de uso es el máximo de ambos. Un usuario que solo compró en la cadena tiene modo A. Uno
que recibió un `.lic` tiene modo B. Uno que tiene los dos, tiene el mayor.

### Por qué el vendedor no firma cada pago

La cadena **ya firma**. Un TXID que transfiere USDT a tu dirección es una prueba que cualquiera
puede verificar, con la dirección pública como llave. Firmar además cada pago con la clave privada
sería trabajo manual por cada venta, y convertiría un proceso automático en una cola de espera.

La firma del vendedor se reserva para lo que la cadena no puede expresar: **atar a un equipo** y
**fechar sin red**.

---

## 4. Formato del token firmado

### 4.1 Estructura

```
KLR1.<base64url(payload)>.<base64url(firma)>
```

`payload` es JSON **canónico**: claves ordenadas alfabéticamente, sin espacios ni saltos de línea,
solo enteros y cadenas ASCII, codificado en UTF-8. Se firman **los bytes exactos** de ese JSON
(antes del base64url), nunca una reserialización: si el emisor y el verificador reserializan por su
cuenta, cualquier diferencia de orden de claves invalida la firma.

```json
{
  "v": 1,
  "pid": "klr-2026-11-0001",
  "plan": "12m",
  "days": 365,
  "issuedAt": 1795651200,
  "notBefore": 1795651200,
  "expiresAt": 1827187200,
  "hwid": "7f3c9a...e1",
  "pays": [
    { "net": "trc20", "txid": "b5c1...9f", "amount": "77920000", "at": 1795651180 }
  ]
}
```

| Campo | Para qué |
|---|---|
| `v` | Versión del formato. Cambiarla invalida tokens viejos a propósito. |
| `pid` | Identificador del pedido, para que el dueño lo cruce con su planilla. |
| `plan` / `days` | Plan comprado y días que agrega. |
| `issuedAt` / `notBefore` | Desde cuándo vale (evita tokens emitidos antes de tiempo). |
| `expiresAt` | Vencimiento absoluto, en segundos Unix. |
| `hwid` | Huella del equipo, opcional. Vacío = licencia portátil. |
| `pays` | Los TXID que la pagaron. Sirve de recibo y de anti-replay local. |

### 4.2 Algoritmo: ECDSA P-256

**P-256 (`prime256v1`) por defecto.** Razón concreta: `crypto.subtle` lo tiene en todos los
navegadores desde 2017, así que la verificación funciona igual en Chrome, WebView de Android y en
el navegador embebido de escritorio. Ed25519 es más corto y más rápido, pero no está en Safari ni
en navegadores anteriores a Chrome 137, y no vale la pena atarse a eso por 30 bytes.

### 4.3 La trampa de la firma: DER contra `r||s`

Node firma ECDSA en formato **DER**; WebCrypto espera **`r||s` en crudo (64 bytes)**. Si no se
alinea, la firma es válida criptográficamente y el verificador dice que no.

- Al firmar (Node): `crypto.sign('sha256', bytes, key, { dsaEncoding: 'ieee-p1363' })`
- Al verificar (navegador): `crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, firma64, bytes)`

Esto va con test propio: firmar un payload de prueba, verificar con `crypto.subtle` y comprobar que
un byte cambiado falla.

### 4.4 Dónde vive la clave pública

Embebida en el código como JWK (`src/license/pubkey.ts`). No es un secreto: es una clave pública.
El comentario del archivo lo dice para que nadie la confunda con un secreto y la "proteja" rompiendo
la verificación.

---

## 5. Generación y custodia de claves (local, del dueño)

`tools/claves.mjs`, se corre **una sola vez** en la máquina del dueño:

1. Genera el par P-256 con `node:crypto`.
2. Imprime la **pública** en JWK, lista para pegar en `src/license/pubkey.ts`.
3. Guarda la **privada** en `licencias/privada.jwk`, ruta que entra al `.gitignore` **antes** de
   generarla.

Reglas de custodia, sin excepciones:

- La privada **nunca** entra a git, ni a un commit, ni a un respaldo en la nube, ni a un chat.
- No se compila dentro del APK. Si la privada viaja en el binario, cualquiera emite licencias.
- Respaldo: un archivo cifrado en un medio físico, y la contraseña aparte.
- Si se pierde la privada: no se pueden emitir `.lic` nuevos, pero **los pagos on-chain siguen
  funcionando**, porque el modo A no depende de la clave. Perder la clave no mata el negocio.

Las **direcciones de cobro** son fijas y las aporta el dueño desde sus propias wallets (TRON y BSC
usan secp256k1). **No se derivan de la clave P-256 que firma los `.lic`**: son claves distintas y
`tools/claves.mjs` solo genera el par de firma. Este documento las deja como:

```
TRC-20: TKfYKV9XQAzNDUBAHPzawYvb9fnTpnoJzi
BEP-20: 0xe44B1391AbbcDF7579265B93AaA024810a5ECdcb
```

**Regla de oro:** la dirección de cobro se publica en el README, en la app y en el mensaje de
compra, y **no cambia nunca**. Cambiarla es el vector de fraude número uno: nadie puede distinguir
una dirección nueva legítima de una inyectada por un atacante.

---

## 6. Verificación TRC-20 (TRON)

### 6.1 Lo que hay que comprobar

| Comprobación | Valor |
|---|---|
| Contrato | `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t` — si el log viene de otro contrato, es un token falso con el mismo nombre |
| Destino | el `to` del evento `Transfer` es la dirección de cobro |
| Monto | `value` ≥ el precio del plan, en unidades mínimas |
| Decimales | **6** (10 USDT = `10000000`) |
| Resultado | `receipt.result == "SUCCESS"` |
| Confirmación | transacción **solidificada**, no solo incluida |
| Repetición | el TXID no está en el registro local |

### 6.2 Llamada

```
POST https://api.trongrid.io/wallet/gettransactioninfobyid
     { "value": "<txid>" }
POST https://api.trongrid.io/walletsolidity/gettransactioninfobyid
     { "value": "<txid>" }        ← solo devuelve si ya está solidificada
POST https://api.trongrid.io/wallet/gettransactionbyid
     { "value": "<txid>" }        ← para leer el timestamp del bloque
```

La respuesta trae `receipt.result`, `blockTimeStamp` y `log[]` con el evento `Transfer`
(`topics[0] = ddf252ad…`, `topics[1] = from`, `topics[2] = to`, `data = monto`).

### 6.3 Finalidad

TRON produce un bloque cada 3 s, pero "incluido" no es "final". Un bloque se considera
**solidificado** cuando lo confirman al menos 19 de los 27 superrepresentantes (≈70%), lo que lleva
alrededor de **1 minuto**. La cabeza solidificada va 18–20 bloques por detrás de la cabeza normal.

**Regla:** nunca acreditar con `gettransactioninfobyid`. Se usa `walletsolidity/…` o se reintenta
hasta que la transacción aparezca ahí. La UI dice "esperando confirmación (~1 min)", no "listo".

### 6.4 Límite de tasa sin key

TronGrid sin API key da **3 peticiones por segundo** (bajó de 10 a 3 en la v1.10.0, diciembre 2025)
y responde `429` con `allowed_rps(3)` más una suspensión de 5 s. Para esta app alcanza y sobra: una
compra son 2–3 llamadas, y el sondeo se hace cada 5 s como máximo. No se pide key porque el usuario
final nunca debe registrarse en nada.

---

## 7. Verificación BEP-20 (BNB Smart Chain)

### 7.1 La diferencia que rompe todo: 18 decimales

| Red | Contrato USDT | Decimales | 10 USDT en unidades mínimas |
|---|---|---|---|
| TRON | `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t` | **6** | `10000000` |
| BSC | `0x55d398326f99059fF775485246999027B3197955` | **18** | `10000000000000000000` |

Comprobado hoy contra el nodo público, sin key:

```
eth_call → decimals()  0x…12   → 18
eth_call → symbol()    0x…USDT → USDT
```

Si se reutiliza la lógica de TRON, se leen montos con un error de 10¹². **Prohibido** el `Number`
para montos: `1e18` supera `Number.MAX_SAFE_INTEGER`. Todo monto se maneja como `BigInt` y se
compara contra literales también `BigInt`.

### 7.2 No hay explorador gratis: se verifica el recibo

BscScan fue deprecado (diciembre 2025) y su reemplazo, Etherscan V2, marca BNB Smart Chain
(chainid 56) como **Paid Tier Only**: consultar cuentas y transacciones de BSC cuesta desde
**$49/mes**. Una API key gratuita responde:

```
"Free API access is not supported for this chain."
```

Así que la ruta de "indexar depósitos" está cerrada. La buena noticia es que **no hace falta**:

```
POST https://bsc-dataseed.bnbchain.org
     {"jsonrpc":"2.0","id":1,"method":"eth_getTransactionReceipt","params":["0x<txid>"]}
```

El recibo trae `status`, `blockNumber` y `logs[]`. Cada log de transferencia tiene
`address`, `topics[0..2]` y `data`. Se valida igual que en TRON, con dos diferencias:

- `address` se compara en minúsculas contra `0x55d3…7955`.
- `topics[2]` es la dirección destino rellenada a 32 bytes: se toman los **últimos 40 caracteres hex**.

### 7.3 Finalidad

BSC tiene finalidad determinista (**BEP-126**), hoy ~**0,65 s** en condiciones normales. El nodo
acepta el tag `"finalized"` (verificado hoy):

```
eth_getBlockByNumber("finalized", false)
```

**Regla:** se lee el número del bloque finalizado y se acepta la transacción solo si
`receipt.blockNumber <= finalizado`. Si no llegó, se reintenta cada 2 s hasta ~15 s. No se usan
"15 confirmaciones": es una regla vieja de cuando BSC tenía finalidad probabilística.

### 7.4 `eth_getLogs` está bloqueado en el nodo público

```
{"error":{"code":-32005,"message":"limit exceeded"}}
```

Consecuencia de diseño, no un detalle: **sin servidor no se puede "escuchar" la cadena**. El cliente
tiene que aportar el TXID. Eso hace que el flujo de compra tenga un paso manual (pagar → copiar el
hash → pegarlo), y ese paso es el precio de no tener backend.

### 7.5 CORS y "sin key"

Comprobado hoy con `curl` y cabecera `Origin`, en las dos redes:

| Endpoint | CORS | ¿Pide key? |
|---|---|---|
| `bsc-dataseed.bnbchain.org` | `access-control-allow-origin: *` | No |
| `api.trongrid.io` | `access-control-allow-origin: *` | No |

Sin esto, nada de este documento funcionaría desde un navegador. Con esto, se llama directo.

---

## 8. Precios y planes

Precio base: **9.99 USDT por 1 mes**. El descuento se aplica **sobre el total del período**, no
sobre la mensualidad: cuanto más largo el compromiso, mayor el porcentaje.

| Plan | Meses | Precio base | Descuento | **Total USDT** | Equivalente/mes |
|---|---|---|---|---|---|
| `1m` | 1 | 9.99 | — | **9.99** | 9.99 |
| `3m` | 3 | 29.97 | 15% | **25.47** | 8.49 |
| `6m` | 6 | 59.94 | 25% | **44.96** | 7.49 |
| `12m` | 12 | 119.88 | 35% | **77.92** | 6.49 |

Montos en unidades mínimas, calculados con enteros en centavos y redondeo al alza (medio centavo
hacia arriba). **Se hardcodean**; no se calculan en tiempo de ejecución con coma flotante.

| Plan | Centavos | TRC-20 (6 dec) | BEP-20 (18 dec) |
|---|---|---|---|
| `1m` | 999 | `9990000` | `9990000000000000000` |
| `3m` | 2547 | `25470000` | `25470000000000000000` |
| `6m` | 4496 | `44960000` | `44960000000000000000` |
| `12m` | 7792 | `77920000` | `77920000000000000000` |

**Criterio de aceptación del monto:** se acepta si lo recibido es **mayor o igual** al precio
exacto. Se rechaza por debajo sin tolerancia: la comisión la paga el que envía, así que lo que llega
es el monto íntegro. Si alguien manda de más, se acredita el plan igual y se anota la diferencia.

**Qué conviene recomendar en la UI:** BEP-20 es mucho más barato para el comprador (centavos contra
~$2 de TRON), pero TRC-20 concentra el 52,5% del supply de USDT: es lo que la gente ya tiene en el
bolsillo. Los dos botones van a la vista, sin jerarquía forzada, con el costo estimado al lado.

---

## 9. Flujo de compra, paso a paso

1. La app está en **modo prueba**. El usuario toca "Activar licencia".
2. Elige plan y red. La app muestra: dirección completa (**no truncada**), monto exacto, y el
   recordatorio de que la comisión de red la paga él.
3. El usuario paga desde su wallet. **Copia el hash de la transacción.**
4. Pega el hash en la app y toca "Verificar".
5. La app consulta la cadena (§6 o §7), muestra el progreso ("esperando finalidad") y, al
   confirmarse, calcula `base = max(block_timestamp, ahora, vencimientoActual)` y
   `expiresAt = base + días`.
6. Se guarda en el registro local: `{ txid, net, amount, plan, at, expiresAt }`; el `amount` es el
   real de la cadena y, si supera el precio, el excedente no se devuelve.
7. Listo. Sin cuenta, sin email, sin servidor.

**Si el usuario cierra la app antes de verificar:** el pago no se pierde. Al reabrir, la app ofrece
"Recuperar compra" y basta con volver a pegar el TXID. La cadena es el respaldo.

### Renovación

Comprar otro período **extiende** desde el vencimiento actual si todavía no venció, o desde ahora si
ya venció: `nuevoVencimiento = max(ahora, vencimientoActual) + días`. La app muestra la fecha
resultante **antes** de pedir el pago, para que no haya sorpresas.

### Recuperación en un equipo nuevo

1. Instala la app. Arranca en prueba, con la fecha de vencimiento visible como "sin licencia".
2. Opción "Ya compré": pega sus TXID (puede pegar varios, uno por línea). La app los verifica de
   nuevo contra la cadena y reconstruye el derecho de uso.
3. Opción "Importar archivo": abre el `.lic` que el dueño le envió.

Ninguna de las dos requiere que el vendedor esté disponible, salvo que el usuario haya perdido los
TXID y necesite un `.lic` nuevo.

---

## 10. Registro local, anti-replay y reloj

### 10.1 Registro de TXID

`licencias.json` en el almacenamiento de la app (IndexedDB en web/APK):

```json
{ "v": 1, "usados": ["b5c1…9f", "0x7a2e…31"], "maxVisto": 1795651200, "derecho": { "expiresAt": 1827187200 } }
```

Antes de aceptar un TXID: si ya está en `usados`, se rechaza con "esta transacción ya se usó en este
equipo". No es por desconfianza al usuario, es para que un error de copiado no se convierta en dos
licencias.

**Normalización.** El TXID se recorta y se pasa a minúsculas antes de comparar; el registro puede
guardarlo como `net:txid` (por ejemplo `bep20:0x…`) y la comparación ignora ese prefijo. Así el mismo
hash se detecta aunque el usuario lo pegue con mayúsculas, con espacios o con el prefijo de red.
El despachador de cadena exige `0x` + 64 hex en BEP-20 y 64 hex en TRC-20: una dirección `T…` pegada
por error se rechaza como formato inválido, no como pago.

### 10.2 Lo que el registro local **no** puede hacer

Un TXID válido usado en dos equipos distintos no se detecta. Ninguno de los dos sabe del otro.
Opciones reales:

| Mitigación | Costo | Veredicto |
|---|---|---|
| Backend con base de datos | Deja de ser sin servidor | Descartado para el arranque |
| Atar el pago a un `hwid` al verificar | Rompe la portabilidad | Solo en modo B |
| Precio bajo + ventanas cortas | Ninguno | **Elegido** |

Se documenta como riesgo asumido. Es el mismo trato que hacen las licencias *honor system* de los
proyectos indie: el que quiere piratear, piratea; el que quiere pagar, paga fácil.

### 10.3 Reloj hacia atrás

Retroceder la fecha del sistema alargaría la licencia. Se guarda `maxVisto` y, en cada arranque, si
`ahora < maxVisto - 86400`, la app avisa y usa `maxVisto` como fecha de referencia. No es
criptográfico, es un palo en la rueda; el que quiera hacer trampa tiene formas peores y más fáciles
(parchear el binario).

### 10.4 Modo prueba

Decidido: **7 días** desde la primera ejecución, con todas las funciones disponibles y un
aviso discreto del tiempo restante. El sistema de referidos cuelga de esta prueba: ver
`plan_referidos.md`. Al vencer, la app no se bloquea: pasa a modo lectura (sin
exportación ni fuentes premium). Bloquear de golpe genera reseñas de una estrella y no convierte a
nadie.

**Cerrado:** durante la prueba (7 días) todo está disponible, sin límites. Al vencer sin licencia la
app no se bloquea, pero entra en modo lectura: se pueden ver los datos ya importados, el gráfico
y el diario, y **no** se puede usar el replay, ni descargar datos nuevos, ni exportar el diario.
El coach no aparece, ni siquiera bloqueado. Con licencia, todo hasta el vencimiento.

---

## 11. Matriz de amenazas y qué no se puede defender

| Ataque | ¿Funciona? | Por qué | Mitigación |
|---|---|---|---|
| Parchear el chequeo en el binario | Sí | Cualquier esquema del lado del cliente es un costo, no un cerrojo | Nada serio: ofuscación mínima y no perder tiempo |
| Inventar un monto o un destino | No | Los datos salen de la cadena | — |
| Usar un TXID de otra red | No | Se valida el contrato y la red | Comprobar `net` antes de verificar |
| Reusar un TXID en el mismo equipo | No | Registro local | Rechazo explícito |
| Reusar un TXID en otro equipo | **Sí** | Sin servidor no hay vista global | Aceptado; precio bajo |
| Falsificar un `.lic` | No | Firma P-256 con clave privada fuera del binario | Clave privada nunca compilada |
| Copiar un `.lic` con `hwid` | No | El `hwid` no coincide | `hwid` solo en modo B; portátil deja `hwid` vacío |
| Cambiar la dirección de cobro en la app | Sí, si se puede | Es el vector más rentable | Dirección en el binario + en el README público; comparar y avisar si no coincide |
| Acreditar antes de la finalidad | Sí, y es un bug propio | Reorg de BSC o TRON | Esperar `finalized` / solidificado, siempre |
| Reenviar la respuesta del nodo (MITM) | Difícil | HTTPS | Se fija el dominio, no se acepta endpoint configurable por el usuario |

### Lo que no se hace

- **No** se empaqueta la clave privada. Ni ofuscada, ni "cifrada". Si está en el binario, está
  publicada.
- **No** se inventa un servidor de licencias "chiquito" para tapar el agujero del multi-equipo: es
  justamente la decisión 2.
- **No** se valida con `gettransactioninfobyid` en TRON ni con el recibo sin finalidad en BSC.
- **No** se usa `Number` con montos cripto.
- **No** se cambia la dirección de cobro nunca más.
- **No** se promete "imposible de piratear" en la landing. Se promete "fácil de pagar".

---

## 12. Plan de implementación

Estado (27-11-2026): **fases L0–L5 y fases A-C de `plan_implementacion_licencias.md` implementadas y
verificadas** (`npm run check` en verde con 263 tests, `tools/verificar.py` sin fallos). La clave
privada vive en `licencias/privada.jwk` (gitignored).

### Fase L0 — Claves y formato (sin tocar la UI) ✅ Hecho

| Archivo | Qué hace |
|---|---|
| `tools/claves.mjs` | Genera el par P-256, imprime la pública en JWK, guarda la privada en `licencias/` |
| `.gitignore` | `licencias/` **antes** de generar nada |
| `src/license/pubkey.ts` | JWK público, con comentario "esto es público" |
| `src/license/token.ts` | Canonicalización JSON, `base64url`, parseo y verificación de firma |
| `src/license/types.ts` | `Plan`, `Token`, `Registro`, `Derecho` |

Prueba de aceptación: firmar un payload de prueba con el script y verificarlo con `crypto.subtle`;
cambiar un byte y comprobar que falla.

### Fase L1 — Verificación de cadena ✅ Hecho

| Archivo | Qué hace |
|---|---|
| `src/license/chain/trc20.ts` | `gettransactioninfobyid` + `walletsolidity`, `BigInt`, 6 decimales |
| `src/license/chain/bep20.ts` | `eth_getTransactionReceipt`, `finalized`, `BigInt`, 18 decimales |
| `src/license/chain/index.ts` | Despacho por `net`, errores tipados (`FALTA_FINALIDAD`, `MONTO_BAJO`, `DESTINO_MAL`, `YA_USADO`) |

Prueba de aceptación: un TXID real de cada red, más cuatro casos negativos (monto bajo, destino
ajeno, TXID inexistente, TXID de otra red).

### Fase L2 — Derecho de uso y registro ✅ Hecho

| Archivo | Qué hace |
|---|---|
| `src/license/store.ts` | Registro en IndexedDB, store `meta`, clave `license`: `usados`, `pagos[]`, `maxVisto`, `firstRun`, `derecho` |
| `src/license/entitlement.ts` | `base = max(at, ahora, vencimientoActual)`, `base + días`, anti-replay `YA_USADO` |

Prueba de aceptación: renovar antes y después del vencimiento da la fecha esperada; TXID repetido se
rechaza.

### Fase L3 — Emisor de `.lic` ✅ Hecho

`tools/generar-licencia.mjs`: pide plan, `hwid` opcional y TXID (`0x`+64 hex en BEP-20 o 64 hex en
TRC-20; una dirección `T…` se rechaza). Con `--verificar` consulta la cadena y usa `pays.amount` y
`pays.at` reales; sin él, `at` es la fecha de emisión y el script lo avisa. `--issued-at` y
`--pago-at` permiten fijar la ventana. Firma con `dsaEncoding: 'ieee-p1363'` y escribe
`KLR1.….….lic`. La privada se lee de `licencias/` y nunca se imprime.

### Fase L4 — UI ✅ Hecho

`src/license/ui.ts`: modal con plan, red, dirección completa, monto exacto, campo de TXID, estados
(`esperando finalidad`, `activo hasta X`, `error`), BEP-20 por defecto, preview del nuevo
vencimiento, `Recuperar compra` con TXID pendiente y aviso de comisión. Al importar un `.lic` muestra
`issuedAt`, `notBefore`, `pays` y el equipo. Se conecta desde `src/main.ts`, sin tocar el motor de
replay.

### Fase L5 — Recuperación y cierre ✅ Hecho

"Ya compré" (pegar varios TXID), "Importar `.lic`", aviso de reloj alterado, y el texto del modo
prueba. Verificación final: `npm run build` en cero y `tools/verificar.py` sin fallos nuevos.

---

## 13. Bibliografía

**Comprobado con `curl` en esta sesión (25-11-2026):**

- `bsc-dataseed.bnbchain.org` → `eth_blockNumber` 200, `access-control-allow-origin: *`, sin key.
- `eth_call` `decimals()` sobre `0x55d398326f99059fF775485246999027B3197955` → `0x12` (18).
- `eth_call` `symbol()` → `USDT`.
- `eth_getBlockByNumber("finalized")` → responde con bloque.
- `eth_getLogs` en el nodo público → `{"code":-32005,"message":"limit exceeded"}`.
- `api.trongrid.io/wallet/getnowblock` → 200, `access-control-allow-origin: *`, sin key.

**Consultado y fechado:**

- Etherscan, *Rate Limits* y *Supported Chains* (docs.etherscan.io) — plan gratuito 3 rps / 100.000 al
  día, solo cadenas seleccionadas; BNB Smart Chain (chainid 56) como *Paid Tier Only*.
- Etherscan, *Set Up Your API Key* — toda petición requiere key; BSC fuera del plan gratuito.
- BNB Chain, *JSON-RPC Endpoint* (docs.bnbchain.org, 19-08-2026) — endpoints públicos, 10K/5min,
  `eth_getLogs` deshabilitado en los oficiales.
- BNB Chain Blog, *What Sub-Second Finality Means for BSC Settlement* (20-08-2026) — finalidad
  determinista ~0,65 s; usar el tag `finalized`; la regla de 15 confirmaciones está obsoleta.
- BEP-126 (*Fast Finality Mechanism*, github.com/bnb-chain/BEPs) — quórum de 2/3 de validadores.
- TronDealer, *Contratos verificados de USDT y USDC* (23-04-2026) — tabla de contratos y el aviso de
  los 18 decimales en BSC.
- bnb-explorer.com, *BEP-20 Token Explorer* (24-09-2026) y *How to Read a BSC Transaction*
  (24-09-2026) — contrato `0x55d3…7955`, 18 decimales, finalidad ~1 s.
- kot.cash, *USDT BEP20 Address vs Token Contract Address on BSC* (30-10-2026).
- txnod docs, *Supported chains* — 15 bloques por convención de exchange; el detalle de los 18
  decimales; nunca usar coma flotante.
- Bitquery, *Best BNB Chain Data APIs for Developers in 2026* (25-08-2026) — BscScan API deprecada en
  favor de Etherscan V2; BSC fuera del tier gratuito.
- flexe.io, *Blockchain Explorers 2026* (29-10-2026) — BscScan sin plan gratuito; desde 01-07-2026 el
  plan gratuito devuelve 1.000 registros por petición; overage desde 03-11-2026.
- Etherscan V2, `api.etherscan.io/v2/chainlist` — lista de cadenas sin key (mencionada en la doc).

**Investigación previa de esta misma sesión (resumen en el chat, no repetida aquí):** TronGrid v1.10.0
y el límite de 3 rps; finalidad de TRON (19 de 27 SRs, ~1 min); costos de transferencia de USDT por
red; cuota de Cloudflare Workers; y los proyectos open source de licenciamiento offline
(`tientran1234/offline-license`, `AnoRebel/licensing`, `tarasowski/indielicence`, `Laaaaksh/seatkey`,
`milonpatowary/license-guard`).

---

## 14. Decisiones cerradas antes de escribir código

1. ~~Direcciones de cobro (TRC-20 y BEP-20).~~ **Cerrado:** `TKfYKV9XQAzNDUBAHPzawYvb9fnTpnoJzi`
   (TRC-20) y `0xe44B1391AbbcDF7579265B93AaA024810a5ECdcb` (BEP-20). Viven en `src/license/config.ts`
   y no se derivan de la clave de firma.
2. ~~Qué desbloquea la licencia.~~ **Cerrado:** replay, descarga, exportación y coach; importar sigue
   permitido siempre (§10.4).
3. ~~Generar el par de claves.~~ **Cerrado:** pública en `src/license/pubkey.ts`; privada en
   `licencias/privada.jwk`, gitignored y nunca compilada.
4. ~~Decidir si el modo prueba es de 14 días o de 7.~~ **Cerrado: 7 días** (§10.4).

# Decisiones compartidas: identidad, firma y confianza

> Estado: decisiones de referencia para `plan_persistencia_durable.md`,
> `plan_miniservidor_panel.md` y `plan_ranking_verificable.md`.
> Si un plan contradice este documento, el plan está mal: se corrige aquí primero.

Los tres planes tocan las mismas tres cosas (quién es el equipo, cómo se firma y
de quién nos fiamos). Tener tres respuestas distintas era el mayor riesgo de la
revisión anterior; estas son las únicas.

## 1. Identidad

| Identificador | Qué es | Dónde vive | Sobrevive a |
|---|---|---|---|
| `install_id` | 32 hex aleatorios por instalación | `meta` de SQLite (migrado desde `localStorage`) | reinstalar **no**; restaurar backup **sí** |
| `ssaid` | `Settings.Secure.ANDROID_ID` (Android 8+) | se lee en cada arranque | reinstalar (misma signing key); **no** a factory reset |
| `hwid_equipo` | `machine-uid` (PC) / `ssaid` (Android), normalizado a 32 hex | se calcula | igual que su fuente |
| `hwid_licencia` | el que va dentro del `.lic` | `meta/license` | igual que `hwid_equipo` |
| `hwidLegacy` | el `localStorage` actual (`klinario.hwid`) | `meta/license` | se conserva para no invalidar `.lic` ya emitidos |

Reglas:

1. **La frase de recuperación no deriva el `hwid_licencia`.** La frase protege
   datos y respaldos; la licencia se ata al equipo. Si se derivara de la frase,
   una licencia "por equipo" viajaría con la frase y dejaría de ser por equipo.
2. **`install_id` no es identidad de licencia.** Es dedupe de latidos y de
   ranking. Se pierde al reinstalar y eso es correcto: el panel ve "misma
   máquina, instalación nueva".
3. **`hwid_licencia` = sha256("klinario/hwid/v1" ‖ id_equipo)` truncado a 16 B**
   (32 hex). Así Android y PC comparten formato y longitud, y el valor no expone
   el SSAID en claro dentro del `.lic`.
4. Los `.lic` emitidos con el `hwid` viejo siguen valiendo: `hwidLegacy` se
   compara además del nuevo durante la transición (una versión).

## 2. Bytes canónicos y firma

Hay **dos** esquemas, y cada uno tiene su nombre para que nadie los mezcle:

| Esquema | Módulo | Reglas | Uso |
|---|---|---|---|
| `canonicalToken` | `src/license/canonical.ts` | solo enteros y ASCII; claves ordenadas | token `.lic` (`KLR1`), ya desplegado |
| `canonicalSobre` | `src/comun/cripto.ts` (nuevo) | claves ordenadas, `JSON.stringify`, floats permitidos, sin `-0`/`NaN`/`Infinity`, arrays en orden | latido, manifiesto, bundle de ranking |

Reglas:

1. **Se firma el sobre exacto y el verificador no re-serializa.** `canonicalSobre`
   se implementa una vez en TypeScript y la usan app y herramientas Node; si
   algún día firma o verifica otro lenguaje, debe adoptar
   [RFC 8785 (JCS)](https://www.rfc-editor.org/rfc/rfc8785) o verificar los bytes
   recibidos tal cual. Nunca "parsear y volver a serializar" en otro runtime.
2. **Formato de firma: P-256, ECDSA/SHA-256, `ieee-p1363` (raw r‖s, 64 B),
   base64url.** No DER. `MEUCIQ…` es DER y no verifica con `crypto.subtle.verify`.
   `tools/referidos.mjs` ya firma así (`dsaEncoding: 'ieee-p1363'`).
3. **Claves y `kid`:** cada firma lleva `kid` (8 hex = sha256(pubkey)[0..8]).
   La app resuelve la pública por `kid`, nunca por una clave incluida en el sobre.
4. **La privada nunca está en el APK.** La app solo tiene públicas y su propia
   clave de dispositivo.

## 3. Modelo de confianza

```
app (offline)  ──firma──▶  latido  ──▶  PocketBase (ingesta tonta, sin cripto)
                                            │
                        cron Node (cripto real)├─ verifica firmas
                                            ├─ marca dispositivos
                                            └─ escribe manifiesto.json + .sig
app  ◀──descarga manifiesto──  /api/manifiesto.json   (estático, seq monotónico)
```

1. **PocketBase no firma ni verifica.** El JSVM (goja) no expone WebCrypto:
   `$security` solo tiene JWT, AES, HMAC y hashes. La cripto vive en un proceso
   Node (`tools/panel/*.mjs`) que corre en el mismo móvil.
2. **La ingesta es tonta y la verificación es asíncrona.** El hook valida forma,
   tamaño y límites, escribe `estado: 'pendiente'` y responde 202. El cron
   verifica la firma, fija la `pubkey` (TOFU) y marca `verificado`.
3. **La respuesta es un manifiesto firmado, no una firma por petición.** Se
   regenera cada 5 minutos o cuando cambia una revocación; la app aplica solo si
   `seq` es mayor que el guardado (anti-replay).
4. **La revocación es blanda.** Se aplica en el siguiente manifiesto exitoso; un
   cliente parcheado la ignora. Se dice en la UI y en el plan.
5. **Sin atestación no hay identidad fuerte.** `ssaid` es público y spoofable.
   Los planes no prometen límite duro de equipos ni unicidad de intentos; el
   ranking usa "declarado + DSR" y una liga local mientras no haya atestación.

## 4. Persistencia

1. **Dos bases:** `nucleo.db` (diario, licencia, meta, dibujos, coach) y
   `cache.db` (datasets y velas M1, re-descargable). El respaldo esencial solo
   incluye el núcleo.
2. **Las velas van en `BLOB`** con códec binario versionado, nunca en `TEXT`.
3. **La llave de datos se deriva de la frase** (Argon2id) y se envuelve con el
   Keystore/TPM; si se pierde la envoltura, la frase permite re-envolver sin
   re-cifrar.
4. **Auto Backup se usa, con reglas:** incluye `nucleo.db`, excluye `cache.db` y
   `app_webview`. Así no se choca con la cuota de 25 MB ni se respaldan datos de
   WebView que no hacen falta.

## 5. Orden de implementación

1. `docs/adr/` con estas decisiones (una página cada una) y este documento como
   índice.
2. Persistencia (plan 1) **antes** que latido y ranking: los otros dos se apoyan
   en `meta` y en el puerto de datos.
3. Latido (plan 2) antes que ranking: el registro de claves del ranking se
   alimenta de dispositivos ya verificados.

# Plan v4: app nativa Android + PC — durabilidad, recuperación y seguridad

> Estado: propuesta, sin implementar.
> Base: código real de `klinario-replay` + investigación de proyectos pequeños/indie en GitHub.
> Decisión de producto: la PWA queda fuera; se publica app Android y app PC.
> Decisiones de identidad, firma y confianza: `docs/decisiones_compartidas.md`.
>
> **Revisión v4 (5 dic 2026).** Cambios frente a v3:
> 1. Se corrige la premisa sobre Auto Backup: **sí incluye el perfil del WebView**
>    (`app_webview` cuelga de `root`), sujeto a la cuota de 25 MB y a reglas. La
>    razón para SQLite no es "el backup no lo respalda", sino cuota, cifrado y
>    restauración con llave.
> 2. Las velas pasan de `columns TEXT` a **`BLOB` con códec binario versionado**.
> 3. La base se parte en **`nucleo.db` + `cache.db`** (crítico vs re-descargable).
> 4. La identidad se separa: la frase deriva la **clave de datos**, no el
>    `hwid_licencia` (si no, la licencia "por equipo" viaja con la frase).
> 5. Se concreta Argon2id (no existe en WebCrypto) y el re-envolturaje de llave.
> 6. `allowBackup=true` con reglas explícitas (antes el plan se contradecía).
> 7. Se añade el puerto de `src/data/sources/m1store.ts`, que hoy también escribe
>    en IndexedDB y no estaba en la migración.

## 0. Resumen

La app tiene que cumplir "desinstalo y reinstalo y sigo". Eso exige tres cosas
que IndexedDB no da sola: una base que el usuario pueda **respaldar y abrir con
su frase**, un formato de datos que no infle el almacenamiento y una identidad
que sobreviva a la reinstalación.

- **SQLite nativo** (`@capacitor-community/sqlite` + SQLCipher en Android,
  `rusqlite` + SQLCipher en PC) con dos archivos: `nucleo.db` y `cache.db`.
- **Llave de datos** = `Argon2id(frase, salt)` + envoltura Keystore/TPM. La frase
  es la copia de seguridad de la llave; el Keystore es comodidad, no única copia.
- **Respaldo `.klrbak` v2** solo del núcleo (pequeño), con manifiesto de filas y
  AES-256-GCM.
- **Auto Backup** con reglas: incluye `nucleo.db`, excluye `cache.db` y
  `app_webview` para no gastar la cuota de 25 MB en datos re-descargables.
- **La prueba de 7 días no es exigible en local**: o se documenta como cortesía,
  o se quita. Play Integrity exige verificador: sin endpoint no hay atestación.

## 1. Hallazgos concretos (proyectos pequeños/indie, con código)

| Repo | Qué hace | Qué copiamos |
|---|---|---|
| `pixelnaitik/PathoMitra2` | App Android offline: SQLCipher (AES-256) con llave en Keystore, `localStorage` solo como caché, respaldos JSON, sin permiso de INTERNET | El patrón "DB cifrada + caché en localStorage" y el respaldo JSON/manual |
| `Cap-go/capacitor-fast-sql` | Plugin Capacitor con SQLCipher opcional (`net.zetetic:sqlcipher-android:4.13.0`), transacciones | Alternativa moderna al plugin community; API con `beginTransaction` |
| `capacitor-community/sqlite` | Plugin 7.0.3 (Capacitor 7) / 8.0.1 (Capacitor 8); SQLCipher desde 7.0.1; su README pone `allowBackup="false"` con cifrado | El plugin base Android y la advertencia de backup |
| `capawesome-team/capacitor-plugins` (secure-preferences) | Llave en Android Keystore; valores cifrados en SharedPreferences; **la llave del Keystore nunca se respalda** | Llave de dispositivo y la razón por la que el backup con Keystore no sirve |
| `thelemail/desktop-client` | SQLCipher + frase BIP39 + argon2 + hkdf + Keychain/Credential Manager | El patrón completo: frase → clave → DB cifrada |
| `stav/sheep-shure` | Tauri 2 + rusqlite + SQLCipher + Argon2 (local-first, sin nube) | Estructura Tauri con SQLCipher en Rust |
| `ProAnima/FocusNook` | Tauri 2 **desktop + Android** desde el mismo proyecto, bóvedas SQLite por perfil con SQLCipher | Prueba de que un solo stack Tauri cubre PC y Android |
| `yfloress/Sanctum` | Tauri + SQLCipher, respaldos cifrados con restore/rollback | Formato de respaldo con rollback |
| `ostefani/soirvu` | Tauri + SQLCipher + Argon2id + XChaCha20-Poly1305 + clave de recuperación | Clave de recuperación y slots de llave estilo LUKS |
| `razein97/tauri-plugin-rusqlite2` | Fork de `tauri-plugin-sql` con rusqlite, transacciones, migraciones y SQLCipher (**Android no probado por su autor**) | Plugin PC; en Android se asume riesgo |
| `tauri-plugin-sql-sqlcipher` | Fork comunitario "canónico" de SQLCipher para Tauri 2 | Alternativa drop-in; API igual + `?key=` |
| `Yu-Ren-NEU/Offline-License-Manager` | Licencias Ed25519 sin servidor; llave privada cifrada con Argon2id + AES-256-GCM; backups `.olmbackup` | Emisión/verificación offline y respaldo de la llave |
| `tientran1234/offline-license` | Tokens Ed25519, binding a máquina, detección de reloj, ~300 líneas, cero dependencias | Verificador fail-closed y watermark de reloj |
| `appootb/go-license` | `.lic` P-256; DeviceID = DMI UUID + machine-id + MACs; chequeo sysfs; watermark de tiempo | Binding de hardware en PC |
| `soulteary/grantseal` | Ed25519, Go, cero dependencias, fail-closed | Modelo de amenaza honesto |
| `hive-agi/hive-license` | Ed25519 + grace offline firmado por el emisor | Gracia offline sin servidor |
| `licenseseat/licenseseat-rust` | Plugin Tauri v2: machine files Ed25519 + AES-256-GCM, offline-first, `max_offline_days`, skew de reloj | Formato de "machine file" y política offline |
| `nealfennimore/cmmc` (docs/licensing.md) | Activación online, verificación offline, fingerprint = SHA-256(machine id + app id), **sin reloj de prueba en el cliente** | La decisión de no tener prueba local |
| `keygen-sh/keygen-relay` | Servidor on-premise offline con leases por nodo | Solo si algún día hay servidor |
| `reZach/secure-electron-license-keys` | Licencias offline para Electron (si eliges Electron en PC) | Alternativa si no hay Rust |

## 2. La trampa del respaldo (corregida)

La versión anterior decía que Auto Backup "no respalda el directorio del
WebView". **Es falso**: el backup se define por dominios (`root`, `file`,
`database`, `sharedpref`) y `app_webview` está bajo `root`, así que entra en el
respaldo (hasta 25 MB por app). Lo que sí es cierto:

```
Auto Backup restaura nucleo.db / app_webview
        │
        ├─ si la DB está cifrada con una llave del Keystore → el archivo llega
        │  y no se puede abrir (la llave no se respalda)          ← trampa real
        │
        └─ si se respalda también app_webview (IndexedDB/LocalStorage) y pesa
           más de 25 MB → el backup puede fallar **entero** y en silencio
```

Consecuencias de diseño:

1. La llave de la base se deriva de la **frase** (Argon2id), no del Keystore. El
   Keystore/TPM **envuelve** esa clave y firma; si se pierde, la frase la
   recupera y se re-envuelve sin re-cifrar.
2. El respaldo propio (`.klrbak`) es la vía principal; Auto Backup es la red de
   seguridad y **solo del núcleo**.
3. Se excluye `app_webview` de las reglas: la identidad (`install_id`,
   `hwidLegacy`) se migra a `meta` en SQLite, así no se depende de WebView para
   restaurar.
4. `allowBackup` **se deja en `true`** con reglas; ponerlo en `false` (lo que
   recomienda el plugin cuando cifras) elimina la red de seguridad. La regla del
   plugin se sigue en la parte que importa: no respaldar texto cifrado que no se
   pueda abrir.

## 3. Arquitectura recomendada

### 3.1 Stack

| Capa | Android | PC | Notas |
|---|---|---|---|
| Shell | Capacitor 7 (ya en `package.json`) | Tauri 2 | Una base TS; dos adaptadores |
| DB | `@capacitor-community/sqlite` 7.0.3 + SQLCipher (`sqlcipher-android`) | `rusqlite` con `bundled-sqlcipher-vendored-openssl`, o `tauri-plugin-rusqlite2` | El plugin oficial de Tauri no trae SQLCipher |
| Llave | `@capawesome-team/capacitor-secure-preferences` (Keystore) | crate `keyring` (Credential Manager/Keychain/libsecret) o Stronghold | Insiders en capawesome: valorar coste |
| Respaldo | SAF (`ACTION_CREATE_DOCUMENT`) + `@capacitor/share` | Diálogo Tauri + `app_data_dir` | Archivo `.klrbak` |
| Actualización | Play App Signing | `tauri-plugin-updater` (firma obligatoria, minisign) | En Android no hay updater propio: manda Play |
| Atestación | Play Integrity (necesita verificador) | Firma Authenticode/notarización | Sin verificador no hay atestación |

Riesgo asumido: `tauri-plugin-rusqlite2` no está probado en Android por su autor.
Si F1 en Android falla con Tauri, el plan B es **Capacitor en las dos
plataformas** (mismo plugin SQLite), no Electron.

### 3.2 Puerto de datos

```ts
// src/data/port.ts
export type Tabla =
  | 'datasets' | 'trades' | 'meta' | 'instruments'
  | 'm1blocks' | 'drawings' | 'coach_informes' | 'coach_indice';

export type Almacen = {
  abrir(): Promise<void>;
  get<T>(tabla: Tabla, clave: unknown): Promise<T | undefined>;
  put<T>(tabla: Tabla, valor: T): Promise<void>;
  add<T>(tabla: Tabla, valor: T): Promise<void>;
  delete(tabla: Tabla, clave: unknown): Promise<void>;
  getAll<T>(tabla: Tabla): Promise<T[]>;
  getAllPorIndice<T>(tabla: Tabla, indice: string, valor: unknown): Promise<T[]>;
  clear(tabla: Tabla): Promise<void>;
  getMeta<T>(clave: string): Promise<T | undefined>;
  setMeta(clave: string, valor: unknown): Promise<void>;
  actualizarMeta<T>(clave: string, decidir: (actual: T | undefined) => { valor: T; escribir: boolean }): Promise<T>;
  /** En SQLite no hace falta lista de tablas; se mantiene por compatibilidad. */
  transaccion<T>(tablas: Tabla[], fn: (tx: Almacen) => Promise<T>): Promise<T>;
  exportar(nivel: 'esencial' | 'completo'): Promise<Volcado>;
  importar(volcado: Volcado, modo: 'fusionar' | 'reemplazar'): Promise<void>;
};
```

Alcance real (verificado en código):

- `src/data/db.ts` expone **19 funciones** (no 18) y `actualizarMeta` está en la
  línea 399. Pasa a delegar en `almacen`.
- `src/license/store.ts` (`borrarRegistro`, línea 84) deja la transacción cruda y
  usa `delete('meta','license')`.
- `src/license/store.ts` y `src/referidos/atribucion.ts` ya usan
  `getMeta`/`setMeta`/`actualizarMeta`: no cambian de API.
- **`src/data/sources/m1store.ts` (líneas 203, 242, 247, 264, 274) escribe
  IndexedDB directamente** con `db()`. Es parte de la migración: `IndexedDbM1Store`
  implementa el puerto y `orchestrator.ts` deja de inyectarlo.
- Regla final: ningún módulo fuera de `src/data/{idb,sqlite}.ts` abre
  transacciones.

### 3.3 Esquema SQLite (v6)

Dos archivos:

- `nucleo.db`: `trades`, `meta`, `instruments`, `drawings`, `coach_informes`,
  `coach_indice`.
- `cache.db`: `datasets`, `m1blocks`.

Todas las tablas `STRICT`; `PRAGMA journal_mode=WAL`,
`synchronous=NORMAL`, `foreign_keys=ON`, y `PRAGMA user_version` como versión de
esquema.

| Store IDB | Tabla | Columnas |
|---|---|---|
| `datasets` | `datasets` | `symbol TEXT PRIMARY KEY, timeframe TEXT NOT NULL, count INTEGER NOT NULL, from_ts INTEGER, to_ts INTEGER, saved_at INTEGER, codec INTEGER NOT NULL, columns BLOB NOT NULL, quality TEXT` |
| `m1blocks` | `m1blocks` | `key TEXT PRIMARY KEY, symbol TEXT NOT NULL, from_ts INTEGER, to_ts INTEGER, codec INTEGER NOT NULL, bars BLOB NOT NULL` + índice `(symbol, from_ts)` |
| `trades` | `trades` | `id INTEGER PRIMARY KEY AUTOINCREMENT, symbol TEXT NOT NULL, side TEXT, entry REAL, ..., closed_at INTEGER` + índices `(symbol, closed_at)` y `(closed_at)` |
| `meta` | `meta` | `clave TEXT PRIMARY KEY, valor TEXT NOT NULL` (JSON pequeño) |
| `instruments` | `instruments` | `symbol TEXT PRIMARY KEY, spec TEXT NOT NULL, updated_at INTEGER` |
| `drawings` | `drawings` | `id TEXT PRIMARY KEY, symbol TEXT NOT NULL, timeframe TEXT, state TEXT NOT NULL, updated_at INTEGER` + índice `(symbol)` |
| `coach_informes` | `coach_informes` | `hash TEXT PRIMARY KEY, datos_hash TEXT NOT NULL, creado INTEGER, informe TEXT NOT NULL` + índice `(datos_hash)` |
| `coach_indice` | `coach_indice` | `datos_hash TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (datos_hash, hash)` |

#### Códec de velas (`codec`)

`columns` y `bars` **nunca** son JSON. Formato `KLRB1`:

```
magic "KLRB" (4 B) | ver (1 B) | dtype (1 B: 0=f32, 1=f64) | n (u32 BE)
t0 (i64 BE, ms) | dt (u32 BE, paso típico en ms)
tiempos: n-1 deltas zigzag varint (ms)
precios: 4 arrays (open, high, low, close) de n × dtype
volumen: n × f32
```

Orden de magnitud (a confirmar con test, no estimación de marketing):

| Serie | JSON/TEXT | KLRB1 f32 | KLRB1 f64 |
|---|---|---|---|
| 43.200 velas M1 (30 días) | ~4-5 MB | ~1,0 MB | ~1,7 MB |
| 1.000.000 velas | ~100 MB | ~23 MB | ~39 MB |

Cuentas: deltas de tiempo en varint (3 B), 4 precios × n × dtype, volumen f32.
`dtype=1` (f64) es el valor por defecto por precisión; `f32` es una opción por
dataset, nunca automática. El test de F1 sustituye estas cifras por las medidas.

#### Migración desde IndexedDB

- Por **lotes con checkpoint**, no una transacción única: con millones de velas,
  una sola transacción agota memoria y no se puede reanudar.
  `meta.migracion = { v: 1, hechos: [...], ultimo: { tabla, clave }, filas }`.
- Orden: `meta` (incluye `install_id` y `hwidLegacy` desde `localStorage`) →
  `instruments` → `trades` → `drawings` → `coach_*` → `datasets` → `m1blocks`.
- Al terminar: comparar conteos por tabla y `sha256` del volcado canónico
  (solo conteos + hashes de filas, no el contenido entero). Si coincide, marcar
  `meta.migrado_v6 = { de: 'idb', at, filas }` y dejar IndexedDB en solo lectura
  una versión.
- Si falla: no se borra IndexedDB; se arranca con el adaptador viejo y se
  reintenta en el siguiente arranque.

### 3.4 Identidad y llaves

| Pieza | Decisión |
|---|---|
| Frase | 12 palabras BIP39 (128 bits) al primer arranque; se muestra una vez, se verifica pidiendo 3 palabras al azar |
| Clave de datos | `Argon2id(frase, salt16)` con `m=19456 KiB, t=2, p=1` (OWASP) → 32 B |
| Clave de respaldo | Misma derivación, **salt propio por archivo** |
| Envoltura | Keystore/StrongBox (Android), TPM/DPAPI/Keychain (PC) |
| `hwid_licencia` | `sha256("klinario/hwid/v1" ‖ id_equipo)` truncado a 16 B; `id_equipo` = `machine-uid` (PC) o `ssaid` (Android) |
| `hwidLegacy` | El `localStorage` actual, conservado para no invalidar `.lic` |
| `install_id` | 32 hex aleatorios; dedupe de latidos/ranking, no identidad de licencia |

**Argon2id no existe en WebCrypto.** Hay que elegir implementación y decirlo en
el plan, no descubrirlo en F2:

1. Nativa en el plugin (si expone KDF) — preferible.
2. WASM (`argon2-browser` o similar) — portable, pero 19 MiB × t=2 en gama baja
   puede tardar segundos; hay que medirlo y mostrar progreso.
3. JS puro — descartado por rendimiento.

BIP39 necesita la lista de 2048 palabras (nuevo activo, licencia MIT del
estándar) y PBKDF2 (sí está en WebCrypto). El `salt` se guarda junto a la DB; la
frase **nunca**.

**Re-envolturaje (caso que faltaba):** si el Keystore se pierde pero la frase
existe, se deriva la misma clave de datos y se vuelve a envolver; no se re-cifra
la DB. Si la frase se pierde y el Keystore existe, la app sigue abriendo hasta
que se cierre la sesión de la llave; se avisa en Ajustes.

### 3.5 Respaldo `.klrbak` v2

```
KLRBAK2.<header_b64url>.<ciphertext_b64url>

header = {
  v: 2, esquema: 6, nivel: 'esencial' | 'completo',
  kdf: { id: 'argon2id', m: 19456, t: 2, p: 1, salt: b64url },
  cifrado: { id: 'aes-256-gcm', iv: b64url },
  manifiesto: { filas: { meta: 12, trades: 340, ... }, hash: sha256(canonicoSobre(filas)) }
}
AAD = header_b64url exacto (los bytes ASCII, no el objeto)
```

Reglas:

- **No hay `huella` circular.** La integridad la da el tag de GCM; el manifiesto
  (conteos + hash) sirve para detectar un import incompleto, no para autenticar.
- **Anti-downgrade:** al importar se exige `m >= 19456` y `t >= 2`; un header con
  parámetros más bajos se rechaza. `id` de KDF desconocido → rechazo.
- Exportar: escribir a temporal, releer, verificar que descifra y que los conteos
  coinciden, y mover al destino.
- Importar: verificar → previsualizar (nº de operaciones, licencia, fecha) →
  fusionar/reemplazar.
- Fusión: unión de `usados`, `maxVisto` mayor, `firstRun` menor (nunca reinicia
  la prueba), `derecho` con `expiresAt` mayor, atribución con `ts` menor, trades
  por `id`, `install_id` del archivo solo si el local no existe.
- Tope de tamaño: rechazar > 64 MB (un núcleo real no llega).

### 3.6 Restauración al reinstalar

| Plataforma | Qué pasa | Qué hace la app |
|---|---|---|
| PC | El directorio de datos sobrevive al instalador | Si hay datos, abre; si no, "restaurar" o "empezar de cero" |
| Android con backup | Auto Backup restaura `nucleo.db` (no `cache.db`) | Detecta DB, no puede abrirla sin clave y **pide la frase** |
| Android sin backup | No hay nada | "frase", "archivo", "TXID" o "cero" |
| Android con `.klrbak` | El usuario elige archivo por SAF | Importa con previsualización |

Reglas de Android:

- `android:allowBackup="true"`, `android:fullBackupContent="@xml/backup_rules"`,
  `android:dataExtractionRules="@xml/data_extraction_rules"` (API 31+).
- Incluir: `domain="database" path="nucleo.db"`.
- Excluir: `domain="database" path="cache.db"`, `domain="root" path="app_webview"`,
  `domain="cache"`, `domain="no_backup"`.
- Sin frase ni archivo no hay forma local de saber que hubo instalación previa:
  se dice en la UI. "Cero" es explícito, con doble confirmación y deja `reset` en
  `meta`.

## 4. Seguridad para el administrador

| Nivel | Qué | Cómo | Límite honesto |
|---|---|---|---|
| 1 | Ofuscación | R8/ProGuard; bundle minificado | Sube el coste, no impide parchear |
| 2 | Datos en reposo | SQLCipher + clave de la frase + Keystore/TPM para envolver | Protege los datos, no la licencia |
| 3 | Actualizaciones | Play App Signing; `tauri-plugin-updater` con minisign | No se puede empujar una actualización falsa |
| 4 | Atestación | Play Integrity: 10 000/día, requiere proyecto Cloud y **verificador** | Sin endpoint, no hay atestación |
| 5 | Licencia en servidor | Emisión/validación online, revocación, límite de equipos | Rompe "sin servidor" |

- Firma de licencias: hoy P-256 (`src/license/token.ts`, solo verifica; el
  firmador está en `tools/generar-licencia.mjs`). Añadir Ed25519 con `motor: 2`
  y `kid`, verificando ambos durante la transición.
- Llave privada del vendedor: cifrada con Argon2id + AES-256-GCM, fuera de git
  (`licencias/` ya está en `.gitignore`), en gestor de contraseñas/HSM.
- Watermark de reloj: `maxVisto` existe (`store.ts:26`); añadir marca persistida
  y tolerancia.
- **Auditoría obligatoria antes de firmar:** hoy `snapshot()` en
  `tools/referidos.mjs` firma sin llamar a `auditarLibro()`. F5 lo convierte en
  un paso previo que aborta la firma.

## 5. Fases y esfuerzo

| Fase | Días | Qué se hace | Aceptación |
|---|---|---|---|
| F0 Puerto y plataforma | 3 | `capacitor.config.ts`, `npx cap add android`, `src/data/port.ts` + `idb.ts`, esqueleto `sqlite.ts`; decidir Tauri vs Capacitor en PC | Builds Android/PC arrancan con el adaptador IDB |
| F1 SQLite nativo | 10 | Plugin Android, comandos Tauri, esquema v6 **STRICT**, códec KLRB1, **dos bases**, migración por lotes, `m1store.ts` al puerto | Mismos datos tras migrar; conteos y hash coinciden; tamaño medido |
| F2 Identidad | 5 | `frase.ts` (BIP39 + Argon2id + HKDF), bóveda Android/PC, `hwid_licencia` v1, migración `hwidLegacy`, `install_id` a `meta` | Misma frase → misma clave; `.lic` viejo sigue valiendo |
| F3 Respaldo | 4 | `KLRBAK2`, exportar/importar, SAF/diálogo, manifiesto de filas y anti-downgrade | Ida y vuelta con conteos idénticos; KDF degradado rechazado |
| F4 Restauración | 3 | `src/arranque/restaurar.ts`, 4 caminos, `recuperarPorTxid`, reglas de backup | Desinstalar/reinstalar Android y PC restaura (con y sin backup) |
| F5 Límites | 4 | Los 9 (ver §6) + auditoría obligatoria | Tests de regresión y de ataque |
| F6 Endurecimiento | 4 | Ed25519 v2, firma de updater, R8, llave del vendedor cifrada | Actualización no firmada rechazada; auditoría bloquea |
| F7 Pruebas | 3 | Matriz Android 10-16, Windows/macOS/Linux; borrado simulado; **prueba >25 MB** | Evidencia de wipe/restore y de cuota agotada |

Total ~36 días. Recorte mínimo: F0+F1+F2+F3+F4 (~25 d). F5-F7 separan
"duradero" de "seguro para cobrar".

## 6. Los 9 límites

| # | Corrección | Fase |
|---|---|---|
| 1 | `firstRun` no se reinicia; sin reloj de prueba en cliente (o cortesía documentada); reinicio explícito | F2/F5 |
| 2 | `hwid_licencia` desde equipo, no desde la frase; `''` deja de ser el modo silencioso | F2 |
| 3 | Snapshot con `libroHash`, `completo`/`parcial`; sin ancla externa no hay prueba de completitud | F5 |
| 4 | Pago manual se mantiene | — |
| 5 | `anulado` documentado como ajuste manual, no chargeback | Doc |
| 6 | Lista de RPC por red, fallback y reintento con backoff también en `RED` | F5 |
| 7 | `registrarVenta` contrasta `verificado.from` con el `payer`; la app toma `pago.from` | F5 |
| 8 | Un solo sistema de días (`--ref` consume devengos o exige `--aplicado`) | F5 |
| 9 | `auditarLibro` obligatorio antes de firmar; llave privada cifrada | F5/F6 |

## 7. Lo que este plan NO promete

- Android sin Auto Backup ni archivo: **se pierde**. Google puede no restaurar
  (otra cuenta, backup apagado, **cuota de 25 MB superada**, sin Play Services).
- PC si el usuario borra el directorio de datos: se pierde; el archivo es la salida.
- Sin servidor no hay límite de equipos exigible ni prueba de completitud del
  snapshot.
- Sin servidor no hay atestación verificable (Play Integrity exige backend).
- La prueba de 7 días en local es reiniciable por diseño.
- El bundle JS se sigue leyendo; la ofuscación sube el coste, no lo elimina.
- Argon2id en gama baja puede tardar segundos: se muestra progreso, no se
  esconde.
- `tauri-plugin-rusqlite2` no está probado en Android: hay riesgo de cambiar a
  Capacitor en PC.

## 8. Orden recomendado

1. **ADR + `decisiones_compartidas.md`** (una tarde): fija identidad, claves y
   quién se apoya en qué. Sin esto, F2 y los otros dos planes divergen.
2. F0 (puerto + `npx cap add android`): sin esto se implementa dos veces.
3. F1 (SQLite + códec + migración): es lo que hace verdad "desinstalo y reinstalo".
4. F2 (frase + identidad): es lo que hace que la DB y la licencia sobrevivan.
5. F3/F4 (respaldo y restauración): el flujo que usa el cliente.
6. F5 (límites), F6 (endurecimiento), F7 (evidencia).

## 9. Criterios ejecutables

Cada criterio en prosa se convierte en un comando; el plan no se acepta con
"funciona en mi móvil".

| Criterio | Comando / evidencia |
|---|---|
| Códec correcto y tamaño | `npm run test:codec` (ida/vuelta 1 M velas + tamaño medido) |
| Migración reanudable | `npm run test:migracion -- --matar-en 50` y reanudar |
| Backup íntegro | `npm run test:backup` (round-trip, truncado, KDF degradado) |
| Restauración | `npm run test:restaurar` (con backup, sin backup, archivo, cero) |
| `.lic` viejo válido | test con `hwidLegacy` y con `hwid` nuevo |
| Sin IDB fuera del puerto | `npm run fronteras` + grep de `indexedDB` fuera de `src/data` |
| Suite completa | `npx tsc --noEmit && npx vitest run` (hoy 91 archivos / 1027 tests; hay un rojo preexistente en `license-view-pendiente`) |

# Plan v2: ranking verificable de backtests — sin servidor propio, con reintentos

> Estado: propuesta, sin implementar.
> Base: código real de `klinario-replay` (revisado archivo por archivo) + investigación de
> proyectos indie y papers (noviembre–diciembre 2026).
> Decisión: el ranking **no guarda puntuaciones**: guarda **informes del coach** y los recalcula.
> Sin servidor propio: GitHub Actions es el verificador; el móvil solo exporta o publica.
> Firma y confianza: `docs/decisiones_compartidas.md`.
>
> **Revisión v2 (5 dic 2026).** Cambios frente a v1:
> 1. **La firma cubre el sobre completo** `{v, informe, equipo, intentos}`. v1 decía a la vez que
>    firmaba solo `informe` y que cubría `intentos`: era una contradicción explotable.
> 2. Se añade la **serie de resultados por operación (R)**: sin ella el DSR no es calculable
>    (el informe solo tiene `expectancy`, `profitFactor`, `aciertos` y `operaciones`).
> 3. `motor` sube a **3**, no a 2: `regla`, `datos.ref` y `serie` cambian el contenido hasheado.
> 4. El verificador **no puede importar los módulos del coach tal cual**: usan imports sin
>    extensión y Node exige `.ts`. Se resuelve con extensiones explícitas o build.
> 5. GitHub Actions desde forks **no puede escribir** `leaderboard/index.json`. Se separa
>    verificación (PR, solo lectura) de publicación (push a main).
> 6. La tabla de DSR declara `T` y la frecuencia; sin eso no es reproducible.
> 7. PBO/CSCV sale de R7: necesita la rejilla completa, no un informe.
> 8. `datos.ref` pasa a `{url, sha256, bytes}` con allowlist, tope y timeout.

## 0. Resumen

Un ranking de backtests se puede hacer sin servidor propio, pero **no enviando una puntuación**.
Se envía el **informe del coach** —que ya es canónico y ya lleva hash— y un verificador lo
**recalcula** con el mismo motor. Lo que falta es pequeño: la firma del sobre, los parámetros de
la regla, la referencia al dataset y la serie de resultados.

Lo que resuelve: ranking real, anti-trampa de operaciones imposibles y etiqueta honesta de
«declarado» frente a «verificado».

Lo que no resuelve: **los intentos ilimitados** (se declaran y se deflactan, o se registra el
inicio) y **la estrategia publicada** (commit-reveal, opcional).

## 1. Verificación contra el código: qué ya existe

Revisado: `src/coach/{informe,tipos,validar,azar,exportar}.ts`, `src/data/db.ts`,
`src/app/{ports,events}.ts`, `tools/verificar.py`, `docs/plan_coach_determinista.md`,
`package.json`.

**Hallazgo principal: el «bundle» del ranking ya existe casi entero.**

| Pieza del ranking | Dónde está hoy | Estado |
|---|---|---|
| Informe canónico | `coach/informe.ts` → `construirInforme()` | ✅ existe |
| Hash del informe | `InformeCoach.hash` sobre `base`, **sin** `creado` | ✅ existe |
| Hash de la serie completa | `InformeCoach.datos.hash` (`hashCanonico` de la serie) | ✅ existe |
| Hash del dibujo | `InformeCoach.dibujo.hash` + `dibujo.anclas[{bar, precio}]` | ✅ existe |
| Motor | `InformeCoach.motor` (= `veredicto.version`) | ✅ existe |
| Motor distinto | `InformeCoach.motor_distinto` (retirado con `.lic`; ver §1.1) | ⚠️ retirado |
| Semilla del bootstrap | `InformeCoach.seed` (= `veredicto.semillas.bootstrap`) | ✅ existe |
| Métricas | `metricas.{is,oos,total}` (`operaciones`, `expectancy`, `profitFactor`, `aciertos`) | ✅ existe |
| Puertas y controles | `puertas.{p1,p2,p3}`, `controles.percentil95` | ✅ existe |
| Hash canónico | `coach/azar.ts` → `hashCanonico`, `canonico` | ✅ existe |
| Reintentos | `referidos/reintentos.ts` → `conReintentos` | ✅ existe |
| Cola persistente | `data/db.ts` → `actualizarMeta` (línea 399) | ✅ existe |
| Node sobre TypeScript | `tools/referidos.mjs` ya importa `.ts` con Node 22.18+ | ✅ ya se usa |
| Verificador E2E | `tools/verificar.py` (Playwright, fases 0-5) | ✅ existe (no es este) |

Dos propiedades que ya sirven y no hay que construir:

1. **El hash del informe no depende del tiempo.** `construirInforme` calcula `hash` sobre `base`
   e incluye `creado` fuera. Dos informes del mismo dibujo, datos y motor dan el mismo hash otro
   día.
2. **Los módulos del coach son puros** (sin DOM, red, reloj ni `Math.random`). Un verificador en
   Node puede importarlos y recalcular.

### 1.1 Lo que falta (y por qué no es cosmético)

| Falta | Por qué | Dónde encaja |
|---|---|---|
| **Parámetros de la regla** | `inferencia.regla` es un string `familia\|entrada\|stop\|salida`; el verificador necesita el objeto `ParametrosEstrategia` | `InformeCoach.regla`; `motor` a **3** |
| **Serie de resultados (R)** | DSR y PBO necesitan la distribución de retornos; hoy solo hay agregados | `InformeCoach.serie = { n, r: number[] }` |
| **Referencia al dataset** | `datos.hash` prueba la serie, pero no permite descargarla | `InformeCoach.datos.ref = { url, sha256, bytes }` |
| **Firma del envío** | `InformeCoach.firma` es texto de la regla, **no** firma criptográfica | sobre `{v, informe, equipo, intentos}` |
| **Número de intentos** | Sin él, el ranking mide suerte | dentro del sobre firmado |
| **Cola y publicación** | Publicar puede fallar sin red | `meta` + `reintentos.ts` |

Ninguna de estas piezas toca `datasets`, `trades`, `instruments` ni `coach_*`: **no hay migración
de base de datos** y `DB_VERSION` sigue en 5.

## 2. El sobre firmado

```jsonc
// KLR-ENTRENAMIENTO v3 · informe + lo que el verificador necesita
{
  "v": 3,
  "equipo": { "ssaid": "9774d56d682e549c", "os": "android" },  // o hwid en PC
  "intentos": 37,
  "payload_b64": "<base64url de canonicalSobre({ informe, equipo, intentos })>",
  "firma_equipo": "<base64url, P-256 ieee-p1363>",
  "kid": "9f3c1a2b",
  "informe": {
    "motor": 3,
    "creado": 0,
    "datos": { "simbolo": "EURUSD", "tf": "5m", "desde": 0, "hasta": 0, "barras": 0,
               "hash": "…", "ref": { "url": "https://…", "sha256": "…", "bytes": 0 } },
    "dibujo": { "tipo": "trendLine", "anclas": [{ "bar": 0, "precio": 0 }], "hash": "…" },
    "regla": { "familia": "F1", "entrada": "…", "stop": "…", "salida": "…" },
    "serie": { "n": 340, "r": [1.2, -1, 0.4] },
    "firma": "TEND|dir=alcista|…",
    "inferencia": { "cobertura": 0, "explicadas": 0, "operaciones": 340, "regla": "…" },
    "puertas": {}, "estado": "valida",
    "metricas": {}, "hallazgos": [], "seed": 123,
    "hash": "…"
  }
}
```

Reglas del formato:

1. **Se firma el sobre completo**: `{ informe, equipo, intentos }`. Nada de "la firma cubre
   `informe`" y "`intentos` va dentro" a la vez: o está dentro del sobre o no está firmado.
2. **Se firma `payload_b64` y el verificador no re-serializa.** Verifica los bytes, luego parsea.
   Así no dependemos de cómo formatea floats otro runtime. El `informe` de fuera del sobre es
   informativo: el verificador usa **el del `payload_b64`** y rechaza si no coinciden.
3. **`equipo` e `intentos` no entran en el hash del informe** (es del análisis), pero **sí en la
   firma** (son del envío). Cambiar cualquiera invalida la firma.
4. **Tamaño:** sin `serie`, ~1-2 KB. Con 340 operaciones en R, +~1,5 KB. Objetivo: **≤ 2 KB para
   QR** (el máximo real en byte mode es 2 953 B) y ≤ 8 KB para archivo. Se mide en R5.

### 2.1 Cambio de `motor` a 3

Añadir `regla`, `datos.ref` y `serie` cambia el contenido hasheado, así que es un **informe v3**:

- `motor` sube a **3** en `construirInforme` (`analisis.veredicto.version`).
- Los informes v1/v2 siguen mostrándose, pero **no entran al ranking**: el verificador los marca
  `motor_antiguo` en vez de recalcularlos a ciegas.

## 3. El verificador

`tools/verificar-entrenamiento.mjs`, con el mismo Node que ya ejecuta `tools/referidos.mjs`
(22.18+, type stripping por defecto), **sin dependencias extra**.

### 3.1 El bloqueo de los imports (y su arreglo)

`src/coach/informe.ts` importa `'../data/csv'`, `'./azar'`, `'./geometria'`, `'./validar'`
**sin extensión**. Node ESM exige la extensión (`./azar.ts`) aunque el archivo sea `.ts`. Por eso
`token.ts` ya usa `.ts` y lo documenta.

Opciones, en orden de preferencia:

1. Añadir `.ts` a los imports de valor de `src/coach/*` (los `import type` se eliminan solos).
   Es mecánico y deja el verificador sin build.
2. Compilar el verificador con `esbuild`/`tsc` antes de correrlo (añade un paso y una dependencia).
3. Usar `tsx` (ya instalado global en el equipo del dueño, pero no en CI).

Se elige **1**: el repo ya tiene el precedente y así el verificador corre con `node` a secas.

### 3.2 Pasos (cada uno puede rechazar)

1. **Forma y tamaño.** JSON válido, ≤ 8 KB, `v === 3`, sin campos extraños.
2. **Registro de claves.** `kid` → clave pública del **registro versionado**
   (`tools/claves/registro.json`), nunca una clave del sobre. El registro se mergea con revisión
   y branch protection.
3. **Firma.** Verificar `payload_b64` con `firma_equipo` y la clave del registro.
4. **Hash del informe.** Se recalcula sobre el objeto sin `creado` ni `referido`
   ni `hash` (los mismos campos que usa `construirInforme` para `base`) y se compara con
   `informe.hash`. Es prueba de integridad, no de autoría: el hash es público.
5. **Dataset.** `informe.datos.ref` → descarga con **allowlist, tope de 20 MB, timeout 20 s y sin
   redirecciones a IP privadas**, y comprueba `sha256` y `bytes`. Si no coincide → `rechazado`.
6. **Motor.** `informe.motor === 3`. Si no, `motor_antiguo`, no se recalcula.
7. **Recálculo.** Se rehace el análisis con `dibujo.anclas`, `informe.regla` y `seed`, y se
   compara **exacto**: `metricas`, `puertas`, `controles`, `estado`, `hash`. Cualquier diferencia
   → `rechazado` con el diff (`expectancy 0.42 claimed, 0.31 replayed`).
8. **Coherencia barata.** `metricas.total.operaciones === serie.n`; `sum(serie.r) ≈ expectancy ×
   n` (tolerancia 1e-6); `profitFactor` y `expectancy` con el signo coherente con `estado`.
9. **DSR.** Se calcula con `serie.r` y `T = serie.n` (ver §4.2). Se escribe, no se usa para
   rechazar.

Veredicto:

```jsonc
{
  "hash": "…", "estado": "verificado",     // verificado | rechazado | motor_antiguo
  "motivo": null,
  "diff": null,
  "dsr": 0.94, "sr": 1.5, "t": 340, "intentos": 37,
  "verificador": { "sha": "<commit>", "node": "22.18.0", "motor": 3 },
  "dataset": { "sha256": "…", "bytes": 123456 },
  "origen": "github_actions",
  "run_id": "123456789"
}
```

Regla de honestidad: el verificador **nunca** dice «este backtest es bueno», dice «**este informe
es el que corresponde a este dataset, este dibujo y este motor**». La calidad la miden las
métricas, no el verificador.

## 4. El ranking

### 4.1 GitHub Actions: verificar y publicar son dos trabajos

```
app → sobre firmado → PR a leaderboard/entradas/<hash>.json
        │
        ├─ workflow "verificar" (pull_request, GITHUB_TOKEN read-only)
        │    ├ corre tools/verificar-entrenamiento.mjs
        │    ├ escribe el veredicto en $GITHUB_STEP_SUMMARY (no comenta, no escribe el repo)
        │    └ sube el veredicto como artifact
        │
        └─ merge por un maintainer
              ↓
        workflow "publicar" (push a main, contents: write)
             ├ re-verifica todas las entradas
             └ regenera leaderboard/index.json
```

Por qué así:

- En `pull_request` desde un fork, `GITHUB_TOKEN` es **read-only** y no hay secretos: no se puede
  escribir `index.json` ni comentar. Intentar hacerlo con `pull_request_target` es el patrón
  clásico de "pwn request", y `actions/checkout` v7 se niega a traer código del fork en ese
  evento.
- La verificación en el PR deja evidencia (artifact + summary) y el merge es el acto de confianza.
- El índice se genera **después**, desde `main`, con el mismo verificador. Nunca se edita a mano.
- Un archivo por entrada, nombre = `hash` → dedupe. Si ya existe una entrada con ese `hash` y
  **otro `equipo`**, se rechaza (evita re-atribuir el mismo informe).

Dos niveles, etiquetados en la fila: `verificado` (recalculado en CI) y `declarado`
(`self_reported`). No se mezclan.

### 4.2 Intentos y DSR (con `T` declarado)

| Mecanismo | Cómo | Coste | Qué resuelve |
|---|---|---|---|
| **Declarar y deflactar** | `intentos: N` **firmado**; el verificador calcula DSR | Cero infra | Etiqueta honesta: «mejor de 37 intentos» |
| **Compromiso previo** | `commit = sha256(params ‖ nonce)` publicado antes de simular; se revela al enviar | Cero infra | Detecta al que declara 1 intento tras 100 pruebas |
| **Un envío por identidad** | Un solo sobre por `ssaid`/`hwid` y dataset | Necesita estado compartido | Elimina «pruebo 100 y mando la mejor», si hay atestación |

Fórmula ([Bailey & López de Prado, 2014](https://www.davidhbailey.com/dhbpapers/backtest-prob.pdf)),
con retornos gaussianos:

```
SR0 = sqrt(V) · [(1-γ)·Φ⁻¹(1-1/N) + γ·Φ⁻¹(1-1/(N·e))],  γ = 0.5772
V   = (1 + 0.5·SR²) / (T-1)
DSR = Φ( (SR - SR0) · sqrt(T-1) / sqrt(1 + 0.5·SR²) )
```

`SR` = Sharpe **anualizado**, `T` = **número de observaciones anuales** (años). La tabla ilustra
la sensibilidad a `T`; por eso `T` va en la fila, no en una nota al pie:

| Intentos `N` | DSR con SR=1.5, T=5 | DSR con SR=1.5, T=10 |
|---|---|---|
| 1 | 0.98 | 0.999 |
| 10 | 0.69 | 0.94 |
| 100 | 0.32 | 0.71 |
| 1 000 | 0.11 | 0.43 |

Lectura: con 5 años de datos, un Sharpe de 1.5 tras 100 intentos es indistinguible de suerte
(0.32); con 10 años aún se sostiene (0.71). **La tabla de v1 (0.94/0.70/0.39 con «5 años») no era
reproducible**: correspondía a `T≈10`, no a 5.

En la implementación, `T` y `SR` se calculan de `serie.r` (Sharpe por operación y `T = n`) y se
publican ambos; la anualización, si se muestra, se declara aparte.

Regla del plan: **el ranking ordena por DSR, no por Sharpe.** Un Sharpe de 3 con 1 000 intentos
pierde contra un Sharpe de 1.2 con 1 intento.

**PBO/CSCV no entra en R7.** Requiere la matriz de retornos de **toda la rejilla de parámetros**,
no un informe. Si algún día se quiere, es una fase aparte que re-ejecuta la rejilla y publica la
matriz.

### 4.3 Orden y columnas

| Columna | Origen |
|---|---|
| DSR | calculado con `serie.r`, `T` e `intentos` |
| Sharpe (por operación y anualizado) | `serie.r` |
| Expectancy total | `metricas.total.expectancy` |
| Profit factor | `metricas.total.profitFactor` |
| Operaciones | `metricas.total.operaciones` (+ IS/OOS) |
| Estado del veredicto | `estado` |
| Intentos | `intentos` (visible siempre) |
| Origen | `verificado` / `declarado` |
| Procedencia | `verificador.sha`, `run_id` |

## 5. Publicación con reintentos

### 5.1 Ruta A (cero red): archivo, link o QR

- Exporta el sobre (~2-4 KB) a archivo, a un enlace con el sobre en el fragmento, o a un QR.
- El QR encodea el **JSON crudo** (no gzip): el máximo en byte mode es **2 953 B** (v40-L), así
  que el objetivo es **~2 KB** y 4 KB **no cabe**. Con base64 en URL, +33 %. Se mide en R5 y se
  recorta `serie` si hace falta (p. ej. las últimas 500 operaciones, declarando `n`).
- No hay reintentos porque no hay red implicada.

### 5.2 Ruta B (con endpoint): POST firmado con cola y reintentos

- `POST {KLINARIO_RANKING_URL}/entradas` con el sobre firmado.
- Sin red, el sobre se guarda en `meta` y se reintenta; nunca se pierde una entrada.
- Endpoint de **solo alta** y **sin secreto en el APK**: la autenticación es la firma del
  dispositivo (y el registro de claves).
- Dedupe por `hash`; si llega el mismo `hash` con otro `equipo`, se rechaza.

### 5.3 Cola, reutilizando lo que ya existe

```ts
// src/ranking/cola.ts — mismo patrón que referidos/atribucion.ts
import { actualizarMeta, getMeta } from '../data/db';
import { conReintentos } from '../referidos/reintentos.ts';

export const CLAVE_COLA = 'rankingCola';       // un solo registro (last-wins)
export const CLAVE_EVENTOS = 'rankingEventos'; // append-only
```

`actualizarMeta` lee y escribe en una transacción; el sobre es idempotente por `hash`; la cola se
compacta (un registro) y los eventos van aparte.

### 5.4 Tabla de reintentos (entre arranques)

| Intento | Espera | Acumulado |
|---|---|---|
| 0 | 0 (al abrir) | 0 |
| 1 | 2 min ±25 % | 2 min |
| 2 | 10 min ±25 % | 12 min |
| 3 | 30 min ±25 % | 42 min |
| 4 | 2 h ±25 % | ~2.7 h |
| 5 | 6 h ±25 % | ~8.7 h |
| 6 | 12 h ±25 % | ~20.7 h |
| 7+ | 24 h ±25 % | cada día |

Tope **60 días**; después se descarta y se cuenta `rankingDescartados`. Transitorios (sin red,
408/429/5xx, túnel) → reintentar; permanentes (400/413/422/401/403) → `descartado` con motivo.

### 5.5 Integración en el arranque

Tras `atribuirDesdeEnlace`, sin lanzar nunca:

```ts
void ctx.ranking.enviarPendientes().catch(() => undefined);
```

`RankingApi`: `enviarPendientes(): Promise<void>`, `enCola(): Promise<number>`.
Hecho nuevo: `'ranking:changed': { enCola: number; verificado: boolean }`.

## 6. Privacidad y commit-reveal (opcional)

Publicar el informe **no publica la estrategia**: lleva el dibujo, la regla y las métricas, no la
lista de operaciones. Con `serie.r` se publica la distribución de resultados, no las entradas.

Si algún día se publica también el registro de operaciones:

- `commitment = SHA-256(acciones ‖ nonce)`, con revelación posterior.
- Avisos que casi nadie cuenta: el **ataque del último en revelar** y que **no resuelve el "mejor
  de N"** si los intentos son gratis.
- Por eso `realmir` acepta **un solo compromiso por identidad** antes del cierre.

## 7. Lo que este diseño no hace

- **No impide un cliente parcheado.** Si el informe se puede fabricar sin recálculo, el verificador
  lo rechaza; si el atacante **reproduce bien** el motor, el resultado es válido por definición.
- **No impide los intentos** salvo declarándolos (DSR) o con estado compartido.
- **No es «tiempo real».** Se actualiza cuando corre la Action.
- **No verifica un dataset privado.** Sin `ref` accesible, queda `declarado`.
- **No sustituye el pago.**
- **No da un ranking P2P directo.** Entre móviles no hay conexión: archivo/QR/PR.
- **No resiste Sybil sin atestación.** `ssaid` es público; una identidad nueva es gratis.

## 8. Fases

| Fase | Qué | Archivos | Verificación |
|---|---|---|---|
| **R0** | Cripto común + tipos del sobre (v3) | `src/comun/cripto.ts`, `src/ranking/tipos.ts`, `app/ports.ts`, `app/events.ts` | `tests/ranking-tipos.test.ts` |
| **R1** | `regla`, `datos.ref`, `serie`; `motor` a 3 | `src/coach/informe.ts`, `src/coach/tipos.ts` | `tests/coach-informe.test.ts` (hash estable; v1/v2 se leen) |
| **R2** | Firma del sobre completo | `src/ranking/firma.ts`, `src/license/equipo.ts` | `tests/ranking-firma.test.ts` (cambiar `intentos` invalida) |
| **R3** | Verificador Node | `tools/verificar-entrenamiento.mjs`, `tools/claves/registro.json`; **extensiones `.ts` en `src/coach`** | `node tools/verificar-entrenamiento.mjs <sobre>` |
| **R4** | Cola y reintentos | `src/ranking/{cola,enviar}.ts` | `tests/ranking-cola.test.ts` |
| **R5** | Exportar: archivo, link y QR (medir tamaño) | `src/ranking/exportar.ts` | `tests/ranking-exportar.test.ts` (≤ 2 KB QR, ≤ 8 KB archivo) |
| **R6** | Actions: verificar (PR) + publicar (push) | `.github/workflows/verificar-entrenamiento.yml`, `publicar-ranking.yml`, `leaderboard/` | PR de prueba: válido y rechazado |
| **R7** | DSR con `T` y `serie` | `src/ranking/dsr.ts` | `tests/ranking-dsr.test.ts` (tabla §4.2) |

Estimación: ~8 días. **R3 y R6 son el núcleo.**

## 9. Criterios de aceptación

1. Un byte cambiado en `informe` → `rechazado` por firma; el ranking no cambia.
2. Cambiar `intentos` o `equipo` **también** invalida la firma (hoy v1 no lo cubría).
3. Un sobre firmado con la clave de otro equipo → `rechazado` (clave resuelta por `kid` en el
   registro).
4. `datos.hash` que no coincide con la serie descargada → `rechazado`.
5. `metricas` alteradas con hash recalculado → `rechazado` por recálculo, con diff exacto.
6. `motor` anterior → `motor_antiguo`, no se recalcula, no entra.
7. Mismo `hash` dos veces → una sola fila; mismo `hash` con otro `equipo` → rechazado.
8. Sin red, el envío queda en cola; al abrir con red se envía una vez.
9. El ranking ordena por DSR con `intentos` y `T` visibles; un Sharpe alto con 1 000 intentos no
   queda primero.
10. Un informe v1/v2 sigue mostrándose, marcado `motor_antiguo`.
11. `DB_VERSION` sigue en 5; `npx tsc --noEmit` limpio y `npx vitest run` verde. **Línea base
    real:** 91 archivos, 1027 tests, 1 rojo preexistente (`license-view-pendiente`).
12. El workflow de PR **no** intenta escribir en el repo y deja el veredicto en el summary y el
    artifact.

## 10. Riesgos y plan B

| Riesgo | Probable | Plan B |
|---|---|---|
| El dataset de origen desaparece | Media | Adjuntar CSV (≤ 20 MB) al artifact; si no, `declarado` |
| Cambia `PaperExecutionAdapter` y el recálculo no coincide | Media | `motor` obligatorio; los viejos quedan `motor_antiguo` |
| Intentos sin declarar | Alta | `intentos` firmado + DSR; sin estado compartido no hay más |
| Sybil (identidades nuevas) | Alta | Liga local + revisión humana; atestación si algún día hay servidor |
| GitHub como dependencia | Baja | El sobre es autónomo: un verificador local corre el mismo script |
| Ranking vacío al principio | Alta | «Liga local»: 5-20 informes de un grupo |
| Bundle demasiado grande para QR | Media | Recortar `serie` (últimas N, declarando `n`) o publicar por archivo |

## 11. Decisiones pendientes

- **Endpoint de solo alta:** ¿móvil con PocketBase o solo GitHub? Ruta A funciona sin decidirlo.
- **Registro de claves:** quién mergea y con qué branch protection (hoy es un PR normal).
- **Tope de `serie`:** N operaciones para QR (propuesta: 500) y qué se declara cuando se recorta.
- **¿Se publica `serie.r`?** Es la distribución de resultados, no la estrategia; se propone que sí,
  porque sin ella no hay DSR reproducible.

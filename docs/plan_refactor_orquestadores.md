# Refactor por orquestadores — plan corregido

> Estado: **plan revisado contra el código real (28-nov-2026).** Sustituye al borrador
> anterior: corrige el baseline, separa los eventos de datos, acota el fix de P&L, saca
> la CSP a su propia fase y cierra la decisión del entorno de test.
> Base: `main` en `c3715b6` con árbol de trabajo sucio (ver §1).
> **Fase 0 ejecutada:** baseline en `docs/refactor/baseline.md`, tag `pre-refactor`.
> Alcance: sacar `src/main.ts` (1.976 líneas) a un núcleo de orquestación y seis
> departamentos, sin cambiar comportamiento observable.

---

## 1. Punto de partida verificado

Todo lo de esta tabla se comprobó en el repo, no viene del borrador.

| Hecho | Dónde | Implicación |
|---|---|---|
| `src/main.ts` = **1.976 líneas** | `wc -l` | Es el único monolito a partir |
| **6 reloads** de página | `main.ts:306, 694, 930, 942, 1615, 1749` | No son el mismo evento (§5) |
| 2 reloads legítimos de PWA | `pwa/actualizacion.ts:43, 67` | Se quedan |
| **25 `innerHTML`** | 23 en `main.ts`, 1 en `i18n/t.ts`, 1 en `license/ui.ts` | Sin helper `escapeHtml` hoy |
| **No hay CSP** | `index.html` | No es «revisar»: hay que crearla |
| `abrirLicencia(): Promise<void>` | `license/ui.ts:494` | No devuelve resultado ni avisa |
| `derecho` solo se asigna al arrancar | `main.ts:1942` | Tras pagar no se repinta |
| **Fail-open** de licencia | `main.ts:1946-1949` | `catch` deja `null` y los guards `if (derecho && …)` no bloquean |
| `window.__fxr` | `main.ts:469` | `verificar.py` depende de él |
| `createChart` no destruye el widget anterior | `main.ts` (sin `destroy`) | Hoy no importa porque se recarga |
| `ChartWidget.destroy()` **existe** | `@tradecanvas/chart@2.17.1`, `Chart.d.ts:1953` | El swap es viable |
| No existe `chart.start()` | `.d.ts` del paquete | El orden de arranque se confirma contra la API real |
| No existe `computeTradePnl` | — | Función nueva, no refactor de una existente |
| `onFill` **ya** aplica multiplicador y costes | `main.ts:584` | El bug de P&L está más abajo (§4, C4) |
| `computeStats` **ya** convierte por `fxRate` | `app/journal.ts:29` | No reescribir desde cero |
| `renderJournal` pinta `t.pnl` sin convertir | `main.ts:791` | Bug real: filas y equity en unidades distintas |
| `r = pnl / risk` mezcla divisas | `main.ts:596` | Bug real en instrumentos que no son de la cuenta |
| MFE/MAE usan `pos.entry`, no `entryNet` | `main.ts:491` | Incoherente cuando hay costes |
| Journal ya tiene tests | `tests/stats.test.ts`, `tests/format.test.ts` | Mover, no duplicar |
| **569 tests / 48 archivos** | `npm test` | 568 verdes; 1 rojo ajeno |
| Typecheck rojo | `src/license/chain/bep20.ts:44` | `npm run check` **no** puede estar verde hoy |
| Árbol sucio | `git status --short` | Licencias, db, sw, vite.config y coach sin commitear |
| `dist/` = 2,6 MB | `du -sh dist` | Métrica de baseline |
| Sin `@vitest/browser`, `jsdom`, ESLint ni dependency-cruiser | `package.json` | Decisión de entorno (§3) |

**Consecuencia:** la Fase 0 no puede cerrar con «baseline verde» hasta congelar y
resolver (o apartar) el trabajo ajeno en `bep20.ts` / `trc20.ts` y su test.

---

## 2. Correcciones respecto al borrador

| # | Borrador | Corrección |
|---|---|---|
| C1 | «5 slices» | Son **6** slices + núcleo + shared = **8 departamentos**. |
| C2 | `dataset:changed` para los 6 reloads | Hacen falta **tres hechos**: `dataset:changed`, `active:changed`, `instrument:changed`; más `data:cleared`. Tabla en §5. |
| C3 | `chart.start()` | Ese método no existe en `@tradecanvas/chart` 2.17.1. El orden se fija como **crear widget → licencia → captura**, con los nombres reales de la API. |
| C4 | Fix de P&L en `onFill` | `onFill` ya está bien en multiplicador/costes. El fix va en **render, R y MFE/MAE**, con un `computeTradePnl` único en divisa de cuenta. |
| C5 | «Revisar CSP» | La CSP **no existe**: se crea en una fase propia (1b) con inventario de orígenes. |
| C6 | `__fxr` con guard `DEV` | `verificar.py` corre contra **preview de producción**. El guard es `?e2e=1`, manteniendo el alias `window.__fxr`. |
| C7 | Vitest Browser Mode (abierto) | **No** se adopta: no está instalado y ya hay E2E real. `license/ui.ts` se parte en lógica pura + vista. |
| C8 | `eslint-plugin-boundaries` | El proyecto no tiene ESLint. Se usa **dependency-cruiser** standalone. |
| C9 | «Eliminar `src/app/journal.ts`» al final | Se **mueve** a `features/journal` en Fase 3; no se mantiene duplicado hasta el final. |
| C10 | «cero referencias al código viejo» por slice | El gate es «cero referencias al **bloque movido**»; `main.ts` sigue vivo hasta el último slice. |

---

## 3. Decisiones cerradas y abiertas

### Cerradas

1. **Seis slices**, en este orden: Journal → Chart → Library → Sources → Shell → License.
2. **Fail-closed** en licencia: si no hay derecho legible, arranque en modo lectura con
   acciones premium deshabilitadas y aviso visible; nunca `derecho = null` silencioso.
   Con reintento (2 intentos) y mensaje, para no castigar un fallo transitorio de IndexedDB.
3. **Eventos para hechos, comandos por llamada directa.** El bus no ejecuta lógica de negocio.
4. **Unidades:** todo lo que se muestra o se agrega va en **divisa de cuenta**. El R se
   calcula con pnl y riesgo en la misma unidad.
5. **Entorno de test:** `node` + `verificar.py` (Playwright Python). Sin Browser Mode.
6. **Fronteras:** `dependency-cruiser`, sin añadir ESLint.
7. **`__fxr`** se queda como alias, activado por `?e2e=1` (y `DEV`), con el mismo contrato
   `{ widget, chart, paper, bars, store }`.
8. **Commits** solo con autorización explícita. Nada de push.

### Abiertas (con recomendación)

| Decisión | Recomendación |
|---|---|
| CSP: meta o cabecera | Meta en `index.html` para producción; cabecera en `vite.config` para dev/preview. |
| `style-src` | `'self' 'unsafe-inline'`: la app genera atributos `style=` desde JS. Revisar si se puede endurecer después. |
| Orígenes de `connect-src` | Inventariar con `grep -rn "fetch(" src`. Incluye Binance, FX Absolute, bridge MT5 local y Capacitor. |
| Cobertura de `license/ui.ts` | Partir en `license/model.ts` (puro, testeable) + `license/view.ts` (DOM, excluido). |

---

## 4. Fases

### Fase 0 — Congelar, rama y baseline

**Objetivo:** punto de partida reproducible y medido.

1. `git status --short`, `git diff --stat`, `git log --oneline -5`.
2. Separar el árbol en tres commits (o stashes) **con OK del usuario**:
   - coach (C0–C3: `src/coach/*`, tests, plan del coach);
   - licencias/db en curso (`bep20.ts`, `trc20.ts`, `db.ts`, tests);
   - resto (`sw.js`, `vite.config.ts`, `styles.css`, `main.ts`).
3. Resolver el typecheck de `bep20.ts` y el test rojo de `license-chain` **antes** de la rama.
4. `git switch -c refactor/orchestrators` + `git tag pre-refactor`.
5. Baseline en el commit congelado:
   - `npm run check` (build + typecheck de tests + cobertura);
   - `npm run preview -- --host 127.0.0.1 --port 4187` (en background);
   - `python3 tools/verificar.py --url http://127.0.0.1:4187`.
6. Registrar en `docs/refactor/baseline.md`: líneas de `main.ts`, tests, cobertura por
   archivo, resultado E2E, tamaño de `dist`, tiempo de `check`.

**Gate:** árbol limpio, rama y tag creados, `check` verde, `verificar.py` verde, baseline escrito.

---

### Fase 1a — Fixes críticos (P&L, licencia, fail-closed, `__fxr`)

**P&L/fx (TDD).** Nuevo `src/shared/pnl.ts`:

```ts
export type PnlCalculado = {
  entry: number; exit: number; gross: number; fees: number;
  net: number; risk: number; r: number | null;
};
export function computeTradePnl(input: {
  trade: TradeRecord; spec?: InstrumentSpec; fxRate?: number;
}): PnlCalculado;
```

Todo en **divisa de cuenta**. Se usa en `onFill` (al guardar), `renderJournal`, R y MFE/MAE.
Tests primero, en rojo: multiplicador, instrumento USD con cuenta EUR, costes > 0, `fxRate`
ausente, y una operación sin spec.

**Licencia.** `abrirLicencia()` pasa a devolver `Promise<Entitlement | null>` **y** emite
`license:changed`; `main` escucha, hace `await refreshEntitlement()` y repinta botones,
`coachVisible` y captura de dibujos. Test de que tras pagar/importar no hace falta recargar.

**Fail-closed.** Si la lectura falla: modo lectura, acciones premium deshabilitadas, aviso,
reintento. Test del camino de error (registro corrupto).

**`__fxr`.** Mover a `src/app/test-api.ts` (se crea aquí), activo con `?e2e=1` o `DEV`,
mismo contrato. Actualizar `verificar.py` para añadir `?e2e=1`.

**Gate:** tests nuevos en rojo y luego verdes; `npm run check`; `verificar.py`; sin hallazgos
críticos de seguridad en la revisión.

---

### Fase 1b — XSS y CSP

- `escapeHtml` puro en `src/shared/html.ts` (testeable en node) y sustitución sitio a sitio
  de los 25 `innerHTML`; `textContent` donde no haya marcado.
- Test con símbolo malicioso (`<img src=x onerror=…>`) en journal, library, licencia y cmdk.
- Inventario de orígenes y **CSP en meta** con `default-src 'self'`, `script-src 'self'`,
  `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob:`,
  `worker-src 'self' blob:`, `connect-src` con la lista real.
- Prueba en `verificar.py`: sin errores de consola por CSP y descargas funcionando.

**Gate:** payload inerte en los cuatro sitios, CSP aplicada y E2E verde.

---

### Fase 2 — Núcleo de orquestación

Tests primero de `Store`, `Bus`, `dom` y `ports`. Implementar:

- `app/state.ts`: estado inmutable + `subscribe`.
- `app/bus.ts`: bus tipado, handlers síncronos, errores capturados y aislados.
- `app/dom.ts`: caché de nodos y helpers seguros.
- `app/events.ts` y `app/ports.ts` (contratos de Chart, Source, Store, License).
- `app/orchestrator.ts`: composition root.
- `app/test-api.ts`: `__fxr` (creado en 1a, aquí se integra).

`main.ts` pasa a llamar solo a `createApp()`. Orden real: **crear/arrancar widget →
`refreshEntitlement()` → `conectarCapturaDibujos()`**, con los nombres que existan en la API.

**Gate:** tests del núcleo; comportamiento idéntico; `main.ts` bootstrapea vía orquestador;
`check` verde y `verificar.py` verde.

---

### Fase 3 — Extracción de slices

Por slice: mover código, adaptar imports, `npm run check`, `verificar.py`, revisión y commit
**solo si se autoriza**.

| # | Slice | Se lleva | README |
|---|---|---|---|
| 1 | Journal | `computeStats`, P&L, formatters, `renderJournal`, ciclo de trades | `src/features/journal/README.md` |
| 2 | Chart | `createChart`, `ChartPort`, replay, captura, ciclo de vida del widget | `src/features/chart/README.md` |
| 3 | Library | `renderLibrary`, abrir/importar/exportar/borrar, `dataset:changed` | `src/features/library/README.md` |
| 4 | Sources | descargas, MT5, progreso, cancelación, `SourcePort` | `src/features/sources/README.md` |
| 5 | Shell | topbar, home, cmdk, teclado, botón de licencia | `src/features/shell/README.md` |
| 6 | License | `license/ui.ts` → modelo + vista, acciones y refresco | `src/features/license/README.md` |

**Gate por slice:** cero referencias al bloque movido, tests verdes, E2E verde, `index.ts`
público y revisión aprobada.

---

### Fase 4 — Ciclo de vida y eventos de datos

1. Test de **tres cambios de dataset seguidos** sin recargar.
2. **Swap atómico**: cargar el dataset nuevo antes de destruir el actual; si falla, conservar
   el anterior. `widget.destroy()` + `conectarDibujos` + reconexión de captura.
3. Implementar los hechos de §5.
4. Limpieza idempotente: `captura.desconectar()` → `disconnectExecution()` → `widget.destroy()`.
5. `PaperExecutionAdapter` y `DataFeed` con limpieza best-effort.
6. Sustituir los seis reloads por el evento/comando que toque (§5).

**Gate:** cero reloads de datos; 3 cambios consecutivos sin errores; sin canvas ni listeners
duplicados; **dibujos del coach recargados por dataset**; E2E verde.

---

### Fase 5 — Cobertura, fronteras y limpieza

> **Ejecutada** (ver `docs/refactor/fase-5.md`).

- Umbrales por glob en `vitest.config.ts`: **85 %** global y el mismo 85 para
  `src/app/**` y `src/features/*/orchestrator.ts`. Se descartó el 90 %: en
  código de cableado empuja a pruebas que ejecutan líneas, no decisiones, sin
  reducir riesgo real. Los orquestadores se prueban con puertos falsos.
- Excluir solo `main.ts`, worker, `hero3d`, adaptadores de red, `*/view.ts` y
  los asistentes con DOM propio (`sources/download.ts`, `sources/mt5.ts`), todo
  con justificación escrita en la configuración y en `fase-5.md`.
- `dependency-cruiser` con reglas:
  - una feature no importa otra salvo por `index.ts`;
  - `shared` no importa features;
  - `data`, `license` y `coach` no importan features.
- Borrar `src/app/journal.ts` (ya movido), código muerto y duplicados.
- ADR del refactor + actualizar este plan y los README.

**Gate:** umbrales, `npx depcruise` sin violaciones, sin código muerto, docs actualizadas.

---

### Fase 6 — Verificación final

> **Ejecutada** (ver `docs/refactor/fase-6.md`): `npm run check` verde, 765
> pruebas, cobertura 94,69 % líneas, 0 violaciones de fronteras y E2E de
> producción con 0 fallos.

`npm run check` · `npm run build` · `verificar.py` · smoke PWA/offline (y Capacitor si aplica)
· revisión de diff, bundle y logs. PR solo con autorización.

**Gate:** build, tests, cobertura, E2E y revisión final verdes.

---

## 5. Matriz de reloads → eventos

| Línea actual | Qué pasa hoy | Sustituto |
|---|---|---|
| `main.ts:306` | Tras importar archivos | `dataset:changed` (motivo `import`) |
| `main.ts:694` | Se guarda el spec del instrumento (sesión/timezone) | `instrument:changed` → recrear chart con el spec |
| `main.ts:930` | `switchTo(symbol)` de la biblioteca | `active:changed` → swap atómico |
| `main.ts:942` | Borrar el dataset activo | `active:changed` (siguiente o vacío) |
| `main.ts:1615` | Cambiar activo desde cmdk | `active:changed` (mismo camino que 930) |
| `main.ts:1749` | Borrar todos los activos y el diario | `data:cleared` → estado vacío |
| `pwa/actualizacion.ts:43,67` | Actualización de la PWA | **Se mantiene** |

Regla: un evento describe un hecho ya consumado; la recarga de datos es un **comando**
(`loadDataset`) que emite el hecho al terminar.

---

## 6. Contratos entre departamentos

```
shell ──▶ features/*/index.ts ──▶ app/ports.ts ◀── app/orchestrator.ts
                                        │
                                        ├── data/*
                                        ├── license/model.ts
                                        └── coach/*
shared ◀── todos (sin dependencias salientes)
```

- `src/features/*/index.ts` es la **única** superficie pública de cada feature.
- `src/app/**` orquesta; no contiene reglas de negocio.
- `src/shared/**` es puro: sin DOM, sin IndexedDB, sin red.
- `src/data/**`, `src/license/**` y `src/coach/**` no conocen features.

Cada departamento tiene su README con responsabilidades, API, eventos, tests y gate.

---

## 7. Riesgos actualizados

| Riesgo | Mitigación |
|---|---|
| Baseline rojo por trabajo ajeno | Fase 0 lo congela y lo resuelve antes de la rama |
| Reloads heterogéneos | Tres hechos + `data:cleared`, no un cajón único |
| Pérdida de dibujos al cambiar dataset | `conectarDibujos` en cada swap + prueba de 3 cambios |
| Licencia obsoleta tras pagar | `license:changed` + `refreshEntitlement` + repintado |
| Fail-closed demasiado agresivo | Modo lectura con aviso y reintento |
| CSP rompe descargas | Inventario de orígenes + E2E de descarga en la misma fase |
| Cobertura engañosa | 85 global y 90 en núcleo, con globs explícitos |
| `__fxr` roto en producción | `?e2e=1`, nunca solo `DEV` |
| Bus spaghetti | Eventos solo para hechos; comandos directos |
| Doble fuente de verdad del journal | Mover `app/journal.ts` en Fase 3, borrar al final |

---

## 8. Definición de hecho (por slice)

1. El código vive en su departamento y `main.ts` no lo referencia.
2. `index.ts` expone lo mínimo y ningún símbolo queda huérfano.
3. Tests del slice en verde y cobertura del glob cumplida.
4. `verificar.py` verde, sin errores de consola nuevos.
5. README del departamento actualizado (API y eventos reales, no los previstos).
6. Revisión de código aprobada y commit autorizado.

---

## 9. Cambios de esta revisión

- Se corrige el número de slices (6) y se nombran los 8 departamentos.
- Se sustituye `dataset:changed` único por cuatro hechos con matriz de reloads.
- Se elimina `chart.start()` (no existe) y se fija el orden con la API real.
- Se reubica el fix de P&L: render, R y MFE/MAE, no `onFill`.
- La CSP pasa a fase propia con inventario de orígenes.
- `__fxr` pasa a `?e2e=1` para no romper `verificar.py` en producción.
- Se descarta Vitest Browser Mode y se elige dependency-cruiser.
- Se añade baseline verificable y definición de hecho por slice.

# Plan v1: sistema de script sobre el replay — sin adversario

> Estado: propuesta, sin implementar (S0 arranca con este documento).
> Base: código real de `klinario-replay` + `mt5-adversario/motor-reglas` (contrato de 8 campos).
> Decisión: **esto es solo el sistema de script**. El bot adversario **no entra**: no es replay.

## 0. Qué es y qué no

Un **script** es un JSON con reglas que corren sobre las velas **cerradas** del replay y
deciden cuándo entrar. Es el mismo contrato de 8 campos que ya usa
`mt5-adversario/motor-reglas/reglas.json`, así que ese archivo **entra sin cambios**.

- **Sí**: evaluar reglas sobre el replay, mostrar señales y zonas, medir R/expectancy/profit factor.
- **No**: bot adversario, broker en vivo, segunda cuenta, ni un motor de ejecución nuevo.

## 1. Verificación contra el código

| Pieza | Dónde | Estado |
|---|---|---|
| Remuestreo M1 → TF | `src/data/aggregate.ts:76` → `agregar(bars, tf)` | ✅ existe |
| ATR Wilder | `src/coach/geometria.ts:49` → `atrSerie(bars, p)` | ⚠️ **no es el del motor**: rellena medias parciales antes de `p-1`; el motor da `NaN`. Coinciden desde `p-1` |
| EMA / SMA | — | ❌ **no existen** en la app; el motor los tiene en `motor.mjs` |
| Métricas | `src/coach/validar.ts:400` → `metricas(trades)` | ✅ existe y es genérica |
| Determinismo | `src/coach/azar.ts` → `semilla`, `hashCanonico`, `mulberry32` | ✅ existe (con test que prohíbe `Math.random` en `coach`) |
| Replay por vela | `src/features/chart/orchestrator.ts` → `chart.on('replayStep')` | ✅ existe |
| Órdenes por código | `src/app/ports.ts` → `ChartApi`; `tools/verificar.py` ya llama `placeOrderIntent` | ✅ probado |
| Marcas y zonas | `@tradecanvas/chart` → `addSignalMarker`, `addTradeZone` | ✅ existe |
| Persistencia | `src/data/db.ts` → `meta` (`getMeta`/`setMeta`/`actualizarMeta`) | ✅ sin migración (`DB_VERSION` = 5) |
| Patrón de oro | `mt5-adversario/motor-reglas/salida/disparos.csv` | ✅ ya lo genera el motor |

Consecuencias:

1. **No se toca `DB_VERSION`**: los scripts caben en `meta` (pocos y pequeños).
2. **No se reescribe el ATR**: `atrSerie` sirve; el script descarta las primeras `p-1` velas,
   que es lo correcto (sin ATR no se opera).
3. **No se usa `simularRegla` para el script**: ese simula las familias del coach
   (`ParametrosEstrategia`), otro modelo. El script usa expresiones del contrato de 8 campos.
   Lo que sí se reutiliza es `metricas`.
4. **No se escribe un segundo azar**: cualquier semilla sale de `coach/azar.ts`.

## 2. El contrato de 8 campos

Idéntico a `reglas.json`:

```jsonc
{
  "config": { "spread_frac": 0.0002, "slippage_frac": 0.0001 },
  "reglas": [{
    "id": "rebote_ema30_long",
    "descripcion": "Rebote en EMA30 dentro de tendencia alcista H1",
    "tf_disparo": "M5",
    "tf_contexto": "H1",
    "contexto": "ema30 > ema50 && ema50 > ema100",
    "disparador": "low <= ema30*1.0005 && close > ema30 && close > open",
    "direccion": "long",
    "entrada": "next_open",
    "stop": "min(low, entrada - 1.2*atr14)",
    "objetivo": "entrada + 2*(entrada - stop)",
    "caducidad": 12,
    "dedupe_velas": 3,
    "vetos": [
      { "tipo": "rango_atr", "mult": 2.5 },
      { "tipo": "hora", "desde": 22, "hasta": 1 }
    ]
  }]
}
```

Variables de expresión (las mismas del motor): `open, high, low, close, volume, range, body`,
`prev_*`, `prev2_*`, `prev3_*`, `emaN`, `smaN`, `atrN`, `atr14_prev`, `atr14_prev2`, `entrada`,
`stop`; funciones `min, max, abs, sqrt, floor, ceil, round`.

## 3. Semántica del motor (la que hay que reproducir exacto)

De `motor.mjs` → `simular()`:

1. **Entrada** = `bars[iDisp + 1].o` (`next_open`). Nunca el cierre del disparo.
2. **Riesgo** = `entrada - stop` (largo) o `stop - entrada` (corto); si no es `> 0`, no hay trade.
3. **Coste** = `entrada * (spread_frac + slippage_frac)`.
4. **Recorrido** de `iEnt` a `min(iEnt + caducidad, último)`; en cada vela **stop antes que objetivo**.
5. **Sin toque** → cierre en `bars[fin].c` con motivo `caducidad`.
6. `R_gross = bruto/riesgo`, `R_net = (bruto - coste)/riesgo`.
7. **Dedupe**: `dedupe_velas` entre entradas de la misma regla.
8. **Vetos**: `rango_atr` (`range >= mult*atr14`) y `hora` en **UTC** (soporta cruce de medianoche).
9. **Contexto** en `tf_contexto`, alineado a la última vela de contexto **cerrada** antes de la
   apertura de la vela disparadora: **sin lookahead**.

## 4. Arquitectura

```
src/script/                 (motor puro: sin DOM, sin red, sin reloj, sin Math.random)
├─ tipos.ts                 ReglaScript, ConfigScript, VetoScript, TradeScript, ResultadoScript
├─ indicadores.ts           ema, sma, atr (Wilder; NaN hasta p-1)
├─ expresiones.ts           compila y evalúa por vela cerrada
├─ simular.ts               entrada/stop/objetivo/caducidad/coste/R + dedupe + vetos
└─ estado.ts                script activo, progreso, log, último resultado

src/features/script/        (UI: diálogo, cargar/validar, ejecutar/detener, panel, log)
src/app/ports.ts            ScriptApi
src/app/events.ts           'script:changed'
src/app/orchestrator.ts     ctx.script = crearScript(() => ctx) + montar()
src/features/chart/orchestrator.ts   un gancho tras `replayStep` (solo modo replay)
docs/                       este documento
tests/script-*.test.ts      unitarios + equivalencia
```

Reglas de arquitectura:

1. Las features dependen de `ScriptApi`, nunca de `src/script/*` directamente.
2. El orquestador es el único que conoce la implementación real.
3. El motor es puro: recibe velas y devuelve operaciones; no toca IndexedDB ni el chart.
4. Los scripts se guardan en `meta` clave `scripts`; los resultados no se guardan (se recalculan:
   son deterministas y baratos).

## 5. Dos modos

| Modo | Cómo | Cuándo |
|---|---|---|
| **Completo** | recorre toda la serie cargada y devuelve todas las operaciones (como `motor.mjs`) | validar una regla antes de operarla |
| **Replay** | vela a vela desde `chart.on('replayStep')`; encola la entrada para la vela siguiente | operar en vivo sobre el replay |

En el modo replay, el orden por paso es: **primero ejecutar lo pendiente** (la entrada de la vela
anterior, a su apertura) y **después evaluar** la vela actual. Eso respeta `next_open` sin mirar el
futuro.

### 5.1 Quién calcula el fill

El chart llena a mercado **al precio de marca** (`setMarkPrice(last.close)` en `cargar()`;
`markPrice = bar.close` en `replayStep`). Eso es el **cierre**, no la apertura siguiente: un tick de
diferencia que rompería la equivalencia con el patrón de oro.

**Decisión: el script lleva su propia cuenta.** El motor calcula las operaciones y el chart solo
**dibuja** (`addSignalMarker`, `addTradeZone`). El panel mide con `coach/metricas`. Un interruptor
**«Espejo en el diario»** manda las mismas órdenes con `placeOrderIntent` (bracket con stop y
objetivo); ese espejo es **aproximado y se etiqueta como tal**. La verdad es la cuenta del script.

## 6. Cómo se ejecuta

```
1. cargar el JSON  → validar los 8 campos de cada regla → guardar en `meta` (`scripts`)
2. elegir dataset  → resamplear con `agregar()` al `tf_disparo` y al `tf_contexto`
3. indicadores     → `ema`/`sma`/`atr` (NaN hasta `p-1`; sin ATR no se opera)
4. evaluar         → por vela cerrada: contexto, disparador, vetos, dedupe
5. simular         → `next_open`, stop antes que objetivo, caducidad, coste
6. medir           → `metricas()`: operaciones, expectancy, profit factor, aciertos
7. dibujar         → marcas y zonas; log de por qué no saltó (`[VETO]`, `[DEDUPE]`, `[CONTEXTO]`)
8. opcional        → espejo al diario con `placeOrderIntent` (aproximado, etiquetado)
```

El log es importante: «por qué **no** saltó una señal» es lo que hace usable un script. El motor ya
lo hace (`adv.log` del adversario: `[FILTRO]`, `[CONF]`, `[CAMBIO]`, `[EMBUDO]`); aquí igual.

## 7. Fases

| Fase | Qué | Archivos | Verificación |
|---|---|---|---|
| **S0** | Tipos + indicadores | `src/script/tipos.ts`, `src/script/indicadores.ts` | `tests/script-indicadores.test.ts` (EMA/SMA/ATR con valores del motor; `Math.random` prohibido en `src/script`) |
| **S1** | Expresiones | `src/script/expresiones.ts` | `tests/script-expresiones.test.ts` (`min/max`, `prev_*`, precedencia, variables desconocidas) |
| **S2** | Simulador | `src/script/simular.ts` | **`tests/script-equivalencia.test.ts`** contra `salida/disparos.csv` (tolerancia 0 en `R_gross`/`R_net`) |
| **S3** | Contrato, estado y enganche | `app/ports.ts`, `app/events.ts`, `app/orchestrator.ts`, `script/estado.ts` | `tests/script-estado.test.ts` |
| **S4** | UI del script | `src/features/script/*` + claves en `i18n/es.ts`/`en.ts` | `verificar.py` (abre y cierra el diálogo, sin recargas) |
| **S5** | Modo replay | gancho en `features/chart/orchestrator.ts` | `tests/script-replay.test.ts` (sin lookahead) |

**S2 es la fase que decide**: sin equivalencia con `disparos.csv` no se sigue.

## 8. Sesión: skills, MCP y herramientas

| Sesión | Skills | MCP | Comandos |
|---|---|---|---|
| **Transversal** | `tdd-workflow`, `typescript-patterns`, `verification-loop` | `longhand` (memoria de sesiones) | `npx vitest run tests/script-*.test.ts`, `npx tsc --noEmit` |
| **S0** | `tdd-workflow`, `typescript-patterns` | `longhand` | `npx vitest run tests/script-indicadores.test.ts` |
| **S1** | `tdd-workflow`, `typescript-patterns` | `longhand` | `npx vitest run tests/script-expresiones.test.ts` |
| **S2** | `tdd-workflow`, `verification-loop` | `longhand` | `node mt5-adversario/motor-reglas/motor.mjs` (genera el patrón), `npx vitest run tests/script-equivalencia.test.ts` |
| **S3** | `tdd-workflow`, `module-regression` | `longhand` | `npx vitest run`, `npx tsc --noEmit` |
| **S4** | `browser-qa`, `e2e-testing`, `frontend-a11y` | `chrome-devtools-mcp` | `npm run dev`, `python3 tools/verificar.py` |
| **S5** | `tdd-workflow`, `browser-qa` | `chrome-devtools-mcp`, `longhand` | `npx vitest run tests/script-replay.test.ts` |

Notas honestas:

- Los dos MCP están en `.mcp.json` (`longhand`, `chrome-devtools-mcp`), pero esta sesión no los
  expone como herramientas: se usan las herramientas locales equivalentes (lectura, búsqueda,
  escritura y terminal). El navegador solo hace falta desde S4.
- `verificar.py` es la suite E2E existente; **no** se toca para S0-S3.

## 9. Criterios de aceptación

1. `ema`, `sma` y `atr` coinciden con el motor en los vectores de prueba.
2. `atr` devuelve `NaN` antes de la vela `p-1` (sin ATR no se opera).
3. Ningún módulo de `src/script` llama `Math.random` (test estático).
4. En S2: mismas filas que `disparos.csv`, mismo `R_gross` y `R_net` (tolerancia 0).
5. Ninguna evaluación lee una vela posterior a la actual (test de lookahead en S5).
6. `DB_VERSION` sigue en **5** y `npx tsc --noEmit` + `npx vitest run` pasan.
7. El adversario **no aparece** en ningún archivo de `src/script` ni de `features/script`.

## 10. Riesgos

| Riesgo | Probable | Plan B |
|---|---|---|
| EMA/ATR no coinciden con el motor | Media | La prueba de equivalencia dice en qué vela difiere; se corrige la semilla, no el test |
| `entrada` a mercado llena al cierre en el chart | Alta (es su diseño) | Cuenta propia del script + espejo etiquetado (§5.1) |
| `dedupe_velas` mal contado | Media | Test con dos disparos seguidos: uno solo entra |
| Veto de hora en UTC con cambio de horario | Baja | `hora` en UTC, documentado; el motor también |
| El script ralentiza el replay | Baja | Evaluar solo en la vela cerrada; una regla, una pasada |

## 11. Decisión pendiente

Ninguna de S0-S2. En S4 hay que decidir **dónde vive el botón del script** (nuevo `#btnScript`
en la barra, como `#lib`/`#ops`/`#license`) y si el modo replay se activa por script o global. En S5,
si el espejo al diario viene encendido o apagado por defecto (**apagado**, porque es aproximado).

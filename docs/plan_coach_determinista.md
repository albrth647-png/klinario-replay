# Coach determinista de backtesting — arquitectura definitiva

> Estado: **especificación cerrada; coach v1 mínimo (diario + gate de pago) implementado en
> `src/coach/coach.ts`; C0 (captura, geometría de las 6 herramientas), C1 (firma y familias),
> C2 (inferencia con cobertura/ruido y estados de muestra) y C3 (validación IS/OOS, costes,
> controles y cinco estados) implementados y probados. Fase 2 añade selección determinista de
> parámetros (solo IS), agregador y resumen de panel cableado al diario. Fase 3 añade el informe
> canónico con hash (C5) y la carga diferida del coach tras el gate. C4 (12 hallazgos, plantillas,
> integración en panel/informe, `motor` opcional y hueco de referido) está implementado; C4a está
> implementado con la regla `coachPipRuler`, etiquetas de distancia y barra de estado; C5 exporta PNG y
> vista imprimible (PDF) y persiste los informes.**
> Fecha: 25 de noviembre de 2026 · revisión de coherencia: 27 de noviembre de 2026.
> Depende de `plan_backtesting_global.md` (fases 0–7 hechas; fase 8 con núcleo implementado),
> `plan_pagos_licencias.md` (token `.lic`, planes y precios) y `plan_referidos.md` (informe compartible).
>
> **Decisiones cerradas por el dueño del producto:**
>
> 1. El coach es **exclusivo de clientes de pago**. Los usuarios gratuitos y los de prueba **no lo
>    tienen**: no aparece bloqueado, no aparece con vista previa, no existe en su app (§14).
> 2. El sistema es **100 % determinista**: no hay LLM ni modelo de lenguaje en ejecución, ni en local
>    ni en remoto. Mismo dibujo + mismos datos + misma versión de motor → mismo veredicto (§12).
> 3. La entrada del sistema es **el dibujo del usuario**, no un catálogo de estrategias (§2).
> 4. Vocabulario inicial de **6 herramientas** de dibujo, ampliable (§3.2).
> 5. La inferencia usa **dibujo + diario**; sin diario suficiente el coach da un veredicto más pobre,
>    nunca uno inventado (§8, §16).
> 6. El coach **infiere desde la primera operación cerrada**; la **validación estadística** exige 5 y la
>    confianza del veredicto **sube con la muestra**: a más operaciones, más se afirma (§8.2, §9.4, §10.1).
> 7. El coach está en **todos los planes de pago**, sin distinción entre ellos (§14.4).
> 8. **Versión 1 del motor, todo dentro de la v1**: no hay 0.9 ni 1.1 con partes. La versión solo sube si
>    un cambio altera veredictos ya emitidos (§12).
> 9. Nada de "único en el mercado" ni "IA" en la comunicación: el claim es el del §1.3, que es
>    comprobable.
> 10. Todo corre **en local**: ningún dibujo, operación o veredicto sale del equipo del usuario.

---

## 0. Cómo se ejecuta: skills, MCP y herramientas por sesión

> Regla de sesión: cargar las skills de la fila, declarar el MCP que se va a usar y cerrar con
> `npm run check`. **TDD obligatorio** (test RED → implementación → verde); no se mueven tests para
> tapar un fallo. No se añaden dependencias: `@tradecanvas` se lee de `node_modules` (tipos locales).

| Sesión | Skills (`skill`) | MCP | Herramientas / comandos |
|---|---|---|---|
| **Transversal** | `tdd-workflow`, `verification-loop`, `module-regression`, `typescript-patterns`, `coding-standards` | `memory` (decisiones y estado), `filesystem`, `sequential-thinking`; Context7 solo para dudas de TS/Vitest/Vite | `npm run check`, `npx vitest run <archivo>`, `git diff --check` |
| **C0** Captura y geometría | `tdd-workflow`, `browser-qa`, `e2e-testing`, `frontend-a11y` | Playwright MCP (chart real), `memory` | `npm run dev`, Playwright, `npx vitest`, `npm run check` |
| **C1** Firma y familias | `tdd-workflow`, `test-collaboration`, `typescript-patterns` | `filesystem`, `memory` | `npx vitest run tests/coach-*`, `npm run typecheck:tests` |
| **C2** Inferencia | `tdd-workflow`, `test-collaboration`, `benchmark` | `memory` (casos y semillas), `sequential-thinking` | `npx vitest run`, generador sintético en `tests/`, `npm run check` |
| **C3** Validación | `tdd-workflow`, `benchmark`, `performance-optimizer`, `verification-loop` | `memory`, `sequential-thinking` | `node --experimental-strip-types`, `npx vitest`, medir p95, `npm run check` |
| **C4a** Herramienta de pips | `browser-qa`, `e2e-testing`, `frontend-a11y`, `make-interfaces-feel-better` | Playwright MCP, `memory` | `npm run dev`, Playwright, `npx vitest`, build |
| **C4** Panel y textos | `writing-guidelines`, `frontend-a11y`, `web-design-guidelines`, `browser-qa` | Playwright MCP, `memory` | grep de palabras prohibidas, Playwright, `npm run check` |
| **C5** Informe y gate | `security-review`, `verification-loop`, `module-regression`, `santa-method`; agentes `code-reviewer` y `security-reviewer` vía `task` | `memory`, Context7 (WebCrypto/JSON canónico) | `tools/generar-licencia.mjs`, `npm run check`, `python3 tools/verificar.py`, inspección del chunk en `dist/` |

Notas honestas:

- `@tradecanvas` **no está en Context7**: su contrato se lee en `node_modules/@tradecanvas/**/*.d.ts`
  (las líneas del §3.1 se verificaron el 27-11-2026).
- **OMEGA no está expuesto** en este entorno; se usa `memory`.
- **Longhand no tiene escritura por MCP**: al cierre de sesión se usa su CLI de ingest si hay
  transcripción exportable; si no, el estado queda en `memory`.
- `magic_*`, `evalview_*` y `websearch` no hacen falta en este plan.
- Los subagentes pueden no estar disponibles por cuota; en ese caso los gates se hacen a mano y se
  anota en el informe de la sesión.

---

## 1. Qué es y qué no promete

### 1.1 Qué es

Un módulo que lee lo que el cliente **ya dibuja a mano** en el gráfico, deduce qué regla está aplicando,
la re-ejecuta sobre la historia y le devuelve un diagnóstico con mejoras concretas y medidas.

El cliente no escribe código. No elige una estrategia de una lista. No rellena un formulario. Dibuja, como
hace siempre, y el sistema entiende el dibujo.

### 1.2 El bucle completo

```
dibuja  →  el sistema deduce la regla  →  la valida fuera de muestra  →  le dice qué mejorar y cuánto
   ↑                                                                                    │
   └──────────────────────  vuelve a dibujar y compara  ←──────────────────────────────┘
```

### 1.3 El claim, y por qué es ese

Lo que **sí** se puede decir, porque es medible y auditable:

> *"Parte de tu dibujo. Te dice si tu regla funciona fuera de la parte que ya viste, y cada conclusión
> lleva un hash que puedes volver a comprobar."*

Lo que **no** se dice:

| No decir | Por qué |
|---|---|
| "Único en el mercado" | Ninguna pieza es única: geometría, walk-forward y Monte Carlo existen desde hace años (§1.4). |
| "Inteligencia artificial" | No hay modelo. Decirlo es una mentira comprobable en un binario offline. |
| "Predice el mercado" | No predice: describe el comportamiento pasado de una regla. |
| "Optimiza tus parámetros" | Optimizar es lo que hace Forex Tester; nosotros validamos familias y descartamos lo sobreajustado. |

### 1.4 Qué existe ya fuera (contexto, no implementación)

Investigación de noviembre de 2026, para no reinventar ni sobreprometer:

| Producto | Qué hace | Qué no hace |
|---|---|---|
| Forex Tester Online v6 | "Exit Optimizer": conserva tus entradas manuales y re-simula SL/TP/duración | Optimiza en la misma muestra; no lee dibujos; ~159–299 USD/año |
| TraderOS | Filtros de catálogo con chequeos, walk-forward, deflated Sharpe | Catálogo cerrado de estrategias |
| StrategyQuant X / Adaptrade | OOS, Monte Carlo, cross-checks | Pensado para generar estrategias, no para leer un trazo |
| TradesViz | 21 chequeos deterministas, z-test de dos proporciones | Parte de operaciones, no de geometría |
| ChartRecap / Entrio / SnapPChart | Leen una captura con visión artificial | No deterministas, no reproducibles |
| `pytrendline`, `trendln`, `mvpp/trend-line-detector` | Detección automática de líneas | No interpretan intención ni validan OOS |

El hueco real son tres cosas a la vez: partir del **trazo** del usuario, ser **determinista de punta a
punta**, y **no enseñar nada que no haya sobrevivido fuera de muestra**.

---

## 2. El principio: el dibujo es el contrato

Toda la arquitectura sale de una decisión: **el dibujo no es una imagen, es un dato estructurado.**

`@tradecanvas/chart` guarda cada dibujo como anclajes `{time, price}`:

```ts
interface DrawingState {
  id: string;
  type: DrawingToolType;          // 'trendLine' | 'horizontalLine' | ...
  anchors: { time: number; price: number }[];
  options?: DrawingOptions;       // niveles, extensión…
  meta?: Record<string, unknown>; // ← aquí vive nuestra firma (§6)
}
```

Consecuencias que ordenan el resto del documento:

1. **Nada de visión artificial.** No se analizan píxeles. Se leen números. Eso es lo que hace el sistema
   determinista y lo que lo hace barato.
2. **Sobrevive al zoom y a la temporalidad.** Un anclaje en `time`/`price` significa lo mismo a 5 minutos
   que a 4 horas.
3. **Es inspeccionable.** El usuario puede ver exactamente qué entendió el sistema: la línea, los toques
   que contó, el ATR que usó. Si el sistema se equivoca, se ve *dónde*.
4. **Se puede guardar y comparar.** Cambiar un dibujo y comparar veredictos es una operación trivial.

Regla dura: **el coach nunca modifica dibujos.** Solo lee. La escritura en `meta` es del propio coach y va
marcada (`meta.coach`), para no ensuciar lo que dibujó el usuario.

---

## 3. Lo que el chart ya entrega

### 3.1 API real (verificada en `node_modules/@tradecanvas`)

| Necesidad | API | Fichero |
|---|---|---|
| Leer todos los dibujos | `chart.getDrawings(): DrawingState[]` | `chart/dist/Chart.d.ts:709` |
| Restaurar dibujos guardados | `chart.setDrawings(drawings: DrawingState[])` | `chart/dist/Chart.d.ts:717` |
| Añadir uno | `chart.addDrawing(...)` | `chart/dist/Chart.d.ts:719` |
| Evento: dibujo creado | `'drawingCreate'` | `commons/dist/types/events.d.ts:441` |
| Evento: dibujo movido/editado | `'drawingUpdate'` | `commons/dist/types/events.d.ts:444` |
| Evento: dibujo borrado | `'drawingRemove'` | `commons/dist/types/events.d.ts:442` |

Con esto la capa de captura **no se construye**: se conecta. Es la diferencia entre 3 días y 3 semanas.

### 3.2 Vocabulario inicial (6 tipos)

Se aceptan solo estos (nombres verificados contra `BuiltInDrawingToolType` el 27-11-2026), y el
resto se ignora sin avisar. Si tras filtrar no queda ninguno, aplica `sin_dibujos` (§16):

| Tipo del chart | Qué representa | Familia (§7) |
|---|---|---|
| `trendLine` | tendencia por dos o más toques | F1 |
| `horizontalLine` | soporte / resistencia | F3 |
| `parallelChannel` | canal | F2 |
| `rectangle` | rango con bordes | F5 |
| `riskReward` | stop y objetivo declarados | intención (§7.6) |
| `arrow` | marca de entrada | intención |

`fibSpeedResistanceFan` y `pitchfork` quedan **fuera de la v1** a propósito: son los que más gente dibuja
mal y los que más falsos positivos producen. Se añaden cuando el motor demuestre precisión en los seis.

Ampliar el vocabulario es cambiar una constante (`TIPOS_ACEPTADOS`) y añadir filas a la tabla del §7. Nada
más.

### 3.3 Lo que el chart NO da y hay que escribir

- El mapeo `time → índice de barra` (con huecos de fin de semana y sesiones).
- El ATR y los pivotes alineados con la serie que se valida.
- La firma, las familias, la inferencia, la validación y las plantillas.

---

## 4. Arquitectura y ubicación en el repo

```
src/coach/
  tipos.ts        tipos compartidos (Firma, Familia, Candidato, Veredicto)
  geometria.ts    DrawingState → Geometria (pendiente en ATR, toques, desvío)   [puro]
  firma.ts        Geometria → Firma (tupla estable) + hash                       [puro]
  familias.ts     Firma → Familia + rejilla de parámetros                        [puro]
  inferir.ts      operaciones + dibujos → regla inferida (cobertura/ruido)       [puro]
  validar.ts      regla + velas + costes → métricas IS/OOS + controles           [puro]
  azar.ts         PRNG con semilla (mulberry32) — prohibido Math.random          [puro]
  hallazgos.ts    métricas → 3 hallazgos con plantilla                           [puro]
  informe.ts      veredicto → JSON canónico + hash reproducible                  [puro]
  coach.ts        v1 actual: analiza el diario y devuelve 1 insight + 1 acción   [puro]
  panel.ts        resumen puro del análisis para que el diario lo pinte         [puro]
```

Reglas de diseño:

- **Todo lo demás es puro**: recibe datos, devuelve datos, no toca el DOM ni IndexedDB. Se puede probar
  con `node` sin navegador.
- **El orquestador del diario (`src/features/journal/orchestrator.ts`) es el único que habla con el
  widget.** Recibe el evento, llama a los módulos puros y pinta. `panel.ts` y `coach.ts` no tocan DOM:
  reciben datos y devuelven datos.
- **Nada de red.** Ni `fetch`, ni telemetría, ni comprobación remota de licencia.
- **Reutiliza, no copies**: `atrSerie`, `pivotes` y `validarTramo` vienen de `../rayas-v2/motor.mjs`
  (repo hermano, fuera de este árbol; ya probado con 16 series reales). Se portan a TypeScript
  manteniendo los valores de `CONFIG`; no se importan desde fuera del root de Vite.

### 4.1 Constantes heredadas de `rayas-v2` (no se tocan)

```ts
pivL = 3   pivR = 3   atrPeriod = 14   tolATR = 0.25
minSpan = 8   maxSlopeATR = 1.20   maxEvaluaciones = 12000
```

`tolATR = 0.25` no es un número elegido: está calibrado sobre series reales para que un toque "cuente"
sin que una mecha lo invalide. Cambiarlo cambia todos los veredictos y obliga a subir la versión del motor.

---

## 5. Normalización geométrica

### 5.1 De anclajes a barras

Cada anclaje trae `time` en milisegundos. Se busca el índice de la barra:

- coincidencia exacta → ese índice;
- si no existe (hueco de sesión, fin de semana) → la barra **cerrada** más cercana hacia atrás;
- si la distancia supera 3 barras → el dibujo se marca `fuera_de_rango` y no se usa.

Un dibujo cuyo anclaje cae fuera de la serie cargada **no se extrapola**. Se descarta con motivo.

### 5.2 Recta y pendiente

Para `trendLine` con anclajes A y B:

```
pendiente_px = (precio_B − precio_A) / (bar_B − bar_A)
pendiente_atr = pendiente_px / ATR(14)          // unidades de ATR por vela
```

`pendiente_atr` es la única forma de comparar dibujos: 10 USD por vela no significa lo mismo en BTC que en
EURUSD, pero 0,42 ATR por vela sí.

Si `|pendiente_atr| > maxSlopeATR (1,20)` → el dibujo se considera "raya vertical" y se descarta. No es una
tendencia, es una anotación.

### 5.3 Toques

Para cada pivote `p` (de `pivotes()` con L=3, R=3) con barra entre `bar_A` y la última barra de la serie:

```
dist(p) = |precio_p − precio_en_la_recta(bar_p)|
toque(p) ⇔ dist(p) ≤ 0,25 × ATR(bar_p)
```

Se guardan: número de toques, sus barras, y el **orden temporal**. El orden importa: tres toques
separados 5 velas no son lo mismo que tres toques separados 40.

### 5.4 Desvío (limpieza del trazo)

```
desvio = desviación estándar de dist(p)/ATR(bar_p) sobre los toques
```

- `desvio < 0,10` → trazo limpio, la línea "manda".
- `0,10–0,25` → aceptable.
- `> 0,25` → trazo forzado (la línea pasa por donde al usuario le gustaría, no por donde pasó el precio).
  Este dato por sí solo es un hallazgo (§11, H-01).

### 5.5 Normalización temporal del dibujo

Un dibujo hecho en 1 h y validado en 15 min conserva su significado (dos puntos, una recta), pero el ATR es
distinto. Regla: **el ATR es siempre el de la temporalidad de validación**, y el `meta.coach.tf` guarda en
qué temporalidad se dibujó. Si no coinciden, el veredicto lleva la advertencia `tf_distinta`, y el panel lo
dice: *"dibujaste en 1 h y validé en 15 min; el tamaño de las velas cambia, la recta no"*.

---

## 6. La firma

### 6.1 Formato

```
TEND|dir=alcista|toques=3|pend=+0.42|ancla=P4|desv=0.08|span=0.71|alesc=0.61
```

| Campo | Origen | Buckets |
|---|---|---|
| `TEND` | tipo normalizado (`TEND`, `CANA`, `HORI`, `RANG`, `ABAN`) | — |
| `dir` | signo de la pendiente | `alcista` / `bajista` |
| `toques` | §5.3 | entero 2–8, `8+` se agrupa |
| `pend` | §5.2 | bucket de 0,10 ATR (`+0.40`, `+0.50`…) |
| `ancla` | qué pivote usó: `P1` (más reciente) … `P4` | `P1`–`P4`, `mecha`, `cuerpo` |
| `desv` | §5.4 | bucket de 0,05 |
| `span` | (bar_B − bar_A) / barras de la serie | bucket de 0,05 |
| `alesc` | ratio entre raíces si hay abanico | bucket de 0,05 |

### 6.2 Por qué buckets y no números exactos

Dos personas que dibujan "lo mismo" ponen los extremos a 3 px de distancia. Sin buckets, cada dibujo sería
una firma distinta y nada se podría comparar ni agregar. Con buckets de 0,10 ATR, un desplazamiento menor
a medio ATR produce la misma firma.

Efecto secundario buscado: la firma es **comparable entre usuarios**. Eso permite responder, en local,
"tu dibujo se parece a 1.400 dibujos de tu propio histórico" sin ningún servidor.

### 6.3 Estabilidad

La firma se calcula **solo con velas cerradas** (`closedOnly = true`, heredado). Un dibujo sobre la vela en
formación da una firma que cambia cada tick: eso rompería la reproducibilidad. Mientras la última vela no
cierre, el coach espera.

---

## 7. Familias de estrategia

Una firma no da una estrategia: da una **familia** con una rejilla corta de parámetros. Nunca se buscan
parámetros sueltos hasta que la curva suba (eso es lo que hace Forex Tester y es sobreajuste).

Límite duro: **≤ 120 combinaciones por familia**. Es determinista, acota el tiempo y evita la ilusión de
haber "encontrado" algo entre un millón de pruebas.

### 7.1 F1 — Tendencia (`TEND`)

| Parámetro | Valores |
|---|---|
| entrada | `toque` · `cierre_tras_ruptura` · `retest` |
| stop | `ultimo_pivote` · `0.5 ATR` · `0.8 ATR` · `1.0 ATR` |
| salida | `R 1.0` · `R 1.5` · `R 2.0` · `R 3.0` · `raya_opuesta` · `perder_raya` |

3 × 4 × 6 = 72 combinaciones.

### 7.2 F2 — Canal (`CANA`)

| Parámetro | Valores |
|---|---|
| entrada | `banda_baja` · `banda_baja_confirmada` · `ruptura_banda` |
| stop | `0.3 × anchura` · `0.5 × anchura` · `fuera_de_banda` |
| salida | `banda_opuesta` · `R 1.5` · `R 2.0` |

3 × 3 × 3 = 27.

### 7.3 F3 — Soporte/resistencia (`HORI`)

| Parámetro | Valores |
|---|---|
| entrada | `rebote` · `ruptura` · `ruptura_con_retest` |
| stop | `0.5 ATR` · `0.8 ATR` · `1.2 ATR` |
| salida | `R 1.0` · `R 2.0` · `nivel_siguiente` |

27 combinaciones.

### 7.4 F4 — Abanico (`ABAN`, v1.1)

| Parámetro | Valores |
|---|---|
| raya de referencia | la 1.ª, la 2.ª, la 3.ª |
| entrada / stop / salida | como F1 |

Fuera de la v1.

### 7.5 F5 — Rango (`RANG`)

Bordes del rectángulo como banda: misma rejilla que F2 pero con `ancho` fijo en lugar de pendiente.

### 7.6 La intención declarada (`riskReward` + `arrow`)

Cuando el usuario dibuja una zona de riesgo/beneficio o una flecha, **no** se busca estrategia: se usan sus
niveles como **la regla que dice aplicar**. El coach entonces no adivina; comprueba:

- si su stop real es más estrecho que el dibujado;
- si su objetivo declarado se alcanzó en el histórico con esa entrada;
- cuántas veces el recorrido a favor (MFE, fase 5) llegó al objetivo antes de tocar el stop.

Es la misma validación con otra entrada, y suele ser el veredicto más contundente porque no hay inferencia
que discutir: el usuario ya dijo qué quería hacer.

---

## 8. La inferencia: deducir la regla de un humano

### 8.1 El problema

El usuario no escribe su regla. La aplica. Hay dos fuentes de verdad:

1. **El dibujo** → qué geometría tenía delante.
2. **El diario** → qué hizo y cuándo (tabla `trades` de `db.ts`, ya existe, con MFE/MAE de fase 5).

### 8.2 Cuándo se puede inferir

El coach **se activa con la primera operación cerrada**: en cuanto hay una, infiere qué dibujo explica
las entradas y lo dice. Lo que exige 5 operaciones es la **validación estadística** (P1 de §9.1), no la
inferencia: por debajo de 5 no hay veredicto de las puertas y la confianza es `null`.

| Operaciones cerradas | Inferencia | Validación y confianza |
|---|---|---|
| 0 | **sin inferencia ni veredicto**: solo se comprueba que el dibujo es geométricamente válido (§16) | — |
| 1–4 | sí, **preliminar**: qué dibujo explica las entradas | P1 no aplicable; sin veredicto |
| 5–9 | sí, completa (§8.3) | **orientativa**: se dice y se muestra en cada hallazgo |
| 10–29 | sí, completa | **provisional** |
| 30–99 | sí, completa | **razonable** |
| ≥ 100 | sí, completa | **consolidada** |

Regla de honestidad: con 5 operaciones el coach **habla**, pero dice cuánto pesa lo que dice. La etiqueta
de confianza va delante del primer hallazgo, no escondida en un pie.

### 8.2.1 Por qué la validación empieza en 5 y no en 30

Porque el cliente que acaba de empezar necesita saber **si va por el camino correcto**, y a las 30
operaciones ya ha tomado 25 decisiones sin información. Con 5 el mensaje es distinto y es verdad: *"esto
es lo que parece que haces; aún no hay muestra para asegurarlo"*. Un coach que solo habla a los veteranos
solo sirve a los veteranos, y son los que menos lo necesitan.

### 8.3 Definición de "este dibujo estaba activo en la barra i"

Para un dibujo `d` y una barra `i`, con la barra de entrada de la operación `t`:

```
dist_i   = |cierre_i − recta_d(i)| / ATR(i)
activo   ⇔ dist_i ≤ 0.50
           y (cierre_i − recta_d(i)) tiene el signo de la dirección operada   // compró por encima, vendió por debajo
           y no hubo en [i−8, i−1] ninguna barra con dist ≤ 0.50              // es el primer toque, no el cuarto
```

`0,50` (no `0,25`) porque la entrada real suele estar a media distancia: se entra *cerca* de la línea, no
encima.

### 8.4 Puntuación: cobertura y ruido

```
explicadas   = nº de operaciones para las que el dibujo estaba activo
señales      = nº total de veces que el dibujo estuvo "activo" como primer toque en la serie
cobertura    = explicadas / operaciones
exceso       = señales − explicadas
score        = cobertura − min(0.30, 0.01 × exceso)
```

Se elige el dibujo con mayor `score`. Condiciones mínimas: `cobertura ≥ 0,50` y `score > 0`. Si ninguno las
cumple → **no concluyente** (§16), con la lista de motivos.

Desempates, en orden y escritos en código:

1. Menos parámetros en su familia.
2. Menor `desvio` (trazo más limpio).
3. `id` del dibujo, orden lexicográfico (garantiza resultado único y repetible).

### 8.5 Qué devuelve la inferencia

No un número: una **frase verificable** más la regla ejecutable.

> *"Compraste 34 de tus 51 operaciones en el primer toque a la línea que une el mínimo del 12/03 con el del
> 28/03 (3 toques, sube 3,6 pips por vela). Las otras 17 no las explica ningún dibujo tuyo."*

Esa frase es el corazón del producto: es lo que el usuario no sabía escribir sobre sí mismo.

### 8.6 Honestidad obligatoria

Si el dibujo explica 34 de 51, se dice **34 de 51**. No se redondea a "la mayoría", no se ocultan las 17
huérfanas. Las operaciones sin explicar suelen ser las más informativas: casi siempre son impulsos, y el
hallazgo es *"17 operaciones sin dibujo detrás: pierdes 0,9 pips por operación en ellas"*.

---

## 9. Las tres puertas y los dos controles

Ningún hallazgo se muestra sin pasar esto. Es la diferencia entre un coach y un generador de opiniones.

### 9.1 Las tres puertas

| Puerta | Condición exacta | Si falla, el mensaje es |
|---|---|---|
| **P1 · Muestra** | **≥ 5 operaciones** en calibración | "con 4 operaciones no hay nada que mirar todavía" |
| **P2 · Fuera de muestra** | **≥ 10 operaciones** y último 30 % de la serie (mín. 1.000 barras) con **≥ 5 operaciones propias**: expectancy > 0 **y** profit factor ≥ 1,00 | "funciona en el tramo que ya viste, no en el que no" |
| **P3 · Costes** | con comisión + spread + slippage de fase 2: expectancy > 0 | "los costes se lo comen: 1,2 pips por operación" |

P2 no se puede aplicar por debajo de 10 operaciones: partir 6 operaciones en calibración y validación no
es validar, es repartir la nada. En ese tramo el veredicto es `orientativo` y **se dice que P2 no se pudo
probar**, que es distinto de aprobarla. Si la serie tiene **menos de 1.000 barras**, P2 tampoco se
aplica (`no_aplicable`): el estado máximo es `orientativo` y se dice que el OOS no alcanza el mínimo.

La partición IS/OOS es **fija en el tiempo**, no aleatoria: 70 % calibración / 30 % validación, y el OOS
**no se toca durante la búsqueda**. Si se toca, deja de ser fuera de muestra y P2 es decorativa.

### 9.2 Los dos controles

**Control aleatorio.** Mismas fechas de entrada desplazadas un número aleatorio de velas, 1.000 veces, con
semilla fija. Si la regla no supera el **percentil 95** de esa distribución, no hay edge: hay suerte.

**Control de retraso.** La misma regla entrando **1 vela más tarde**. Si la expectancy se hunde más del
50 %, el "edge" era el instante exacto → sobreajuste. Se reporta como `fragil`.

Ambos son baratos y son exactamente lo que separa a este sistema de un optimizador. El control
aleatorio **no re-optimiza la rejilla**: desplaza las fechas de entrada de la regla ya elegida y
reevalúa `validarTramo` 1.000 veces. Si el presupuesto de C3 lo exige, se reduce el número de
remuestreos y se documenta; la semilla no se cambia.

### 9.3 El resultado tiene cinco estados

| Estado | Cuándo | Qué se muestra |
|---|---|---|
| `valida` | P1 + P2 + P3 y supera el control aleatorio | veredicto completo, con las 3 cifras |
| `fragil` | pasa las puertas pero falla un control | "funciona, pero depende del instante exacto" |
| `orientativo` | 5–9 operaciones (P1 sí, P2 no aplicable) | lo que se ve, con la confianza delante y **un solo hallazgo** |
| `no_concluyente` | falla P1, o la confianza del §10.1 queda por debajo del 60 % | qué falta para tener veredicto |
| `descartada` | falla P2 o P3 | qué la mata, con la cifra |

### 9.4 Cuánto se muestra según la muestra

| Operaciones | Hallazgos que se muestran | Etiqueta |
|---|---|---|
| 5–9 | **1** | `orientativo` |
| 10–29 | **2** | `provisional` |
| ≥ 30 | **3** | `razonable` |
| ≥ 100 | **3** | `consolidada` |

El techo de hallazgos es el mismo mecanismo en los cuatro tramos: cuando hay poca muestra, el sistema no
se calla, **dice menos cosas**. Un hallazgo con 6 operaciones detrás no puede competir por espacio con uno
de 200; si solo cabe uno, cabe el que tiene muestra de verdad.

`descartada` es un resultado **útil**, no un fracaso: evita que el usuario pierda dinero con una regla que
en la app "parecía" buena porque solo miró el tramo que le gustaba.

---

## 10. Semilla, azar y hash

Todo el azar del sistema es **reproducible**:

```ts
// azar.ts
export function mulberry32(seed: number) { /* PRNG 32 bits, sin estado global */ }
export const semilla = (texto: string) => /* primeros 32 bits de SHA-256(texto) */;
```

Prohibido `Math.random()` en `src/coach/`. Si aparece en una revisión, es un bug.

La semilla de cada simulación:

```
seed = semilla(`${MOTOR}|${hashDatos}|${hashDibujo}|${variante}`)
```

- `MOTOR` — versión entera del motor (`1`, `2`, …). Cambia con cualquier cambio de umbral o fórmula.
- `hashDatos` — SHA-256 de la serie canónica (símbolo, temporalidad, primera y última barra, recuento).
- `hashDibujo` — SHA-256 de los anclajes canónicos (JSON con claves ordenadas).
- `variante` — `aleatorio` | `retraso`.

Con eso, el mismo análisis da el mismo resultado en cualquier equipo, hoy y en dos años, siempre que la
versión del motor coincida. Es lo que permite que el informe lleve un hash y que el hash signifique algo.

### 10.1 La confianza, medida y no declarada

La confianza **no es una etiqueta elegida a mano**: se calcula, y con el mismo PRNG del §10.

```
confianza = fracción de 1.000 remuestreos con reemplazo (bootstrap) cuya expectancy > 0
seed      = semilla(`${MOTOR}|${hashDatos}|${regla}|bootstrap`)
```

Se remuestrean las operaciones, no las velas: lo que se mide es *si la ventaja sobrevive a que te toquen
otras 51 operaciones parecidas*, que es la pregunta real del cliente.

| Confianza | Lectura | Qué se hace |
|---|---|---|
| < 60 % | indistinguible del azar | `no_concluyente`; no se emite hallazgo |
| 60–79 % | débil | se emite, con la confianza escrita al lado |
| 80–94 % | razonable | se emite |
| ≥ 95 % | fuerte | se emite, y es el único caso en que se puede decir "solida" |

Efecto buscado: con 5 operaciones el número sale casi siempre entre el 55 % y el 75 %, y el cliente ve por
qué el sistema le dice "sigue operando" sin que nadie se lo tenga que explicar. Con 80 operaciones el
mismo número se estabiliza, y entonces el coach puede afirmar.

---

## 11. Del veredicto al texto: plantillas, no generación

El texto **no se genera**: se elige de una tabla y se rellenan huecos numéricos. Doce reglas en la v1.

| ID | Condición (determinista) | Hallazgo |
|---|---|---|
| H-01 | `desvio > 0,25` | el trazo está forzado: la línea pasa por donde querías, no por donde pasó el precio |
| H-02 | stop real < 0,5 × ATR medio de las operaciones ganadoras | el stop está demasiado cerca (usa MFE/MAE de fase 5) |
| H-03 | MFE medio ≥ 1,5 ATR y captura < 50 % del MFE | sales antes de que el movimiento se complete |
| H-04 | la regla gana en IS y pierde en OOS | se apoya en un tramo concreto de la historia |
| H-05 | expectancy bruta > 0 y neta ≤ 0 | los costes se comen la ventaja |
| H-06 | `toques = 2` y `cobertura < 0,6` | con dos puntos cualquier recta pasa: añade un tercer toque |
| H-07 | entradas `toque` baten a `cierre_tras_ruptura` con margen > 0,3 R de expectancy | entras demasiado pronto/tarde según el caso |
| H-08 | > 20 % de operaciones sin dibujo detrás | parte de tus operaciones no sigue tu propio sistema |
| H-09 | la salida `R 1.0` supera a `R 2.0` en expectancy | tu objetivo declarado no se alcanza con esa entrada |
| H-10 | falla el control de retraso | el resultado depende del instante exacto |
| H-11 | `profit factor ≥ 1,3` en todo el histórico, o sin pérdidas (`profit factor` nulo) con expectancy positiva | no hay nada que arreglar: el hallazgo es "no toques esto" |
| H-12 | muestra en el tramo 5–9 | "esto es lo que parece que haces; con 6 operaciones no es una conclusión" |

### 11.1 Forma fija de cada hallazgo

Tres líneas, siempre las mismas, en este orden:

```
QUÉ VI      → el hecho geométrico o de diario, sin juzgar
QUÉ MEDÍ    → la cifra, con la muestra que la sostiene
QUÉ PROPONGO→ el cambio concreto y su efecto medido
```

**El título no es el diagnóstico técnico: es el problema del cliente.** "El stop está demasiado cerca" describe
una causa; "tu stop te saca antes de tiempo" describe lo que él ya nota. Se usa lo segundo.

Ejemplo completo (EURUSD 15 min, precio 1,08420, ATR = 8,5 pips). Formato definitivo:

> **Tu stop te está sacando antes de tiempo**
>
> Te pasa en 62 de tus últimas 84 operaciones: el precio toca tu stop y luego se va sin ti.
>
> La causa es la distancia. Lo pones a 2,6 pips de la línea, y tú vienes arriesgando 8. Con tan poco
> margen, cualquier retroceso normal te saca.
>
> Prueba con el stop en 1,08352, justo debajo del mínimo del último rebote. Con ese margen, por cada 100
> que arriesgas pasabas de ganar 4 a ganar 21. En los 8 meses que no usé para ajustar nada, sigue
> funcionando: 25 operaciones.

Ese mismo hallazgo, en la jerga del motor, era: *"stop a 0,31 ATR del toque; expectancy 0,04 → 0,21 ATR/op;
OOS 25 ops".* La traducción es trabajo del §11.2, no del que lee.

### 11.2 La capa de lenguaje: pips en pantalla, ATR en el motor

**Decisión: el motor no se toca.** Internamente todo sigue en ATR — umbrales, firma, comparación entre
instrumentos, hash. Cambiarlo rompería la comparabilidad y el determinismo (§12). El ATR **solo** existe
dentro del motor; nunca aparece en pantalla (salvo el anexo técnico).

#### La unidad visible

La unidad por defecto es el **pip**, porque el cliente medio de trading sabe calcularlo y sabe cuánto vale en
su cuenta. El traductor elige la unidad según la ficha del instrumento (`src/data/instruments.ts`, `tickSize`):

| Clase | Unidad en pantalla | Equivalencia |
|---|---|---|
| Forex con feed de 5 decimales (EURUSD, GBPUSD…) | **pips** | 1 pip = 0,00010 = 10 ticks (con la ficha por defecto de 4 decimales, 1 tick = 1 pip) |
| Forex con JPY (USDJPY…) | **pips** | 1 pip = 0,01; ticks según la ficha (por defecto 0,01 = 1 tick) |
| Oro, plata, petróleo | **dólares** (y puntos) | 1 punto = 0,01 USD en XAUUSD |
| Índices (US30, NAS100…) | **puntos** | según `tickSize` del instrumento |
| Cripto | **dólares** | 1 punto = 0,01 USD en BTCUSDT |

La ficha real (`src/data/instruments.ts`) usa 4 decimales en forex no-JPY y 2 en JPY; los ejemplos de
este documento asumen un feed MT5 de 5 decimales. `aUnidad()` debe leer `tickSize` de la ficha y no
asumir 10 ticks.

Regla que no se rompe: **nunca se dice "pips" en un instrumento que no es forex.** En oro, 1 pip no
existe de forma estándar y decirlo es mentir con seguridad. Ahí se habla en dólares, que es como habla
quien opera oro.

#### Las tres reglas de traducción

1. **`aUnidad(valor, instrumento)`** — función pura: ATR → pips/puntos/dólares. Redondeo a 1 decimal en
   pips y a la precisión del instrumento en precio. Nunca "2,63 pips": se dice "2,6 pips".
2. **Comparar con él mismo, no con un libro.** Toda distancia se acompaña de la media del propio cliente:
   *"lo pones a 2,6 pips; tú vienes arriesgando 8"*. Ese contraste es lo que hace la frase comprensible
   sin explicar qué es el ATR.
3. **Señalar, no describir.** La propuesta de stop no es un número en pips abstracto: es **una raya en el
   gráfico** con su precio (1,08352). El cliente ve dónde, no calcula cuánto.

#### Traductor de jerga (obligatorio)

| Jerga interna | Lo que se escribe |
|---|---|
| 0,31 ATR | "2,6 pips" · "2,48 $" · "24 puntos" |
| expectancy 0,04 | "por cada 100 que arriesgas, recuperabas 104" |
| profit factor 0,94 | "por cada 100 que pierdes, ganas 94" |
| fuera de muestra | "en los 8 meses que no usé para ajustar nada" |
| n = 84 | "tus últimas 84 operaciones" |
| MFE 1,4 ATR | "el precio llegó a avanzar 11,9 pips a tu favor antes de girarse" |
| drawdown 18 % | "la peor racha: la cuenta bajó un 18 % desde el máximo" |
| R 2,0 | "ganar el doble de lo que arriesgas" |
| confianza 71 % | "repetí tu prueba 1.000 veces con operaciones parecidas: en 710 salió a favor" |
| OOS, IS, MFE, MAE, PF, DD | **prohibidas en pantalla**. Solo en el anexo técnico del informe |

El anexo técnico —una línea pequeña al pie del informe, o un desplegable "ver cifras exactas"— conserva los
valores en ATR para quien quiera auditar. Es el único sitio donde el ATR es aceptable.

### 11.3 La herramienta de pips: no existe y hay que añadirla

**Hallazgo de la revisión del 25/11/2026:** `@tradecanvas` **no tiene concepto de pip en ninguna parte**.
Una sola mención de "pip" en los tipos (un comentario en `ChartWidget.d.ts:567`); ninguna API ni unidad
de pip en el widget. La herramienta `measure`
mide **precio** (0,00068), no pips (6,8). El eje muestra precio. En la app no hay hoy ningún sitio donde
el cliente pueda ver "esto son 12 pips".

Eso bloquea el §11.2: si el coach dice *"tu stop está a 2,6 pips"* y el cliente **no puede medirlo en su
propio gráfico**, no puede comprobar nada, y el coach pierde autoridad justo en el punto donde la gana.
No es un extra: es la prueba visible de lo que afirma.

#### Qué se construye (tres piezas, de menos a más)

| Pieza | Qué hace | Dónde se engancha |
|---|---|---|
| **Regla de pips** (`coachPipRuler`) | se arrastra de A a B y muestra **pips/puntos/dólares**, % del precio y número de velas; el dinero solo se añadiría con un lote explícito, que hoy no se inventa | plugin de dibujo propio: `chart.registerDrawingTool()` (`Chart.d.ts:824`), interfaz `DrawingPlugin` (`commons/dist/types/drawing.d.ts:174`) |
| **Etiqueta en la línea** | cada `trendLine` / `horizontalLine` muestra a la derecha su distancia en pips a la vela actual | capa `widget.getSlot('chart')` + `chart.getDrawingRect()`; no modifica el dibujo |
| **Item en la barra de estado** | "última vela: 12 pips · desde apertura: +8" | `StatusBarItemSpec` (`widget/types.d.ts:472`), opcional, apagado por defecto |

#### ¿Se usa una librería abierta o se escribe?

Búsqueda del 25/11/2026. Esto es lo que hay:

| Proyecto | Qué aporta | Por qué no |
|---|---|---|
| [`fx-forward-math`](https://github.com/moshejs/fx-forward-math) (MIT, npm, 0 deps) | pip / big figure / pip value, convenciones FX | 1 commit, 0 estrellas: se puede **copiar la fórmula**, no confiar en el paquete |
| [`gfil-calculators`](https://pypi.org/project/gfil-calculators) (MIT, Python + JS, 0 deps) | pips ↔ precio, pip value, ATR, stop por ATR, 30+ instrumentos | segunda tabla de instrumentos que chocaría con `src/data/instruments.ts`; pip de oro distinto por bróker |
| [`@neabyte/forex-calculator`](https://jsr.io/@neabyte/forex-calculator) | pips + profit por lote | está en JSR, no en npm; solo forex |
| [`ctrader-ts`](https://github.com/TheCommandCat/ctrader-ts) | `{ pips: 50 }` resuelto por símbolo (JPY, oro…) | es un cliente de API, no una calculadora |
| [`othmarodev/position-size-calculator`](https://github.com/othmarodev/position-size-calculator) | fórmulas documentadas en una sola página | no es librería; útil como referencia de fórmulas |

**Decisión: no se añade dependencia.** `aUnidad()` son ~40 líneas y la tabla de instrumentos ya existe en
`src/data/instruments.ts` (`tickSize`, `currency`, `assetClass`). Una librería externa traería **una segunda fuente
de verdad** para el pip, que es exactamente lo que el §11.3 quiere evitar: si la regla y el coach calculan
con tablas distintas, divergen, y el cliente lo nota. Se copia la **convención**, no el paquete.

#### El oro no tiene pip, y esto lo confirma

Tres fuentes independientes lo dicen a su manera:

- `gfil-calculators` necesita una tabla propia de pip por instrumento para el oro (no sale de `tickSize`).
- `ctrader-ts` resuelve pips “por símbolo” precisamente porque el oro no sigue la regla FX.
- un MCP de calculadoras **rechaza** XAU/XAG con error explícito: *“their pip and lot size differ by broker”*.

Conclusión, ya escrita en el §11.2: **la palabra pip solo se usa en pares de divisas.** En oro, plata,
índices y cripto se habla en dólares o puntos. No es una preferencia de estilo: es que el pip del oro no
tiene un valor estándar y afirmarlo sería un error que el cliente descubriría al operar.

#### La regla que hace que esto valga

Las tres piezas y el coach usan **la misma función** `aUnidad()` (§11.2). Consecuencia, por construcción:

> el número que mide el cliente arrastrando la regla y el número que dice el coach **no pueden divergir**.

Ese es el motivo real de construirla: no es una calculadora, es la fuente única de la unidad. Si el
cliente mide 2,6 pips y el coach dice 2,6 pips, la discusión sobre el diagnóstico empieza en igualdad.

#### Reglas heredadas

- En forex: pips. Fuera de forex: **nunca** la palabra pips — dólares (oro, cripto) o puntos (índices).
- 1 decimal en pips ("2,6", no "2,63"); precisión del instrumento en precios.
- Sin lote cargado en el diario, la regla muestra pips y %, y omite el dinero. No inventa un lote.

**Fase: C4a**, antes de C4. 2–3 días.

Prueba de aceptación: arrastrar la regla de 1,08420 a 1,08352 en EURUSD (feed de 5 decimales) muestra **6,8 pips**; el mismo
tramo en XAUUSD muestra **2,48 $** y no usa la palabra pips; y en la misma serie, la regla y el coach dan
exactamente el mismo número.

### 11.4 Límites de presentación

- Máximo **3 hallazgos** por análisis, ordenados por impacto medido (delta de expectancy × muestra).
- Si hay más de 3, el resto va a "otros", plegado y sin protagonismo.
- Nunca dos hallazgos que digan lo mismo con distinto número.
- Si H-11 aparece, es **el único** que se muestra. Un coach que dice "cámbialo todo" cuando funciona
destruye la confianza más rápido que uno que no dice nada.
- El pie es fijo: *"Esto no es una predicción: es lo que hizo tu regla en 84 operaciones de historia."*

---

## 12. Determinismo: qué se promete exactamente

| Se promete | No se promete |
|---|---|
| Mismo dibujo + mismos datos + misma versión de motor → mismo veredicto | Que dos usuarios con dibujos distintos lleguen al mismo número |
| Cada informe lleva hash de entrada y versión de motor | Que el veredicto de hoy siga valiendo cuando cambien los datos |
| Todo el cálculo ocurre en el equipo del usuario | Resistencia a la manipulación del binario (§14.3) |

El hash del informe:

```
sha256( JSON canónico{ motor, hashDatos, hashDibujo, seed, veredicto, hallazgos } )
```

Se muestra en el pie del informe, en gris y en pequeño. No es decoración: si alguien discute un resultado,
se puede recalcular. Y es lo que permite que un informe compartido sea verificable sin servidor.

---

## 13. Modelo de datos

### 13.1 IndexedDB (amplía `src/data/db.ts`)

| Store | Clave | Contenido |
|---|---|---|
| `drawings` | `id` | `DrawingState` tal cual lo da el chart, con `meta.coach` |
| `coach_informes` | `hash` | informe completo (§13.2), inmutable |
| `coach_indice` | `[hashDatos, hash]` | índice para comparar dibujos del mismo dataset |

`drawings` va separado de `trades`: son vidas distintas. Borrar operaciones no debe borrar dibujos.
`src/data/db.ts` está en `DB_VERSION = 5`; los stores `coach_informes` y `coach_indice` se crean en
`onupgradeneeded` sin tocar `datasets`, `trades`, `meta`, `instruments`, `m1blocks` ni `drawings`.
(`drawings` se añadió en la versión 4; los informes, en la 5.)

### 13.2 Informe (JSON canónico)

```json
{
  "motor": 1,
  "creado": 1795651200,
  "datos": { "simbolo": "BTCUSDT", "tf": "15m", "desde": 1700000000, "hasta": 1795000000, "hash": "…" },
  "dibujo": { "tipo": "trendLine", "anclas": [{ "bar": 812, "precio": 61240 }, { "bar": 1204, "precio": 68910 }], "hash": "…" },
  "firma": "TEND|dir=alcista|toques=3|pend=+0.42|ancla=P4|desv=0.08|span=0.71",
  "inferencia": { "cobertura": 0.67, "explicadas": 34, "operaciones": 51, "regla": "F1|toque|ultimo_pivote|R2" },
  "puertas": { "p1": true, "p2": true, "p3": false, "control_aleatorio": 0.97, "control_retraso": 0.41 },
  "estado": "descartada",
  "metricas": { "expectancy_atr": -0.03, "pf": 0.94, "n": 51, "n_oos": 22, "captura_mfe": 0.44 },
  "hallazgos": [{ "id": "H-05", "delta": -0.12 }],
  "seed": 3141592653,
  "hash": "9f2c…"
}
```

Se guarda **el veredicto completo**, no solo los tres hallazgos: si mañana sube el motor, el informe viejo
sigue siendo legible y comparable.

---

## 14. Acceso: solo clientes de pago

### 14.1 La regla

**Los usuarios gratuitos y los de prueba no tienen el coach.** No hay panel bloqueado, no hay vista previa,
no hay "desbloquea con el plan": el módulo no se monta (en la v1 actual se oculta; C5 lo saca del
bundle con `import()` dinámico).

Esto es una decisión de producto, no una limitación técnica: el coach ha costado investigación, geometría y
validación, y es la razón más concreta para pagar en un producto que ya se puede usar gratis.

### 14.2 Cómo se aplica (sin servidor)

El permiso **ya está implementado** y se deriva del `plan` firmado, no de un campo aparte: cualquier
plan de pago produce `coachVisible: true`; prueba y lectura, `false` (`src/license/entitlement.ts`).
Eso evita reemitir los `.lic` que ya existen y mantiene la regla del §14.4. El payload real de un
`.lic` es el de `src/license/types.ts`:

```json
{ "v": 1, "pid": "…", "plan": "3m", "days": 90, "issuedAt": 1795000000, "notBefore": 1795000000,
  "expiresAt": 1802771200, "hwid": "",
  "pays": [{ "net": "bep20", "txid": "0x…", "amount": "25470000", "at": 1795000000 }],
  "ref": "…", "dias_extra": 9, "codigo_propio": "…" }
```

- `plan` de pago → el panel se monta. `plan` no puede faltar: el token no verifica sin él.
- `motor` → versión del motor con la que se emitió el **informe** (`InformeCoach.motor` =
  `veredicto.version`). El campo de licencia `motor`/`motor_distinto` **se retiró con la migración
  SaaS**: el servidor ya no emite `motor` y el orquestador fija `motor: 1`, por lo que hoy no hay
  comparación licencia↔app que hacer. (Era el campo opcional del `.lic` que firmaba
  `tools/generar-licencia.mjs --motor`.)
- `ref`, `dias_extra` y `codigo_propio` son los campos de `plan_referidos.md`; no cambian el gate.

Un solo punto de decisión en `main.ts` (API real):

```ts
const lic = await estadoLicencia();
if (lic.coachVisible) {
  const { montarPanelCoach } = await import('./coach/panel');
  montarPanelCoach(chart, db);
}
```

**Estado actual:** el panel se monta en el diario y carga `agregador`/`panel`/`informe`/`exportar` con
`import()` después de comprobar `coachVisible`; el gráfico hace lo mismo con la captura y C4a. El código
del coach no viaja al usuario gratuito.

Consecuencia útil: el paquete del coach **no viaja** al usuario gratuito. Ni peso, ni código, ni curva de
aprendizaje.

### 14.3 Qué se puede y qué no se puede defender

| Afirmación | Realidad |
|---|---|
| "Un usuario gratuito no ve el coach" | Cierto en la app oficial tal cual se distribuye |
| "Es imposible parchearlo" | **Falso**: es código local. El que sepa editar el binario, lo edita |
| "Vale la pena parchearlo" | Es la pregunta correcta: por eso el coach se apoya en el diario y en la historia del usuario. Sin tus datos no vale nada parcheado, y los datos son de él, no tuyos |

Igual que con la prueba reiniciable (`plan_referidos.md` §2): el agujero se asume y se diseña para que no
salga de ahí valor monetizable. No se pone DRM agresivo en un producto offline; se pone un producto cuya
copia pirata no sirve de mucho.

### 14.4 Qué pasa en los planes

| Plan | Coach |
|---|---|
| Gratuito / prueba | no existe |
| Cualquier plan de pago (1 m, 3 m, 6 m, 12 m) | completo: análisis ilimitados, informe exportable, comparación entre dibujos |

**Decidido: todos los planes de pago, sin distinción.** Un cliente que paga 9,99 no recibe un coach peor
que el que paga el anual: recibe el mismo. No hay constante que diferencie: `coachVisible` se deriva de
`estado === 'licencia'` en `src/license/entitlement.ts`; si algún día hay razón para partir, ese es el
punto único. La diferenciación entre planes ya existe en el precio y los días, que es donde el cliente
la espera.

### 14.5 La venta

Como no hay panel bloqueado dentro de la app, la venta ocurre donde sí se puede: la página del producto, la
captura del informe real en las redes, y el informe que un cliente comparte con su código de referido
(§15). Nada de esto requiere servidor.

---

## 15. Encaje con el resto del sistema

| Pieza existente | Cómo la usa el coach |
|---|---|
| `plan_backtesting_global.md` fase 2 (costes) | Puerta P3, sin recalcular nada |
| fase 5 (MFE/MAE) | Hallazgos H-02 y H-03 |
| fase 8 (fuentes M1) | **Requisito de P2**: sin historia larga, el OOS no es OOS |
| `plan_pagos_licencias.md` | Gate derivado del `plan` y `motor` opcional en el `.lic`; el coach no añade cobro nuevo |
| `plan_referidos.md` | El informe exportable lleva el código del referidor |
| `src/data/db.ts` | Stores nuevas (§13.1); `trades` sin tocar |
| `../rayas-v2/motor.mjs` | Se portan `atrSerie`, `pivotes`, `validarTramo` con su `CONFIG` (repo hermano; no se importa desde fuera del root) |
| `@tradecanvas/chart` | Captura de dibujos (§3.1) |

### 15.1 El informe como pieza de crecimiento

El cliente de pago exporta una imagen/PDF de una página. Lleva:

- la captura de su dibujo con los toques marcados;
- el veredicto en una línea y las tres cifras;
- sus tres hallazgos;
- el hash, la versión del motor y la fecha;
- su código de referido, pequeño, al pie.

El que lo recibe ve un diagnóstico de un dibujo real, hecho sobre datos reales, y entiende en cinco segundos
qué hace el sistema. No es publicidad: es la prueba. Y no requiere servidor, ni subida de datos, ni permiso
de nadie.

---

## 16. Cuándo el coach dice "no concluyente"

Resultado de primera clase, con motivos explícitos y una instrucción concreta:

| Motivo | Qué se le dice |
|---|---|
| `pocas_operaciones` | "con 4 operaciones cerradas no hay nada que mirar; a partir de 5 empiezo" |
| `dibujo_sin_toques` | "tu línea no toca el precio en ningún pivote: dibújala sobre los extremos reales" |
| `dibujo_vertical` | "tu línea sube 12 pips por vela: eso no es una tendencia, es una raya vertical" |
| `dibujo_forzado` | "tus toques se desvían 2,6 pips de la línea: pasa por donde querías, no por donde fue el precio" |
| `fuera_de_rango` | "el dibujo empieza antes de los datos cargados" |
| `sin_dibujos` | "dibuja la línea que usas para entrar y vuelve" |

Un coach que acierta el 70 % de las veces y admite el 30 % restante se usa durante años. Uno que siempre
tiene algo que decir se deja de abrir a la semana.

---

## 17. Plan de implementación

### C0 — Captura y geometría (2–3 días)

- Store `drawings`, eventos `drawingCreate`/`drawingUpdate`/`drawingRemove`, `setDrawings` al cargar.
- `tipos.ts`, `geometria.ts` (mapeo tiempo→barra, pendiente en ATR, toques, desvío).
- Sujeto al plan de pago (`coachVisible`) desde el primer día: no se construye nada que luego haya que
  esconder.

Prueba de aceptación: dibujar un `trendLine` sobre una serie de prueba y obtener
`{toques: 3, pend: 0.42, desv: 0.08}`; recargar la app y que el dibujo siga con la misma firma.

### C1 — Firma y familias (3–4 días)

- `firma.ts` con buckets y hash; `familias.ts` con F1, F2, F3, F5 y la tabla del §7.

Prueba: dos dibujos desplazados 0,1 ATR dan la misma firma; desplazados 1 ATR dan firmas distintas.

### C2 — Inferencia (4–6 días)

- `inferir.ts` con §8.3 y §8.4; estados de muestra (§8.2).

Prueba: con un diario sintético generado a partir de una regla conocida, la inferencia recupera esa regla
en ≥ 8 de 10 casos.

### C3 — Validación (5–7 días)

- `validar.ts`, `azar.ts`: bucle headless, costes de fase 2, IS/OOS, controles, cinco estados
  (`valida`, `fragil`, `orientativo`, `no_concluyente`, `descartada`).
- Presupuesto: un análisis completo ≤ 3 s en el equipo objetivo; el control aleatorio reutiliza la regla
  ya elegida (no re-optimiza la rejilla).

Prueba: la misma entrada con la misma semilla da el mismo informe byte a byte en dos ejecuciones; y una
regla aleatoria **no** pasa P2 en 95 de 100 casos. Con 5 operaciones el estado es `orientativo`, P2 sale
`no_aplicable` y se muestra **un** hallazgo; con 40 el estado puede ser `valida` y se muestran 3.

### C4a — Herramienta de pips (2–3 días)

- `unidades.ts` con `aUnidad()` (§11.2) — la comparten la regla, las etiquetas y el coach.
- `pipRuler`: plugin de dibujo registrado con `chart.registerDrawingTool()`.
- Etiqueta de distancia en `trendLine` / `horizontalLine`; item opcional en la barra de estado.

Prueba: ver §11.3 — 6,8 pips en EURUSD, 2,48 $ en XAUUSD (sin la palabra pips), y coincidencia exacta con
el número que usa el coach.

### C4 — Panel y textos (3–5 días)

- `hallazgos.ts` con las 12 reglas y las plantillas; panel de 3 + "otros".
- Consume `aUnidad()` de C4a para todos los números visibles (§11.2).

Prueba: ningún hallazgo se muestra sin su cifra y su muestra; H-11 aparece solo; y una prueba de grep sobre
las cadenas de pantalla **no encuentra "ATR", "expectancy" ni "PF"** en ningún texto visible.

### C5 — Informe y puerta comercial (2–3 días)

- `informe.ts`: JSON canónico, hash, exportación a imagen, hueco de referido.
- Gate en `estadoLicencia().coachVisible` (derivado del `plan` firmado) y soporte de `motor` opcional en
  `tools/generar-licencia.mjs`.

Prueba: un `.lic` de prueba o lectura no carga el chunk del coach (verificado en el build); un `.lic` de
pago lo carga y produce el informe completo. Si se añade `motor`, el emisor lo firma y la app lo compara.

**Total: 4–6 semanas de trabajo efectivo** (la suma de fases da 21–31 días). C0, C4a y C4 tocan UI;
C1–C3 son lógica pura y testeable.

---

## 18. Decisiones cerradas y pendientes

Cerradas en esta especificación:

1. Coach **solo para clientes de pago**; gratis y prueba no lo tienen (§14.1).
2. **Determinista de punta a punta**; sin LLM; azar con semilla y prohibición de `Math.random()` (§10).
3. Vocabulario inicial de **6 tipos** de dibujo (§3.2).
4. Inferencia con **dibujo + diario**, activa **desde la primera operación**, validación desde 5 y confianza creciente (§8.2).
5. **Tres puertas + dos controles**, con umbrales exactos (§9).
6. Texto por **plantillas** (12 reglas), máximo 3 hallazgos, menos según la muestra (§9.4, §11).
7. Informe con **hash y versión de motor**; gate derivado del `plan` firmado y `motor` opcional en el
   `.lic` (§12, §14.2).
8. Coach en **todos los planes de pago**, mismo producto en todos (§14.4).
9. **Motor v1**, todo el coach dentro de la v1 (§12).
10. **El motor se queda en ATR; la pantalla habla en pips** (puntos o dólares fuera de forex). El ATR
    solo aparece en el anexo técnico del informe (§11.2).
11. Se añade una **herramienta de pips** propia, porque la librería del gráfico no tiene el concepto
    de pip y sin ella el cliente no puede comprobar lo que el coach le dice (§11.3, fase C4a).
12. Lo que **no** se promete (§1.3).

Pendientes antes de escribir código:

1. ~~¿Todos los planes de pago o solo los superiores?~~ **Cerrado: todos** (§14.4).
2. ~~¿Desde cuántas operaciones se activa?~~ **Cerrado: infiere desde 1; valida desde 5**, con confianza creciente (§8.2, §10.1).
3. ~~Versión del motor y política de subida.~~ **Cerrado: v1, todo dentro de la v1**; la versión sube
   solo si un cambio altera veredictos ya emitidos (§12).
4. Decidir si el diario se puede **importar** (CSV) para que un cliente nuevo tenga muestra desde el día uno.
5. Aprobar el texto del panel y del informe (no se redacta aquí: va con la app, como el §16 de referidos).
6. **Feed de forex:** decidir si la ficha sube a 5 decimales (0,00001) o los ejemplos y `aUnidad()` se
   ajustan a la ficha actual de 4 (1 tick = 1 pip). Recomendado: dejar la ficha como está y que
   `aUnidad()` lea `tickSize`; los ejemplos de este documento asumen MT5 con `digits = 5`.

### Revisión de coherencia (27-11-2026)

| Hallazgo | Corrección aplicada |
|---|---|
| La cabecera decía "nada implementado" y "fase 8 cerrada". | Estado real: v1 de diario implementada; fase 8 con núcleo. |
| `coach.ts` figuraba como orquestador con DOM, pero el archivo actual es puro (`analizarCoach`). | El orquestador futuro pasa a `panel.ts`; `coach.ts` queda como v1 puro. |
| §14.2 usaba `coach: 1`, `exp` y `verificarLicencia()`, que no existen. | Se documenta el payload real y `estadoLicencia().coachVisible`; `motor` queda opcional. |
| El gate "no viaja al gratuito" no se cumple en la v1 (import estático). | Marcado como tarea obligatoria de C5. |
| §9.1 no decía qué pasa con P2 si la serie tiene < 1.000 barras. | P2 = `no_aplicable`; el estado máximo es `orientativo`. |
| §8.2 decía que con 0–4 operaciones "valida el dibujo", pero P1 exige 5. | Con 0–4 solo se comprueba la geometría; no hay veredicto. |
| §17 C3 hablaba de "cuatro estados" y §9.3 define cinco. | Corregido a cinco. |
| El ejemplo del §11.1 daba 41 operaciones OOS sobre 84 totales (70/30 daría ~25). | Corregido a 25. |
| `1 pip = 10 ticks` no es universal: la ficha por defecto usa 4 decimales (1 tick = 1 pip). | La tabla distingue ficha de 4 y de 5 decimales; los ejemplos asumen feed de 5. |
| `instruments.ts` estaba sin ruta y `rayas-v2` parecía parte del repo. | Rutas reales: `src/data/instruments.ts` y `../rayas-v2/motor.mjs` (repo hermano). |
| `coach_indice` con clave `hashDatos` solo guardaría un dibujo por dataset. | Clave compuesta `[hashDatos, hash]`. |
| Añadir stores no mencionaba la migración. | `DB_VERSION` 3 → 4. |
| El total de días (21–31) no cuadraba con "3–4 semanas". | 4–6 semanas. |
| `COACH_POR_PLAN` no existe. | Eliminada; el gate se deriva del plan. |
| Numeración duplicada en §18 (dos "11"). | Corregido a 12. |
| `@tradecanvas` sí tiene una mención de "pip" (un comentario), no cero. | Precisado en §11.3. |
| Faltaba presupuesto de tiempo para los controles. | Añadido a C3; el control no re-optimiza. |

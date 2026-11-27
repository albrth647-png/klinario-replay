# Diferenciación de mercado — huecos verificados y funciones propuestas

> Estado: **investigación cerrada, nada implementado todavía.**
> Fecha: 27 de noviembre de 2026.
> Depende de `plan_backtesting_global.md` (fases 0–8), `plan_coach_determinista.md` (motor de dibujos y
> `src/coach/geometria.ts`) y `plan_pagos_licencias.md` (token `.lic`).
> Continuación de otra capa (ideas de categoría, no incrementales): `plan_escuela_verificable.md`.
>
> **Aviso de alcance.** Este documento usa «nadie» en el sentido estricto de *«no aparece en ninguna de las
> fuentes revisadas el 26–27 de noviembre de 2026»* (comparativas de 2026, fichas de Google Play y App
> Store, y repositorios de GitHub). No es una afirmación de imposibilidad: puede existir un proyecto
> abandonado de tres usuarios. Lo que sí queda demostrado es que **ningún producto con distribución real
> lo ofrece hoy**, que es lo que importa comercialmente.
>
> **Restricciones del dueño del producto:** presupuesto 0 € (no hay Google Play ni App Store de pago), sin
> servidor, sin cuentas, sin LLM. Todo lo propuesto aquí es código local sobre lo que ya existe.

---

## 1. La posición, en una frase

> **El único replay de mercado que funciona sin cuenta, sin internet y sin suscripción — y el único que
> mide lo que haces mientras repasas, no solo lo que ganas.**

Eso no es un eslogan: sale de la matriz del §3. Cada una de las tres partes es comprobable y ninguna
competidor de la investigación las reúne a la vez.

---

## 2. Los competidores, por capas

### 2.1 Capa A — SaaS de navegador y escritorio

| Producto | Precio | Qué tiene | Punto débil |
|---|---|---|---|
| **FX Replay** | 0 $ limitado · 17,99 $/mes · 35 $/mes Pro | 120+ pares, replay, journal, sync MT4/5, Mentor AI, prop simulator, Monte Carlo, datos de segundos | Nube, suscripción, límites por plan, requiere internet |
| **Forex Tester** (Online/Desktop) | 149–199 $ único · 199 $/año | Hasta 10 gráficos sincronizados, ticks de 23 años, spreads variables, cuentas múltiples, robots | Escritorio/Windows, datos premium de pago, journal flojo |
| **TradingView** | 14,95–69,95 $/mes | Bar Replay, 50 indicadores, Pine Script | Replay diario solo en gratis; **no guarda las operaciones del replay**; sin journal |
| **TradeZella** | 26–99 $/mes | Journal + backtest + Trade Replay + Zella AI + sync de prop firms | Nube, caro, sin modo offline |
| **TradesViz** | Suscripción | Replay multi-símbolo, opciones, **coach determinista de 16–21 detectores**, prop mode | Nube, precio alto, orientado a acciones y futuros |
| **TraderSync** | 22–30 $/mes | Market Replay 250 ms, 700+ brókeres | Journal primero, replay secundario |
| **MerlinTrade** | Pro | Ghost Replay, **what-if lab**, chart replay MT5 | Nube, atado a MT5 |
| **JarvQuant** | Elite | Replay, prop simulator, Strategy Builder sin código, coach IA | Nube, ecosistema caro |
| **OpenCandle** | Source-available, escritorio | 223 indicadores, 89 herramientas, replay, strategy tester, paper | Windows, sin móvil |
| **TradeOnReplay** | 89 $ pago único | Replay local, 37 indicadores, 36 dibujos, sin suscripción | Escritorio, en lista de espera |
| **A-Backtest** | 0 $ (todo incluido) | Replay, 83 indicadores, 36 dibujos, heatmaps, web + móvil | PnL calculado en servidor |
| **DayTradeDrill · ChartMini · Gainium · Fips · TestMax · BacktestingMax · TradingSim · Backtrex · Leaf Edge** | 0–449 $/año | Replay + modo ciego + reglas de prop firm + estadísticas | Todos nube/web |

### 2.2 Capa B — Móvil y offline (competencia directa)

| Producto | Distribución | Qué tiene | Punto débil |
|---|---|---|---|
| **ForexRewind** | Android · anuncios + IAP · 1.000+ descargas | Offline-first, vela a vela, 1×–20×, **blind randomization**, M1→D desde M1 | Pocos instrumentos, anuncios, sin coach |
| **BacktestX** | Android + iOS · **50.000+ traders** | Offline, 270 símbolos, 8 años, MTF, dibujos, **Battle Mode** con ranking | Datos limitados a su catálogo, batallas en servidor |
| **TradingLog** | Android/iOS | Journal sin cuenta, 10 trades gratis, **Pro pago único**, importa MT4/5 | No tiene replay |
| **Sereo** | Android | Journal offline, **pago único, sin cuenta** | No tiene replay |
| **K.M.F.** | Android | Journal nativo, tilt detection, perfil de personalidad | Solo journal |
| **Pipsnote** | — | Replay + journal + sync MT5 | Requiere MT5 |

### 2.3 Capa C — GitHub

| Proyecto | Qué hace | Qué le falta |
|---|---|---|
| **fx-freeplay** | Offline, CSV, resampling, hasta **4 gráficos**, watchlist | Journaling «en camino»; sin licencia ni empaquetado |
| **candledrill** | 2 gráficos enlazados, **save points**, deshacer fills, 0,5–120 velas/s | Sin diario, sin métricas |
| **LocalBarReplay** | Replay + puente WebSocket a Python/ML | Herramienta de desarrollador |
| **ReplayTrade · Perp-Replay · Chart_Replay_Tool · trading-replay-lab · market_time_machine** | Replay sobre lightweight-charts | Clones sin producto |
| **opencandle** | 223 indicadores, 89 herramientas, estrategia, paper | Escritorio, pesado |
| **TradeOpen** | Agentes de IA compitiendo sobre cinta ciega, decisiones registradas antes del fill | Experimental, servidor |

**Lectura de la capa C:** el «replay barato» está commoditizado. Hay decenas de clones con
`lightweight-charts`. Lo que casi nadie tiene es **producto terminado, móvil, offline y con licencia**.

---

## 3. Matriz de paridad

`●` lo tiene · `◐` parcial o de pago · `—` no lo tiene

| Capacidad | FX Replay | Forex Tester | TradingView | TradeZella | TradesViz | ForexRewind | BacktestX | TradingLog | **Klinario** |
|---|:--:|:--:|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| Replay vela a vela | ● | ● | ● | ● | ● | ● | ● | — | **●** |
| Multi-timeframe | ● | ● | ● | ◐ | ● | ● | ● | — | **●** |
| Indicadores | ● | ● | ● | ◐ | ● | ◐ | ● | — | **●** |
| Dibujo | ● | ● | ● | ◐ | ● | ◐ | ● | — | **●** |
| SL/TP y R | ● | ● | ◐ | ● | ● | ● | ● | ◐ | **●** |
| Diario de operaciones | ● | ◐ | — | ● | ● | ◐ | ◐ | ● | **●** |
| Funciona sin internet | — | ● | — | — | — | ● | ● | ● | **●** |
| Sin cuenta de usuario | — | ● | ◐ | — | — | ● | ◐ | ● | **●** |
| Pago único (no suscripción) | — | ● | — | — | — | — | — | ● | **●** |
| Cualquier CSV, cualquier serie | — | ◐ | — | — | — | — | — | — | **●** |
| Datos gratis sin API key | — | — | ◐ | ◐ | — | ◐ | ● | — | **●** |
| Modo ciego (oculta fecha/símbolo) | — | ◐ | — | — | — | ● | ● | — | **●** |
| Modo ciego con precios normalizados | — | — | — | — | — | — | — | — | **—** |
| Puntuación de vistazos al futuro | — | — | — | — | — | — | — | — | **—** |
| Tiempo de decisión por vela | — | — | — | — | — | — | — | — | **—** |
| Retos por archivo, sin servidor | — | — | — | — | — | — | ◐ | — | **—** |
| Auditoría contra tus propios dibujos | — | — | — | — | — | — | — | — | **—** |
| Velocidad adaptativa a tus niveles | — | — | — | — | — | — | — | — | **—** |
| Coach determinista offline | — | — | — | ◐ | ● | — | — | — | **—** (en curso) |
| Escribir una estrategia y ejecutarla | — | ◐ (EA de MT4/5) | ● (Pine) | — | — | — | — | — | **—** |
| Ese script corre sin internet | — | ● | — | — | — | — | — | — | **—** |
| Bots adversarios como contraparte | — | — | — | — | — | — | — | — | **—** |
| Tu script contra bots, misma arena | — | — | — | — | — | — | — | — | **—** |
| Simulación repetible y verificable | — | ◐ | ◐ | — | — | — | — | — | **—** |

**Ojo con la fila de scripts: ahí sí hay competencia y hay que decirlo.** Pine Script existe desde 2013 y
Forex Tester ejecuta EAs de MT4/MT5. El claim **no** es «tienes scripting»; es la tríada: *offline*, **con
contraparte adversarial** y **reproducible hasta el hash**. Un backtest de Pine te dice cuánto habrías
ganado en un mercado que se deja ganar; el de aquí te dice cuánto pierdes cuando alguien te ve venir.

Las filas del coach en adelante son el negocio. Las cinco primeras son higiene: sin ellas no eres opción, con
ellas no te diferencias.

---

## 4. Lo que ya está resuelto y no hay que tocar

Verificado en el código antes de escribir este plan:

| Pieza | Estado |
|---|---|
| Gráfico propio con 18 tipos, 134 indicadores, 76 herramientas (`@tradecanvas/chart` 2.17.1) | Hecho |
| Descarga de datos gratis sin API key (Binance, FXAbsolute 15 instrumentos 2021–2026) | Hecho |
| `chart.on('visibleRangeChange')` y `chart.on('replayStep')` | Hecho |
| `chart.getDrawings()` / `setDrawings()` / `removeDrawing()` | Hecho |
| Diario con MFE/MAE (fase 5) y costes (fase 2) | Hecho |
| Licencia `.lic` firmada P-256, prueba 7 días, modo lectura, planes en centavos | Hecho |
| 252 pruebas y cobertura 94,5 / 87,14 / 91,53 / 96,64 % | Hecho |

---

## 5. Las nueve propuestas

Cada una lleva: qué es, por qué nadie la tiene, cómo se construye sobre lo existente, archivos, esfuerzo y
**prueba de aceptación** (la condición que la da por terminada).

---

### D-1 · Replay forense — «Puntuación de honestidad»

**Qué es.** La app detecta cuándo el usuario mira el futuro y lo cuenta. Al cerrar la sesión:

```
Honestidad 92/100 · 7 vistazos · 2 cambios de temporalidad antes de entrar
```

Un «vistazo» es cualquiera de estos tres hechos, medidos sobre el cursor del replay:

1. el rango visible se extiende más allá de la última vela revelada;
2. se cambia de temporalidad en los 60 s previos a una entrada;
3. se hace zoom-out hasta que el rango visible supera en 3× la ventana que había al empezar.

**Por qué nadie la tiene.** El anti-lookahead existe en especificaciones de ingeniería
(`trading-replay-lab`) y en el registro de decisiones de TradeOpen, pero **ningún producto se lo dice al
usuario como métrica**. Y es exactamente el dolor del trader: practicar engañándose a sí mismo.

**Cómo se construye.** `visibleRangeChange` ya está suscrito en `main.ts`; se guarda `visibleFrom` y se
añade `visibleTo`. El tiempo de la última vela revelada sale del índice del replay que ya mantiene el
motor. Comparación de enteros, sin dependencias.

| Archivo | Cambio |
|---|---|
| `src/app/sesion.ts` (nuevo) | contadores, cálculo de la puntuación, persistencia |
| `src/main.ts` | suscripción a `visibleRangeChange` + `replayStep`; paso del cursor |
| `src/app/journal.ts` | tarjeta de honestidad en el resumen de sesión |
| `src/data/db.ts` | store `sesiones` con los contadores |

**Esfuerzo:** 2–3 días. **Riesgo:** bajo (solo lectura de eventos).

**Verificación previa obligatoria:** confirmar en `Chart.d.ts` la forma exacta del payload de
`visibleRangeChange` (¿`Offset`? ¿`Logical`? ¿`from/to` en tiempo?). No se codifica hasta verlo.

**Aceptación.** Con una serie de 500 velas y el cursor en la 200: pulsar «ir al final» tres veces y luego
entrar produce `vistazos = 3`. Una sesión sin tocar el rango produce `vistazos = 0` y `honestidad = 100`.

---

### D-2 · Modo ciego real — precios normalizados

**Qué es.** Además de ocultar símbolo y fecha, se transforma la serie: `precio' = k · precio + b`, con `k`
aleatorio por sesión y redondeo coherente. EURUSD a 1,0850 se convierte en 3,4217. **Los patrones son
idénticos; la memoria de niveles deja de servir.** Al terminar se revela activo y factor.

**Por qué nadie la tiene.** El blind mode de Gainium, ForexRewind, DayTradeDrill y Leaf Edge oculta
*etiquetas*. Ninguno transforma los *precios*. Tú sigues reconociendo «esto es BTC en 60k» o «esto es el
1,08 de siempre».

**Cómo se construye.** Una transformación afín en el punto donde la serie entra al gráfico.

| Archivo | Cambio |
|---|---|
| `src/data/transformar.ts` (nuevo) | `normalizar(velas, k, b)` y `desnormalizar(precio)`, puras |
| `src/main.ts` | aplicar antes de `createChart`; restaurar al revelar |
| `src/app/journal.ts` | guardar `factor` por sesión para des-normalizar el PnL |

**Cuidado obligatorio:** los indicadores invariantes a escala (EMA, RSI, MACD, Bollinger) funcionan sin
tocar nada. Los que dependen de valores absolutos (ATR en precio, spread fijo, distancia en pips) cambian de
escala, así que el spread se normaliza también y las distancias se muestran **en porcentaje**, nunca en
pips, mientras el modo esté activo. Sin esto, el usuario ve un ATR de 0,0004 sobre un precio de 3,42.

**Esfuerzo:** 2 días + 1 de validación de indicadores. **Riesgo:** medio.

**Aceptación.** La misma serie con `k = 3,42` y `k = 1` da los mismos patrones de cruce de EMA y el mismo
RSI en cada barra (tolerancia 1e-9). El PnL de una operación es idéntico tras des-normalizar.

---

### D-3 · Tiempo de decisión por vela

**Qué es.** Cada vez que se revela una vela arranca un cronómetro hasta que se coloca orden o se avanza
vela. En el resumen:

```
Tu tiempo medio de decisión: 11 s
Tus operaciones ganadoras: 7 s · tus perdedoras: 24 s
```

**Por qué nadie la tiene.** Ningún producto de la investigación mide latencia de decisión. Es la señal más
barata que existe de duda, y la duda correlaciona con pérdida en casi cualquier sistema.

**Cómo se construye.** `replayStep` ya existe. `performance.now()` al revelar, al colocar y al cerrar.
Dos campos nuevos en el registro de la operación.

| Archivo | Cambio |
|---|---|
| `src/main.ts` | marcas de tiempo en `replayStep` y en el `fill` |
| `src/app/journal.ts` | campos `ms_decision`, `ms_hasta_salida`; tarjeta estadística |
| `src/data/db.ts` | migración aditiva de la store `trades` |

**Esfuerzo:** 1–2 días. **Riesgo:** nulo.

**Aceptación.** Con velocidad 1×, entrar 3 s después de una vela registra `ms_decision ∈ [2500, 4000]`. Con
autoplay activo el campo queda vacío (no se mide lo que no decide una persona).

---

### D-4 · Retos por archivo `.klr` — compite sin servidor

**Qué es.** Exportas una sesión (ventana de datos, reglas, resultado) a un archivo. El otro lo abre en su
Klinario, repite la misma ventana a ciegas, y la app compara los dos marcadores lado a lado: R, honestidad,
tiempo de decisión, drawdown. Cero cuentas, cero servidores, cero coste.

```json
{
  "version": 1,
  "simbolo_hash": "…",
  "desde": 1700000000,
  "hasta": 1795000000,
  "semilla": 3141592653,
  "reglas": { "riesgo_pct": 1, "max_ops": 20 },
  "autor": { "alias": "…", "marcador": { "r": 4.2, "honestidad": 92, "ops": 12 } },
  "firma": "base64(p256)"
}
```

**Por qué nadie la tiene.** Las batallas existentes (BacktestX, FXR Battles, TradeOpen) son server-side.
Tú usas el sistema de archivos, que ya dominas con CSV y `.lic`.

**Cómo se construye.** JSON canónico (ya tienes `canonicalJson` en `licencia/token.ts`) firmado con la misma
pareja P-256 del `.lic`, para que nadie pueda falsear un marcador. La ventana de datos no viaja: viaja el
hash, y cada uno usa su CSV. Si el hash no coincide, el archivo se rechaza con motivo explícito.

| Archivo | Cambio |
|---|---|
| `src/app/reto.ts` (nuevo) | serializar, firmar, verificar, comparar marcadores |
| `src/license/token.ts` | reutilizar `canonicalJson` y el verificador P-256 |
| `src/app/ui.ts` | «Exportar reto» / «Abrir reto» |

**Esfuerzo:** 4–5 días. **Riesgo:** medio (formato y compatibilidad entre versiones).

**Aceptación.** Un `.klr` exportado en un equipo y abierto en otro con el mismo dataset muestra el marcador
del autor y permite repetir. Con un `.klr` manipulado a mano la app rechaza con `firma_invalida` y no
arranca la sesión.

---

### D-5 · Auditoría contra tus propios dibujos

**Qué es.** La app lee tus líneas y mide tu ejecución contra ellas:

> *«Entraste 23 pips por encima de la resistencia que tú mismo dibujaste.»*
> *«3 de tus 5 perdedores rompieron tu propia línea de invalidación.»*

**Por qué nadie la tiene.** Nadie cruza dibujos con ejecución. Es la diferencia entre «mi estrategia falló»
y «no respeté mi estrategia».

**Cómo se construye.** `getDrawings()` existe en TradeCanvas 2.17.1. La geometría **no se escribe dos
veces**: se reutiliza `src/coach/geometria.ts` del `plan_coach_determinista.md` (mapeo tiempo→barra,
distancia en ATR, toques). Si el coach aún no está construido, esta función espera a C0 de ese plan.

| Archivo | Cambio |
|---|---|
| `src/coach/geometria.ts` | **dependencia**: distancia precio↔dibujo en la barra del fill |
| `src/app/journal.ts` | campo `desvio_nivel` por operación; hallazgo agregado |
| `src/main.ts` | captura de `drawingCreate` / `drawingUpdate` / `drawingRemove` |

**Esfuerzo:** 4–6 días (menos si C0 del coach ya existe). **Riesgo:** medio (geometría por tipo de dibujo:
se limitan a `trendLine`, `horizontalLine`, `parallelChannel`, `rectangle`).

**Aceptación.** Dibujar una horizontal en 1,08500 y entrar en 1,08730 registra `desvio_nivel = +23 pips`
con el signo de la dirección operada.

---

### D-6 · Velocidad adaptativa

**Qué es.** El replay acelera en zonas muertas y **baja a 1× cuando el precio se acerca a tus niveles o
alertas**. Automático, sin configurar nada.

**Por qué nadie la tiene.** No aparece en ningún producto revisado. Todos tienen velocidad fija por botones.

**Cómo se construye.** La velocidad de autoplay pasa de constante a función de la distancia mínima al
dibujo o alerta más cercano, con histéresis para que no oscile:

```
dist_rel = distancia / ATR
velocidad = 1×        si dist_rel < 1,0
            4×        si 1,0 ≤ dist_rel < 3,0
            máx       si dist_rel ≥ 3,0
```

| Archivo | Cambio |
|---|---|
| `src/main.ts` | temporizador de autoplay calculado en cada `replayStep` |
| `src/coach/geometria.ts` | reutiliza el cálculo de distancia del D-5 |

**Esfuerzo:** 1–2 días. **Riesgo:** bajo.

**Aceptación.** Con un dibujo a 0,5 ATR, el autoplay avanza a 1×; al alejarse a 4 ATR vuelve a la velocidad
elegida. No hay oscilación con el precio quieto (histéresis verificada en 200 pasos).

---

### D-7 · Duelo contra tu yo pasado

**Qué es.** Repites la misma ventana semanas después y la app superpone tus decisiones anteriores: entradas,
salidas y dudas, en modo fantasma. Al final:

> *«Esta vez entraste una vela antes. Tu yo pasado ganó 2R más.»*

**Por qué nadie la tiene.** El Ghost Replay de MerlinTrade reproduce la sesión; no compite contigo mismo
sobre el mismo tramo.

**Cómo se construye.** Guardar decisiones por `(hash de dataset, desde, hasta)` en IndexedDB y renderizar
marcadores fantasma con la capa de dibujo del chart (`setDrawings` con `meta` propio) o con un overlay.

| Archivo | Cambio |
|---|---|
| `src/data/db.ts` | store `repeticiones` |
| `src/app/duelo.ts` (nuevo) | comparación de dos tandas sobre la misma ventana |
| `src/main.ts` | modo fantasma en el render |

**Esfuerzo:** 5–7 días. **Riesgo:** medio.

**Aceptación.** Repetir la misma ventana dos veces muestra ambos marcadores y la diferencia de R; borrar la
primera tanda elimina los fantasmas.

---

### D-8 · Replay de cualquier serie (categoría, no función)

**Qué es.** Ya funciona: cualquier CSV entra. El trabajo es **de posicionamiento y plantillas**, no de
código: precios de energía, cuotas, ventas de un negocio, temperatura, métricas on-chain.

**Por qué importa.** Te saca del charco «otra app de forex», donde hay 30 competidores, y te mete en una
categoría donde no hay ninguno.

**Cómo se construye.** Tres plantillas de CSV documentadas + una página en la home con un ejemplo real
(ventas diarias de una tienda) + el copy.

**Esfuerzo:** 1 día. **Riesgo:** nulo.

**Aceptación.** Un CSV de dos columnas (`fecha, valor`) sin encabezado reconocible se carga y hace replay
sin tocar código.

---

### D-9 · El Laboratorio — scripts propios y bots adversarios

**Qué es.** La pieza que falta para que el replay deje de ser un vídeo y pase a ser un mercado. Tres capas:

1. **Scripts.** El usuario escribe su estrategia en JavaScript y la ejecuta sobre la misma ventana del
   replay. Offline, sin cuenta, sin instalar nada.
2. **Bots adversarios.** Seis agentes deterministas que operan en el mismo mercado, cada uno con un vicio
   distinto del real: el que cotiza, el que finge liquidez, el que caza tus stops, el que persigue la
   ruptura.
3. **Arena.** Tu script y los bots, misma semilla, misma ventana, marcador al final. Repetible: la misma
   semilla da el mismo resultado, bit a bit, y se puede demostrar.

**Por qué es lo que falta.** El replay actual es un mercado pasivo: el precio se mueve y tú reaccionas.
Nadie reacciona a ti. Eso hace que todos los backtests del mundo compartan el mismo punto ciego: suponen
que tu orden no cambia nada y que nadie está al otro lado. Los bots son la única forma de meter ese
supuesto en el producto y **verlo fallar**.

**Por qué nadie lo tiene así.** Los robots de Forex Tester necesitan Windows y no hay contraparte. Pine
Script existe, pero su *broker emulator* rellena «usando solo los datos del gráfico, después de que cierre
la vela», punto. Los *strategy builders* sin código (JarvQuant) son nube. Los agentes que compiten sobre
cinta ciega (TradeOpen) son experimentales y de servidor. **Scripts offline + bots adversarios + resultado
verificable no lo reúne nadie.**

---

#### D-9.1 · Cómo se ejecuta código de usuario sin regalarle la app

Un `Web Worker` **no** es un sandbox: aísla la interfaz pero conserva `fetch`, `WebSocket`,
`RTCPeerConnection` y el resto de la plataforma. Bloquear eso una por una es una lista negra que se rompe
cada vez que el navegador añade una API. El enfoque correcto es el inverso, **lista blanca**:

| Decisión | Elección | Motivo |
|---|---|---|
| Motor | **QuickJS compilado a WebAssembly** (`quickjs-emscripten`) | Solo existe lo que el anfitrión inyecta: ni `fetch`, ni `document`, ni `setTimeout`, ni `require` |
| Aislamiento extra | El VM vive dentro de un `Worker` | Si el WASM revienta, `terminate()` y VM nueva; la interfaz nunca se congela |
| Memoria | `setMemoryLimit(32 MB)` | Un `new Array(1e9)` falla dentro del VM y no tumba la pestaña |
| Tiempo | `setInterruptHandler(() => deadline < ahora)` | Un `while(true)` muere a los 2 s con `interrupted` |
| Aleatoriedad | `Math.random` sustituido por PRNG sembrado | Reproducibilidad; sin esto la arena no vale nada |
| Reloj | `Date` no existe; `ctx.ahora` es el tiempo simulado | Un script no puede saber la hora real ni «esperar» |
| Determinismo | Una sola implementación de `Math` | `Math.sin` difiere entre V8, JSC y SpiderMonkey; en QuickJS no |

Ese último punto es el que casi nadie ve y es el que hace posible la promesa: **el mismo script da el mismo
resultado en Android, iOS y escritorio** porque el motor es el mismo binario, no el del navegador.

**Contrato del script** (cerrado, no se amplía sin migración de versión):

```js
registrar({
  nombre: 'Cruce EMA con filtro de volumen',
  params: { rapida: 9, lenta: 21, riesgo: 1 },

  alCerrarVela(ctx) {
    const { rapida, lenta, riesgo } = ctx.params;
    const cruce = ctx.ema(rapida).cruce(ctx.ema(lenta));   // -1, 0, 1
    const confirma = ctx.volumen > ctx.volumenMedio(20) * 1.2;

    if (cruce > 0 && confirma && !ctx.posicion) {
      ctx.comprar({ tipo: 'mercado', tamano: ctx.tamanoPorRiesgo(riesgo) });
    }
    if (cruce < 0 && ctx.posicion) ctx.cerrar();
  }
});
```

| Se le da | Se le niega |
|---|---|
| `ctx.vela` (la última **cerrada**), `ctx.velas(n ≤ 500)` | la vela siguiente, el índice del replay, el futuro de cualquier forma |
| `ctx.ema/sma/rsi/atr/max/min/volumenMedio(n)` | acceso a la serie completa: solo ventana y valores derivados |
| `ctx.posicion`, `ctx.libro.lado('compra', 0..4)` (solo nivel 2) | `fetch`, `XMLHttpRequest`, `WebSocket`, `Date`, `setTimeout`, `import` |
| `ctx.comprar/vender/enviar/cerrar/cancelar`, `ctx.rng()`, `ctx.log()` | cualquier escritura en disco, IndexedDB o `localStorage` |

**Regla de ejecución, sin excepciones:** una orden emitida al cerrar la vela `t` es elegible a partir de la
vela `t+1`. Es la misma regla que `plan_backtesting_global.md` ya aplica a los fills, y aquí se convierte en
la frontera de seguridad del sandbox.

**Coste real que hay que aceptar:** el binario WASM pesa entre 1 y 1,5 MB. Se carga **bajo demanda**, solo al
abrir el laboratorio, y nunca en el arranque. En el APK se nota; se documenta y se decide.

---

#### D-9.2 · El mercado sintético, y por qué no puede ser «realista»

Un libro de órdenes no se puede deducir de velas: no está en los datos. Cualquier intento de fingirlo sin
decirlo es un backtest de juguete. Así que hay dos niveles, y cada uno **declara** qué reproduce y qué
inventa:

| Nivel | Reproduce exacto | Inventa | Sirve para |
|---|---|---|---|
| **N1 · Cinta de velas** | OHLCV, orden temporal, spread medio | todo el intrabar | estrategias de swing, La Casa (I-1), bots de estructura |
| **N2 · Libro sintético** | volumen total de la vela, máximo, mínimo, spread y profundidad media | posición en cola, impacto, microestructura | market making, spoofing, caza de stops |

El invariante del N2 es la condición que lo hace defendible y **es una prueba automática, no una promesa**:

```
∑ volumen ejecutado en la vela  =  volumen real de la vela        (exacto, tolerancia 0)
máx(precio sintético)           =  high de la vela                (±0,5 tick)
mín(precio sintético)           =  low de la vela                 (±0,5 tick)
spread(t)                       ≥  tick del instrumento          (siempre)
```

El camino sintético se genera con un proceso sembrado y **se corrige al final de cada vela** para caer
exactamente en los cuatro invariantes. Nada de «parece realista»: cuadra o no cuadra.

**Sesgo conservador, escrito como regla:** cuando el simulador dude entre dos resultados, elige **el peor
para el usuario**. Cola no modelada → tu orden va detrás de toda la liquidez. Impacto no modelado → tu
orden se come el nivel entero. Así el error siempre va en la dirección segura.

---

#### D-9.3 · Los seis bots

Todos cumplen el **mismo contrato que un script de usuario**: `decidir(estado, rng) → órdenes[]`. Eso
significa que un bot se puede leer, modificar y poner en la arena contra otro bot. Ningún producto de la
investigación deja al usuario abrir la contraparte y reescribirla.

| Bot | Vicio que encarna | Qué hace | Nivel | Lo que enseña |
|---|---|---|---|---|
| **La Casa** | el margen | cotiza fijo, liquida, cobra doble | N1 | ya definido en I-1: tu coste estructural |
| **El Creador** | el inventario | dos lados alrededor del medio, sesga por inventario, ensancha tras pérdida | N2 | por qué el fill «gratis» no existe |
| **El Pintor** | la apariencia | publica profundidad que no piensa ejecutar y la retira al acercarse el precio | N2 | el tamaño en el libro no es intención |
| **El Cazador** | tu stop | localiza el grupo de stops sobre los extremos recientes y empuja hasta tocarlo | N2 | tu stop es la entrada de alguien |
| **El Rebaño** | la ruptura | compra fuerza y vende debilidad, amplifica el movimiento | N1 | por qué las rupturas fallan «sin motivo» |
| **El Paciente** | la reversión | pone límites en los extremos y espera | N1 | quién está al otro lado de tu ruptura |

El **Cazador** es el interesante y el más delicado: no hace trampa ni ve el futuro. Calcula dónde está el
grupo de stops con `src/coach/geometria.ts` (extremos, toques, distancia en ATR) **con los mismos datos que
tú ves**, empuja con tamaño en la dirección del grupo y recoge. Es exactamente el mecanismo que en 1900
hacía que el ticket de la bucket shop «se convirtiera en un trozo de papel», y por primera vez se puede
enfrentar a él en un replay.

**Límite honesto de los bots:** no son contrapartes reales ni replican a nadie concreto. Son funciones
deterministas con un sesgo declarado. Su valor no es la fidelidad: es que **reaccionan**, y que su reacción
se puede reproducir y auditar.

---

#### D-9.4 · Reproducibilidad = la prueba que ningún competidor puede dar

Tres entradas: **dataset** (hash), **semilla**, **versión del motor**. Una salida: el registro completo de
órdenes y fills.

```
hash_resultado = sha256( canonicalJson({ version_motor, version_quickjs, hash_dataset,
                                         semilla, registro_fills }) )
```

De ahí salen tres cosas que hoy no existen en ninguna app de retail:

1. **«Repetir esta partida»** — cualquiera con el mismo CSV y el mismo `.klr` obtiene el mismo hash. Si no
   coincide, algo se cambió, y el mensaje dice qué.
2. **Reto verificable** — el marcador del D-4 deja de ser un número que alguien escribió: viene atado a un
   hash reproducible.
3. **Anti-trampa del bot** — un bot no puede usar el futuro porque la ventana truncada en `t` produce las
   mismas órdenes hasta `t`. Eso no se afirma: **se prueba**, y la prueba está en la batería.

**Detalle que hay que fijar antes de codificar:** la versión de QuickJS entra en el hash. Si se actualiza el
motor, las reproducciones antiguas se marcan `motor_antiguo` en vez de dar un hash distinto sin explicación.
Sin esto, la promesa se rompe sola en la primera actualización de dependencias.

---

#### D-9.5 · Construcción

| Archivo | Cambio |
|---|---|
| `src/lab/contrato.ts` (nuevo) | tipos del API `ctx`, validación de la forma del script |
| `src/lab/sandbox.worker.ts` (nuevo) | QuickJS en Worker: límites, interrupción, inyección del API |
| `src/lab/prng.ts` (nuevo) | PRNG sembrado (xoshiro128\*\*) puro y testeado |
| `src/lab/mercado/n1.ts` (nuevo) | cinta de velas y matching sobre el motor de fills existente |
| `src/lab/mercado/n2.ts` (nuevo) | libro sintético, cola, impacto, corrección de invariantes |
| `src/lab/bots/*.ts` (nuevo) | los seis bots, cada uno puro y con su prueba |
| `src/lab/arena.ts` (nuevo) | orquestación, marcador, hash reproducible |
| `src/app/ui.ts` | editor, selector de bots, marcador, botón «repetir» |
| `src/coach/geometria.ts` | **dependencia** (solo El Cazador) |
| `package.json` | `quickjs-emscripten` (nueva dependencia, ±1,2 MB lazy) |

**Esfuerzo:** 22–29 días, es el bloque más grande del plan y se puede partir en dos entregas.

| Fase | Qué | Días |
|---|---|---|
| **S0** | Contrato del API y del script (sin motor) | 0,5 |
| **S1** | Sandbox QuickJS en Worker: límites, interrupción, sin red | 4–5 |
| **S2** | API de estrategia + 5 scripts de ejemplo | 2–3 |
| **S3** | Libro sintético N2 con invariantes | 5–7 |
| **S4** | Bots N1: Casa, Rebaño, Paciente | 3–4 |
| **S5** | Bots N2: Creador, Pintor, Cazador | 4–5 |
| **S6** | Arena, marcador y hash reproducible | 3–4 |

**Aceptación.** Seis pruebas, todas automáticas:

1. **Determinismo:** mismo dataset + semilla + script, tres ejecuciones y dos navegadores → mismo
   `hash_resultado`.
2. **Sin fuga:** un script que llama `fetch`, `require`, `Date.now` o `localStorage` recibe
   `no_definido` y el contador de peticiones de red del test queda en 0.
3. **Sin futuro:** `ctx.velas(1000)` con 50 velas reveladas devuelve 50; pedir la siguiente da `undefined` y
   no altera el resultado.
4. **Bucle infinito:** `while(true){}` se interrumpe a los 2 s con `interrupted`, la UI sigue respondiendo y
   el Worker se recicla.
5. **Invariantes N2:** en 500 velas, volumen ejecutado = volumen real, `high`/`low` sintéticos coinciden
   con los de la vela y el spread nunca baja del tick.
6. **Anti-lookahead de bots:** ejecutar con la serie truncada en `t` produce exactamente las mismas órdenes
   hasta `t` que la ejecución completa.

**Límites, y van en la interfaz, no en un pie legal:**

- el N1 no tiene impacto: tu orden mueve el precio solo a través de tu PnL, no del libro;
- el N2 no tiene cola real: la posición en cola se estima del tamaño del nivel;
- los bots no son personas ni reproducen a un participante concreto;
- una simulación reproducible no es una simulación **correcta**: prueba que el resultado es el mismo, no que
  el mercado se comporte así.

---

## 6. Lo que NO se construye (y por qué)

| Función descartada | Motivo |
|---|---|
| Multi-chart | Forex Tester hace 10, fx-freeplay 4, A-Backtest 4. Es paridad, no diferencia, y encarece el layout móvil |
| Batallas online con ranking | BacktestX (50.000 usuarios) y FXR Battles lo dominan y exigen servidor. El D-4 es la versión sin servidor y es mejor apuesta |
| Coach con IA en la nube | FX Replay Mentor AI, TradeZella, TradesViz, JarvQuant, MerlinTrade. Saturado y con coste por token. El coach determinista ya planificado es el ángulo correcto |
| Prop firm simulator | FX Replay Pro, JarvQuant, TradeZella, TradingSim. Commodity |
| Datos premium incluidos | Es un negocio de licencias de datos, no de software. La descarga gratuita ya está hecha |
| Publicación en Google Play / App Store | Descartado por el dueño: presupuesto 0 €. La distribución es APK/PWA |

---

## 7. Orden de implementación

| Fase | Qué | Días | Depende de |
|---|---|---|---|
| **D0** | Verificación de API (`visibleRangeChange`, payload exacto) | 0,5 | — |
| **D1** | **D-1 Replay forense** | 2–3 | D0 |
| **D2** | **D-3 Tiempo de decisión** | 1–2 | — |
| **D3** | **D-2 Modo ciego normalizado** | 3 | — |
| **D4** | **D-8 Plantillas de cualquier serie** | 1 | — |
| **D5** | **D-4 Retos `.klr`** | 4–5 | licencia (hecha) |
| **D6** | **D-6 Velocidad adaptativa** | 1–2 | `coach/geometria.ts` |
| **D7** | **D-5 Auditoría vs dibujos** | 4–6 | C0 del coach |
| **D8** | **D-7 Duelo contra tu yo pasado** | 5–7 | D-5 |
| **D9** | **D-9 El Laboratorio** (S0–S6) | 22–29 | motor de fills, `coach/geometria.ts`, D-4 |

**Total: 43–58 días efectivos.** D1 y D2 se pueden solapar; D3 es independiente y se puede hacer en
paralelo. Nada de esto toca licencias ni pagos, así que no bloquea `plan_referidos.md`.

### 7.1 Las dos apuestas principales

Si solo se hacen dos cosas:

1. **D-1 (honestidad)** — máximo impacto por mínimo código, y usa hooks que ya existen.
2. **D-2 (modo ciego normalizado)** — el titular de marketing más fuerte y el que ningún competidor puede
   copiar sin reescribir su pipeline de datos.

---

## 8. Textos listos para usar

Claims **comprobables** (nada de «único en el mercado» sin prueba):

- *«El único replay que te dice cuántas veces miraste el futuro.»*
- *«Modo ciego de verdad: ni el precio te suena.»*
- *«Tu coach no adivina: mide.»*
- *«Tus reglas contra tu ejecución, en pips.»*
- *«Retos por archivo. Sin cuentas, sin servidores, sin excusas.»*
- *«Tu estrategia, contra seis que quieren lo contrario.»*
- *«Misma semilla, mismo resultado. Compruébalo tú.»*
- *«Aquí el mercado te ve venir.»*
- *«Funciona en el avión.»*
- *«Pago una vez. Sin cuenta. Sin suscripción.»*

Prohibido decir: «IA», «predice el mercado», «único en el mundo», «el mejor». Ninguno es defendible y el
producto no los necesita.

---

## 9. Riesgos y decisiones pendientes

| Riesgo | Mitigación |
|---|---|
| El detector de vistazos da falsos positivos (zoom legítimo para leer un precio) | Umbral de 3× de ventana y de 60 s; se muestra el detalle de cada vistazo para que el usuario pueda discutirlo |
| Los precios normalizados rompen algún indicador | Lista blanca de indicadores validados; los no validados se desactivan en modo ciego con aviso |
| El `.klr` cambia de formato entre versiones | Campo `version` obligatorio y rechazo explícito, nunca migración silenciosa |
| El usuario percibe la puntuación de honestidad como acusación | Lenguaje neutro: «vistazos», no «trampas»; y la puntuación nunca se comparte por defecto |
| El laboratorio añade 1,2 MB al APK | Carga bajo demanda, nunca en el arranque; se mide el tamaño final del APK antes de fusionar |
| Los Workers + WASM fallan en alguna WebView de Android | Prueba explícita en la WebView de Capacitor; si falla, modo degradado en hilo principal con interrupción (la UI se congela 2 s, pero no se rompe) |
| Una actualización de QuickJS rompe las reproducciones | La versión del motor entra en el hash; las partidas antiguas se marcan `motor_antiguo` |
| El usuario espera que los bots sean «el mercado real» | Etiqueta `modelo declarado` en la arena y el cuadro de invariantes siempre visible |
| El Cazador se percibe como trampa del producto | Su lógica es visible y editable; además usa solo los datos revelados y la prueba 6 lo demuestra |

Pendientes antes de escribir código:

1. ~~¿Se publica en tiendas?~~ **Cerrado: no** (presupuesto 0 €).
2. Confirmar el payload de `visibleRangeChange` en `Chart.d.ts` (D0).
3. Decidir si la puntuación de honestidad entra en el marcador del `.klr` (recomendado: sí, es lo que lo
   hace distinto de una batalla de PnL).
4. Decidir si el modo ciego normalizado requiere plan de pago (recomendado: no; es la mejor demo gratuita).
5. Aprobar los textos del §8 antes de maquetarlos.
6. **D-9:** ¿el laboratorio es gratis o de pago? (recomendado: gratis con límite de 3 scripts guardados; el
   valor está en la arena y en el hash, que se comparten solos).
7. **D-9:** ¿JavaScript es el lenguaje, o un DSL propio con sintaxis tipo Pine? (recomendado: **JS**, porque
   el usuario objetivo ya viene de Pine y portar es copiar-pegar; el DSL se paga en documentación y
   mensajes de error).
8. **D-9:** confirmar que el `Worker` con WASM funciona en la WebView de Capacitor antes de escribir el
   motor N2; es el único riesgo que puede invalidar el diseño.

# Diferenciación de mercado — huecos verificados y funciones propuestas

> Estado: **investigación cerrada, nada implementado todavía.**
> Fecha: 27 de noviembre de 2026.
> Depende de `plan_backtesting_global.md` (fases 0–8), `plan_coach_determinista.md` (motor de dibujos y
> `src/coach/geometria.ts`) y `plan_pagos_licencias.md` (token `.lic`).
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

Las siete últimas filas son el negocio. Las cinco primeras son higiene: sin ellas no eres opción, con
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

## 5. Las ocho propuestas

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

**Total: 21–29 días efectivos.** D1 y D2 se pueden solapar; D3 es independiente y se puede hacer en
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

Pendientes antes de escribir código:

1. ~~¿Se publica en tiendas?~~ **Cerrado: no** (presupuesto 0 €).
2. Confirmar el payload de `visibleRangeChange` en `Chart.d.ts` (D0).
3. Decidir si la puntuación de honestidad entra en el marcador del `.klr` (recomendado: sí, es lo que lo
   hace distinto de una batalla de PnL).
4. Decidir si el modo ciego normalizado requiere plan de pago (recomendado: no; es la mejor demo gratuita).
5. Aprobar los textos del §8 antes de maquetarlos.

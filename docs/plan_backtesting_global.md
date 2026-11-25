# Plan · Backtesting global (Klinario Replay)

> Estado: activo · Última revisión: 24/11/2026
> Producto: **Klinario Replay** · appId `com.albrth.klinario` · distribución por GitHub
> Objetivo: que el replay sirva para **cualquier mercado** (forex, índices, cripto, acciones,
> futuros, materias primas y sintéticos), con cifras honestas y sin romper lo que ya funciona.

## Regla base

Cada fase entra con **valores neutros**: `multiplier = 1`, `spread = 0`, `commission = 0`,
`session = '24x7'`, `timezone = 'UTC'`. Con eso, los datos actuales deben dar **exactamente los
mismos números** que hoy. Si una fase mueve un resultado del backtest actual, está mal hecha.

## Línea base (referencia de la Fase 0)

Archivo `FX-Vol-20.csv.gz` (M1, 1.049.532 velas), medido antes de empezar:

| TF | Velas | | TF | Velas |
|---|---|---|---|---|
| M1 | 1.049.532 | | H2 | 8.760 |
| M3 | 349.895 | | H3 | 5.840 |
| M5 | 209.936 | | H4 | 4.381 |
| M10 | 104.978 | | H6 | 2.921 |
| M15 | 70.015 | | H8 | 2.191 |
| M30 | 35.010 | | H12 | 1.461 |
| M45 | 23.341 | | D1 | 731 |
| H1 | 17.510 | | W1 | 106 |
| | | | MO1 | 25 |

Máximo global 123.792,23 · mínimo 90.534,35 · último cierre 113.569,56.
Cierre manual de referencia: compra a 113.273,50 con salida en 113.486,54 y cantidad 1 → **+213,04**.
Cualquier fase que altere ese +213,04 (con multiplicador 1) es un fallo.

## Orden de implementación

| # | Fase | Toca | Riesgo | Estado |
|---|------|------|--------|--------|
| 0 | Red de seguridad: suite de caracterización y congelar estado | `tools/verificar.py` | — | **hecha** (32 comprobaciones) |
| 1 | Ficha de instrumento (tick, multiplicador, contrato, spread, comisión, sesión, zona) | `instruments.ts`, `db.ts`, diario | Bajo | **hecha y verificada** |
| 2 | Costes y slippage por clase de activo | ficha + `onFill` + `TradeRecord` | Bajo-medio | **hecha y verificada** |
| 3 | Importador universal + calidad de datos (formato, tz, activo, clase, huecos) | `csv.ts`, worker, biblioteca | Medio | **hecha y verificada** |
| 4 | Sesiones y calendarios (RTH, pausas, DST, 24/7) | remuestreo, `createChart` | **Alto** | **hecha y verificada** |
| 5 | MFE/MAE por operación | `TradeRecord` + diario | Bajo | **hecha y verificada** |
| 6 | Cartera multi-mercado + conversión de divisa | arquitectura | **Alto** | **hecha y verificada (base)** |
| 7 | Splits, dividendos y rollover de futuros | importación | Alto | **hecha y verificada** |
| 8 | Fuentes M1 (antes: escenarios y examen B2B, pospuesto) | `src/data/sources` + `mt5-bridge` | Medio | **núcleo hecho**: adaptadores, almacén persistente y descarga con dataset; falta UI de descarga y `spec` de MT5 |

### Por qué este orden

1. **Ficha primero**: costes, sesiones, MFE y cartera cuelgan de ella.
2. **Costes antes que sesiones**: no tocan el remuestreo, así que el riesgo es mínimo y las cifras
   se vuelven honestas antes de ampliar mercados.
3. **Importador antes que calendario**: su detección de zona horaria y clase de activo es la
   entrada que necesita el calendario.
4. **Sesiones después**: es la única fase que puede mover las velas. Va sobre ficha y tz ya
   estables, nunca antes.
5. **Cartera al final del núcleo**: cambia el supuesto de un `dataset` y un `bars` globales.
6. **Corporativas y rollover** dependen de ficha + calidad; son transformación de datos.
7. **Examen B2B** se apoya en diario y MFE/MAE ya estables.

## Reglas para no romper nada

1. **Neutro por defecto** (ver regla base).
2. **Migración aditiva de IndexedDB**: `DB_VERSION` 1 → 2 crea stores nuevos sin tocar `trades`.
   Los registros viejos no llevan los campos nuevos y el código los trata como opcionales.
3. **La fórmula actual es el caso base**: `(salida − entrada) × cantidad` pasa a ser
   `× multiplier` con `multiplier = 1`.
4. **Una fase, una rama, un commit, una puerta**: `npm run build` + suite + cero errores de
   consola. El APK solo se compila cuando el usuario lo autorice.
5. **Comportamiento por instrumento**, no por un `if` global escondido.
6. **Nunca** tocar: motor TradeCanvas y su `resampleTimeframes`, las 17 temporalidades, el formato
   compacto `Float64Array` y la ruta actual de lectura de CSV (se extiende, no se reescribe).

## Puertas de aceptación

Cada fase se da por buena solo si:

- `npm run build` pasa (`tsc --noEmit` incluido).
- La suite de la Fase 0 sigue en verde: conteos por TF, máximo/mínimo global y el +213,04 de
  referencia.
- Un cierre anota **una** operación, sin duplicados, y las posiciones abiertas siguen visibles.
- Cero errores de consola en la prueba de móvil (390×844).
- Los diarios antiguos siguen cargando (compatibilidad hacia atrás).

## Fase 0 · Suite de caracterización (detalle) — hecha

- `tools/verificar.py`: genera sus propios CSV deterministas, así que no depende de datos privados.
- Comprueba las 17 temporalidades (40320 velas M1 → 28 D1 → 4 W1 → 1 MO1), máximo y mínimo global,
  P&L a coste cero, detección de formato MT5, zona horaria con offset, contadores de calidad y
  errores de consola.
- Uso: servir `dist/` y ejecutar `python3 tools/verificar.py --url http://127.0.0.1:4187`.
- Resultado de la última ejecución: **32 comprobaciones, 0 fallos**.

## Fase 1 · Ficha de instrumento (detalle) — hecha

**Qué entra**

- `InstrumentSpec`: clase de activo, `tickSize`, `multiplier`, `minQuantity`, `spread`,
  `commission`, `currency`, `session`, `timezone`.
- Inferencia a partir del nombre del activo (sintéticos, forex, índices, cripto, futuros,
  acciones, materias primas) con `generic` como salida segura.
- Persistencia en el store `instruments` (IndexedDB v2), conservando los diarios.
- La P&L y el riesgo usan `multiplier`; con 1 el resultado es idéntico al actual.
- Tarjeta de solo lectura en el Diario con la ficha del activo. La edición llega después.

**Qué NO entra en esta fase**

- Aplicar spread/comisión (fase 2).
- Cambiar cómo se agrupan las velas (fase 4).
- Editar la ficha desde la UI.
- Tocar el esquema de `TradeRecord`.

**Aceptación**

- El activo actual se detecta como sintético, 24/7, UTC, multiplicador 1.
- El cierre de referencia sigue dando +213,04.
- La tarjeta muestra la ficha y no rompe el layout de 390 px.

## Fase 2 · Costes (detalle) — hecha

**Qué entró**

- `spread` total en precio, repartido mitad en la entrada y mitad en la salida, siempre contra el trader.
- `slippageTicks`: deslizamiento adverso por lado, convertido con el `tickSize` del activo.
- `commission` fija por lado y `commissionPerUnit` por unidad de cantidad y lado.
- `applyCosts()` calcula precio neto de entrada y salida, bruto, coste de spread, comisiones y neto.
- `TradeRecord` gana `fees` y `grossPnl` opcionales: las operaciones antiguas siguen leyéndose.
- La tarjeta del diario pasa a ser **editable** (tick, multiplicador, lote mínimo, spread, comisión,
  deslizamiento) y guarda la ficha en el móvil.
- Nueva tarjeta **Costes** en las estadísticas y detalle de coste en cada operación.

**Invariante**

Con `spread = 0`, `slippageTicks = 0` y comisiones a 0, el resultado es **idéntico** al de antes
(se conserva la fórmula antigua, sin pasar por el cálculo de costes).

**Verificado**

- Sin costes: operación cerrada con P&L 106,23 = `(salida − entrada) × cantidad` exacto.
- Con spread 2 y comisión 1 por lado: entrada +1, salida −1, costes 4 y neto = bruto − 2.
- Multiplicador 10: P&L 544 = `(salida − entrada) × 10` exacto.
- Ficha persistida tras recargar y cero errores de consola.

## Fase 3 · Importador universal y calidad (detalle) — hecha

**Qué entró**

- Separador automático (`,` `;` tabulador `|`), con o sin cabecera.
- Formatos reconocidos: **MT5** (`<DATE> <TIME>`), **TradingView** (`time,open,...`), **Binance**
  (`open_time`) y CSV genérico; se muestra en la biblioteca.
- Fechas epoch (s y ms), ISO, `dd.mm.aaaa` y formatos de MT5, con **offset aplicado** (`Z`,
  `+02:00`) en vez de ignorarlo.
- Zona horaria **declarada, no adivinada**: si el archivo no trae zona se marca "sin zona (UTC asumido)".
- Informe de calidad por dataset: huecos (solo intradía), duplicados, velas inválidas, fechas
  desordenadas y líneas descartadas.
- Visible en la biblioteca (clase · proveedor · zona · avisos) y en el aviso al importar.

**Verificado**

- Suite completa en verde, incluido el caso `10:00+02:00 → 08:00 UTC`.
- Archivo real de 1.049.532 velas: leído igual que antes y con 116 huecos reales señalados.
- MT5 de prueba: 500 líneas con 1 duplicado, 1 hueco y 1 vela inválida → 499 velas y 1/1/1 avisos.

## Fase 4 · Sesiones y calendarios (detalle) — hecha

**Qué entró**

- `InstrumentSpec` gana `sessions?: InstrumentSession[]` (ventanas `start`/`end` en horas
  locales con `days`), además de `timezone` (IANA) ya existente.
- El activo se mapea al `SymbolInfo` del motor (`timeZone` + `sessions`), llamando a
  `chart.setSymbolInfo(info)` tras crear el gráfico; sin sesiones se mantiene 24/7.
- Selector en el Diario: **24/7**, **24/5 (forex)**, **RTH EE. UU.** (09:30–16:00 ET) y
  **RTH Europa** (09:00–17:30 CET). Cambiarla guarda la ficha y recarga el gráfico.
- El motor hace el resto: días, semanas, meses y barras horarias arrancan a medianoche de la
  zona, y el DST se resuelve solo porque la zona es IANA.

**Invariante**

Con `sessions` ausente y `timezone = 'UTC'` (valor por defecto) el resultado es **idéntico** al
anterior: el remuestreo sigue usando UTC y no se filtra ninguna vela.

**Verificado**

- Suite completa en verde (33 comprobaciones, 0 fallos).
- Serie de 15 días hábiles (09:30–15:59 ET) con cruce de DST: D1 = 15 barras, a 05:00 UTC
  antes del cambio y a 04:00 UTC después. Zona reportada `America/New_York`.
- Cero errores de consola.

## Fase 5 · MFE/MAE por operación (detalle) — hecha

**Qué entró**

- `TradeRecord` gana `mfe`/`mae` opcionales (máxima ganancia y máxima pérdida latentes,
  en divisa de la cuenta).
- `OpenPosition` rastrea `mfe`/`mae` desde la apertura; en cada `replayStep` se recalcula la
  P&L latente con el `markPrice` y el multiplicador del activo, actualizando ambos máximos.
- Al cerrar, la operación anota los valores acumulados.
- El diario muestra `MFE` y `MAE` (esta última como magnitud negativa) en cada operación.

**Invariante**

Sin posiciones abiertas ni replay no se altera nada; los diarios antiguos siguen cargando
(los campos son opcionales).

**Verificado**

- Suite completa en verde (33 comprobaciones, 0 fallos).
- Prueba con datos crecientes: operación cerrada con MFE/MAE registrados y coherentes con el
  movimiento del precio.
- Cero errores de consola.

## Fase 6 · Cartera multi-mercado y conversión de divisa (detalle) — base hecha

**Qué entró**

- `TradeRecord` gana `currency` (divisa del instrumento) y `fxRate` (tipo de cambio a la
  moneda de la cuenta al cerrar).
- Cartera: moneda de la cuenta (`accountCurrency`, por defecto USD) y tipos de cambio
  (`fxRates`) persistidos en `meta`.
- Selector de moneda de la cuenta y entradas de tipo de cambio en el Diario.
- Las estadísticas (neto, ganancia/pérdida bruta, costes) convierten cada operación a la
  moneda de la cuenta usando su `fxRate`.
- El diario ya acumula operaciones de varios activos sin borrarlas al cambiar de activo.

**Pendiente / alcance futuro**

- Conversión automática de histórico y re-cálculo de equity por divisa.
- Desglose por activo y por divisa en las estadísticas.

**Invariante**

Con cuenta en USD y todas las tasas en 1, el resultado es **idéntico** al anterior.

**Verificado**

- Suite completa en verde (33 comprobaciones, 0 fallos).
- Build TypeScript/Vite correcto.
- Cero errores de consola.

## Fase 7 · Splits, dividendos y rollover (detalle) — hecha

**Qué entró**

- Tipo `CorporateAction` con tres variantes: `split` (ratio), `dividend` (importe) y
  `rollover` (salto de precio).
- `DatasetRecord.adjustments` guarda la lista exacta de ajustes aplicados a cada dataset.
- Panel **Ajustes corporativos** en la biblioteca: tipo, fecha y valor; lista de pendientes
  con opción de quitar.
- Los ajustes se aplican **al próximo archivo importado** y solo si el usuario los añade.
- Al importar, las velas anteriores a la fecha del evento se ajustan:
  - split: divide precios por el ratio y multiplica volumen;
  - dividendo: resta el importe a los precios previos;
  - rollover: suma el salto a los precios previos.
- Si un ajuste deja precios en cero o negativos, la importación falla con un aviso claro.
- La biblioteca muestra cuántos ajustes tiene cada activo.

**Invariante**

Sin ajustes pendientes no se toca ninguna vela: el resultado es idéntico al anterior
(incluido el +213,04 de referencia).

**Limitaciones actuales**

- Los ajustes se aplican en la importación, no retroactivamente a datasets ya guardados.
- El rollover se introduce como salto de precio manual, no se descarga del proveedor.

**Verificado**

- Suite completa en verde (33 comprobaciones, 0 fallos).
- Split 2:1 sobre CSV de prueba: primera vela 100,1 → 50,05 y ajuste registrado.
- Split + dividendo + rollover combinados: 100,1 → 49,55 y los tres ajustes registrados.
- Cero errores de consola en 390×844.

## Fase 8 · Fuentes de datos M1 (detalle) — núcleo implementado

Objetivo: que el usuario abra un activo y vea su gráfico de M1 sin importar ningún archivo.
Orden acordado: **cripto (Binance) → forex/índices/oro (FXAbsolute) → MT5 EA Bridge**. Solo **M1**.
Sin órdenes ni cuentas de bróker en esta fase.

El detalle completo —hallazgos medidos de cada API, aritmética de M1, arquitectura de adaptadores
y criterios de aceptación— está en [`plan_fase8_fuentes_datos.md`](./plan_fase8_fuentes_datos.md).

**Lo esencial**

- La librería del gráfico ya trae el motor: `setHistoryLoader`, `prependBars`, `loadMoreHistory`
  y reintentos con espera creciente. Solo falta el proveedor de datos.
- `prependBars` es consciente del replay: cargar velas viejas **no** descoloca el cursor.
- **Binance** (`data-api.binance.vision`) responde con CORS abierto, sin clave y 1.000 velas por
  llamada: primario para cripto. Kraken queda descartado (720 velas y no va más atrás).
- **FXAbsolute** (`fxabsolute.com/data/`) sirve binarios M1 sin clave, CORS `*`, ~38 MB por
  instrumento, 15 instrumentos (forex, índices, oro, crypto). Descarga única, cacheada.
- **MT5 EA Bridge** (puente local) da el M1 exacto del broker del usuario, gratis.
- **Sin fuentes que exijan API key al usuario** (Twelve Data, LSE, AlgoSpecial descartadas).
- El forex gratis (Dukascopy, HistData) **no pasa CORS**: exige proxy o petición nativa en la APK.
  Esa decisión bloquea el arranque de la segunda mitad de la fase.

## Anexo · Riesgos comerciales (contexto, no implementación)

- No empaquetar históricos de un bróker sin permiso: vender la herramienta, no el dataset.
- Google Play exige la declaración de funciones financieras y prohíbe apps de opciones binarias:
  mantener el replay como gráfico con SL/TP, no como apuesta de pago fijo.
- Nada de marcas de bróker en nombre o icono; y siempre "resultados simulados, no asesoramiento
  financiero".

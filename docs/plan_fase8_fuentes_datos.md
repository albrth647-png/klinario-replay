# Fase 8 — Fuentes de datos: descarga automática de M1

> Estado: **núcleo de datos hecho.** Hechos: F8.0 (feed + cargador), F8.1 (Binance REST),
> F8.2 (ZIP con CHECKSUM estricto), F8.3 (FXAbsolute), F8.5 (puente MT5 con paginación por
> rango), almacén M1 persistente en IndexedDB y descarga unificada que guarda el dataset con su
> licencia, UI de descarga en la biblioteca (buscador, aviso de licencia y progreso) para
> Binance y FXAbsolute, y `spec()` + mapa de símbolos de MT5 (canoniza `EURUSD.a` →
> `EURUSD`, guarda la ficha con el tick del bróker). Comprobaciones E2E automáticas de la fase: la suite ahora abre el diálogo, verifica fuentes,
> licencia, progreso oculto y búsqueda de activos.
> Fecha de la investigación: 25 de noviembre de 2026.
> Alcance: **solo velas M1**. Sin órdenes, sin trading, sin cuentas de broker.
>
> **Principio rector:** el usuario abre la app, elige un instrumento y las velas se descargan
> solas. Sin registro, sin API keys, sin pasos manuales. Si una fuente exige que el usuario
> se registre, no es válida para esta fase.

---

## 1. Objetivo

Que el usuario abra un activo y **vea su gráfico de M1 sin importar ningún archivo**: la app
pide las velas que faltan por detrás de la vista y las guarda. Si vuelve mañana, solo descarga
lo nuevo.

**Fuentes aprobadas** (verificadas con curl, sin key, CORS abierto):

1. **Binance** — cripto, sin key, JSON, CORS `*`
2. **FXAbsolute** — forex / índices / oro / crypto, sin key, binario, CORS `*`
3. **MT5 EA Bridge** — datos del propio broker del usuario (opción avanzada)

Queda **fuera de esta fase**: ejecución de órdenes, fuentes de pago y cualquier fuente que
exija registro o API key al usuario.

---

## 2. Punto de partida: qué ya existe en el código

| Pieza | Dónde | Estado |
|---|---|---|
| Columnas compactas (`Float64Array` por campo) | `src/data/csv.ts:11` | Listo y probado con millones de velas |
| `DatasetRecord` con `source`, `quality`, `adjustments` | `src/data/db.ts:9` | Listo; solo falta `license` |
| Persistencia IndexedDB (`datasets` por `symbol`) | `src/data/db.ts:232` | Listo |
| Detección de temporalidad, incluida `M1` | `src/data/csv.ts:51` | Listo |
| Ficha de instrumento por clase de activo | `src/data/instruments.ts:33` | Listo |
| Motor de replay + diario + cartera | `src/main.ts` | Listo (fases 0–7) |
| Suite de caracterización | `tools/verificar.py` | 33 comprobaciones, 0 fallos |

### El hallazgo que simplifica todo

La librería del gráfico **ya trae el motor de auto-descarga**. En `@tradecanvas/chart`:

- `chart.setHistoryLoader(loader, { pageSize })` — registra un cargador que se dispara cuando
  al usuario **le queda menos de una pantalla** de velas por detrás (`Chart.d.ts:262`).
- `HistoryLoader = (before: number, limit: number) => Promise<OHLCBar[]>` — nosotros solo
  devolvemos velas más antiguas que `before`.
- `chart.prependBars(bars)` — inserta por delante **manteniendo la vista en el mismo sitio**.
- `chart.loadMoreHistory()`, `hasMoreHistory()`, `isLoadingHistory()` para control manual.
- El paginador ya trae reintentos con espera creciente: 5 s, duplicando, tope 60 s, y tras
  5 fallos seguidos deja de intentarlo solo (`HistoryPager.d.ts:9-14`).

Y lo más importante: `prependBars` **es consciente del replay** — las velas viejas entran en
la serie viva y en la del replay a la vez, sin mover el cursor.

> Corrección a una idea previa: **no hace falta reanclar el cursor del replay por timestamp**.
> La librería ya lo resuelve. Eso quita del plan el punto de riesgo más delicado.

Lo que falta, entonces, es solo el **proveedor de datos**: saber pedir velas M1 a cada fuente,
en bloques, sin duplicados y sin la vela en formación.

---

## 3. Fuentes aprobadas (verificadas con curl)

### 3.1 Binance — Cripto (PRIMARIO)

| Dato | Valor verificado |
|---|---|
| **Endpoint** | `https://data-api.binance.vision/api/v3/klines` |
| **Parámetros** | `?symbol=BTCUSDT&interval=1m&limit=1000&startTime=...&endTime=...` |
| **M1** | ✅ `interval=1m` |
| **Velas por llamada** | 1.000 (máximo) |
| **Historia** | Desde 2017-08-17 (BTCUSDT). Probado con `startTime=1500000000000` |
| **CORS** | ✅ `access-control-allow-origin: *` (probado con Origin header) |
| **API key** | ❌ No necesita |
| **Costo** | Gratis |
| **Licencia** | ⚠️ "Non-commercial use only" (ToS). Etiqueta visible obligatoria |
| **Prueba real** | curl devolvió 3 barras M1 con OHLCV completo, HTTP 200, ACAO `*` |

**Notas que afectan al código:**

- `data-api.binance.vision` es el host **solo de datos de mercado, sin autenticación**.
- Binance devuelve las velas **ordenadas de antigua a nueva**; el adaptador no puede asumir
  orden en otras fuentes.
- La **última vela siempre está en formación**. Hay que descartarla por tiempo de cierre
  en el futuro, o el usuario verá una vela que "cambia" al volver.
- Los ZIP de `data.binance.vision` (mensuales y diarios) sirven para bajar un mes de M1 de
  golpe: **1 petición en vez de ~44**, con `.CHECKSUM` al lado.

### 3.2 FXAbsolute — Forex / Índices / Oro / Crypto (KEYLESS)

| Dato | Valor verificado |
|---|---|
| **Manifest** | `https://fxabsolute.com/data/manifest.json` |
| **Datos** | `https://fxabsolute.com/data/{SYMBOL}_M1.bin` |
| **M1** | ✅ Nativo M1 |
| **Barras por instrumento** | ~1.4M a ~2.8M (5 años: 2021-2026) |
| **CORS** | ✅ `access-control-allow-origin: *` (probado con HEAD) |
| **API key** | ❌ No necesita |
| **Costo** | Gratis |
| **Formato** | Binario: uint32 count (big-endian) + (uint32 timestamp + 4×float32 OHLC) × N |
| **Tamaño por instrumento** | ~38 MB |
| **Volumen** | ❌ No incluye volumen (solo OHLC) |
| **Gaps** | ⚠️ Tiene gaps heredados de Dukascopy (hasta 5 días) |
| **Licencia** | ⚠️ No documentada. Proyecto de desarrollador independiente |
| **Prueba real** | HEAD devolvió HTTP 200, ACAO `*`, content-type application/octet-stream |

**Instrumentos disponibles (15):**

| Instrumento | Barras M1 | Tipo |
|---|---|---|
| EURUSD | 2,097,086 | Forex |
| GBPUSD | 2,085,098 | Forex |
| AUDUSD | 1,909,057 | Forex |
| USDJPY | 2,062,711 | Forex |
| EURJPY | 1,890,388 | Forex |
| GBPJPY | 1,939,025 | Forex |
| EURGBP | 2,073,310 | Forex |
| AUDCAD | 1,888,257 | Forex |
| USDCAD | 2,076,895 | Forex |
| XAUUSD | 2,051,357 | Oro |
| BTCUSD | 2,772,671 | Crypto |
| ETHUSD | 2,371,003 | Crypto |
| SPX500 | 1,457,097 | Índice |
| NAS100 | 1,469,282 | Índice |
| US30 | 1,424,814 | Índice |

**Parseo del binario (JavaScript):**

```ts
function parseBin(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  const count = view.getUint32(0, false); // big-endian

  const timestamps = new Uint32Array(count);
  const opens  = new Float32Array(count);
  const highs  = new Float32Array(count);
  const lows   = new Float32Array(count);
  const closes = new Float32Array(count);

  let off = 4;
  for (let i = 0; i < count; i++) {
    timestamps[i] = view.getUint32(off, false);
    opens[i]      = view.getFloat32(off + 4,  false);
    highs[i]      = view.getFloat32(off + 8,  false);
    lows[i]       = view.getFloat32(off + 12, false);
    closes[i]     = view.getFloat32(off + 16, false);
    off += 20;
  }
  return { count, timestamps, opens, highs, lows, closes };
}
```

**Notas:**

- Cada instrumento son ~38 MB. Es una descarga única por instrumento, con barra de progreso.
- Sin volumen: solo OHLC. Para indicadores que necesiten volumen, no aplica.
- Gaps heredados de Dukascopy: hasta 5 días sin datos. Contarlos como `quality.gaps`.
- La licencia no está documentada. Etiqueta "Datos de FXAbsolute · solo uso personal".

### 3.3 MT5 EA Bridge — Datos del propio broker (OPCIÓN AVANZADA)

Si el usuario tiene cuenta MT5, puede descargar el M1 exacto de su broker.

| Dato | Valor |
|---|---|
| **Fuente** | Terminal MT5 del propio usuario |
| **M1** | ✅ `copy_rates_range(symbol, TIMEFRAME_M1, from, to)` |
| **CORS** | ✅ Controlamos nosotros (el puente lo monta Klinario) |
| **API key** | ❌ No necesita (usa credenciales del broker del usuario) |
| **Costo** | Gratis (puente local) o ~9-12 €/cuenta/mes (nube) |
| **Historia** | Depende del broker (profundidad y huecos) |
| **Spread** | ✅ Incluye spread y huecos reales del broker |

**Dos caminos:**

| Camino | Web | APK | Coste | Requiere |
|---|---|---|---|---|
| **Puente local** (EA o Python) | ✅ | ⚠️ solo red local | Gratis | PC encendido con MT5 abierto |
| **MT5 en la nube** (MetaApi y similares) | ✅ | ✅ | 1 cuenta gratis; luego ~9-12 €/cuenta/mes | Aceptar que su clave pasa por un tercero |

**Recomendación:** implementar primero el puente local (coste cero). La nube queda como opción
para usuarios que quieran datos desde el móvil sin PC.

---

## 4. La restricción M1 y sus cuentas

M1 es el marco temporal más caro que existe:

- 1 día = **1.440 velas**. 1 mes ≈ **43.200**. 1 año = **525.600**.
- Binance: **1 año de M1 = 526 llamadas** por símbolo.
- Almacenamiento: 6 arrays `Float64` = 48 bytes por vela → **1 año ≈ 25 MB**, 5 años ≈ 126 MB.
  Un móvil con IndexedDB aguanta, pero no para 20 activos.
- Una pantalla de gráfico son ~1.500 velas: **M1 solo cubre ~25 horas de mercado** por pantalla.

**Decisiones que se derivan:**

1. **Ventana por defecto de 2 años** (≈50 MB por activo), configurable, con aviso de espacio.
2. **Descarga hacia atrás por cursor**, no por saltos fijos: se avanza desde el `time` de la
   última vela recibida.
3. **Almacenamiento por bloques de mes** en lugar de un único registro gigante. Hecho:
   store `m1blocks` (IndexedDB v3), un registro por símbolo y mes, con fusión al guardar.
4. **Descarga única por instrumento** para FXAbsolute (38 MB una vez, cacheado).

---

## 5. Arquitectura propuesta

```
src/data/sources/
  types.ts        MarketDataSource, SourceCapabilities, LicenseInfo, BarRequest
  registry.ts     catálogo de fuentes + elección por clase de activo
  binance.ts      REST M1 paginado + ZIP mensual
  fxabsolute.ts   Descarga binaria + parseo con DataView
  mt5.ts          Puente MT5 (datos, no órdenes)
src/data/sources/
  feed.ts         hueco → bloques → fusión → guardado → evento
  m1store.ts      almacenamiento por meses (memoria e IndexedDB) + índice de cobertura
  download.ts     descarga de N días → bloques + DatasetRecord con licencia
```

### 5.1 Interfaz

```ts
export type BarRequest = {
  symbol: string;          // símbolo del catálogo, no el del bróker
  timeframe: 'M1';         // fijo en esta fase
  before: number;          // ms; pedimos velas ANTERIORES a esta marca
  limit: number;           // máximo de velas
};

export type LicenseInfo = {
  name: string;            // "Binance public market data"
  commercialUse: false;    // lo que el usuario debe saber antes de descargar
  attribution?: string;
  url: string;
};

export type MarketDataSource = {
  id: string;
  label: string;
  capabilities(): { timeframes: string[]; historyFrom: number; maxPerCall: number };
  license(): LicenseInfo;
  searchInstruments(query: string): Promise<{ symbol: string; label: string }[]>;
  fetchBars(request: BarRequest): Promise<Bar[]>;
};
```

`fetchBars` devuelve **siempre de antigua a nueva, en UTC y sin la vela en formación**. La
normalización vive en el adaptador, no en el motor.

### 5.2 El cargador que se enchufa al gráfico

```ts
chart.setHistoryLoader(async (before, limit) => {
  const bars = await feed.ensureCoverage({ symbol, timeframe: 'M1', before, limit });
  return bars;             // ya vienen deduplicadas y persistidas
}, { pageSize: 1500 });
```

`feed.ensureCoverage` es el corazón:

1. Consulta el índice de cobertura del activo (qué meses hay guardados).
2. Si el tramo pedido ya está, lo sirve de IndexedDB.
3. Si no, pide al adaptador los bloques que faltan, con reintentos y espera entre llamadas.
4. Fusiona por `time` (dedupe), descarta la vela en formación y guarda.
5. Devuelve solo las velas nuevas para `prependBars`.

### 5.3 Metadatos de licencia en el dataset

`DatasetRecord` gana dos campos opcionales — nada de lo existente se rompe:

```ts
sourceId?: string;     // 'binance', 'fxabsolute', 'mt5'
license?: LicenseInfo;
fetchedAt?: number;
```

Y la biblioteca muestra una etiqueta por activo: `Binance · solo uso personal`. El aviso de
licencia se enseña **antes** de la primera descarga, no después.

---

## 6. Plan de trabajo por fases

### F8.0 — Fundaciones sin red

- `types.ts`, `registry.ts`, `feed.ts` y `m1store.ts` con un adaptador falso.
- `setHistoryLoader` conectado en `src/main.ts`.
- **Aceptación:** con un fixture de 5.000 velas M1, hacer scroll hacia atrás carga páginas sin
  duplicar ninguna vela, sin mover la vista y sin romper un replay en curso.

### F8.1 — Binance M1 por REST

- Paginación hacia atrás por cursor, `maxPerCall: 1000`, descarte de la vela en formación.
- Reintentos con espera creciente ante 429/418 y respeto del peso de rate limit.
- **Aceptación:** descargar 1 mes de `BTCUSDT` M1 (≈43.200 velas, ~44 llamadas) y verificar
  continuidad: cero duplicados, cero huecos donde el mercado estuvo abierto.

### F8.2 — Descarga masiva por ZIP (Binance)

- ZIP mensual de `data.binance.vision`, descomprimido con `DecompressionStream('deflate-raw')`
  nativo — **sin dependencias nuevas**.
- Verificación de `.CHECKSUM` antes de aceptar el archivo.
- **Aceptación:** cargar 12 meses de M1 en menos de 60 s con las mismas velas que la vía REST.

### F8.3 — FXAbsolute (binario → M1)

- Descarga de `manifest.json` para listar instrumentos disponibles.
- Descarga del `.bin` por instrumento (~38 MB) con barra de progreso.
- Parseo con DataView (formato: uint32 count + 20 bytes por barra).
- Cache en IndexedDB (blob binario).
- **Aceptación:** descargar EURUSD M1 (2.1M barras) y mostrarlo en el gráfico sin errores.

### F8.4 — Licencias y aviso al usuario

- `LicenseInfo` por fuente, etiqueta en la biblioteca, aviso previo a la descarga.
- **Aceptación:** la app explica en una línea que Binance permite uso personal y no reventa,
  y que FXAbsolute es de un desarrollador independiente.

### F8.5 — Conector MT5 (solo datos)

- `MarketDataSource` para MT5 envuelve el cliente existente: `symbols()`, `fetchBars()`
  (M1 hacia atrás por rangos de fechas), `spec()` para traer lotaje, tick size y spread reales.
- Mapeo de símbolos: cada bróker nombra distinto (`EURUSD.a`, `XAUUSD.m`, `US30.cash`).
- **Contraseña de inversor por defecto**, con aviso explícito y opción de conectar solo lectura.
- Timeouts y reintentos: el terminal MT5 puede colgarse pidiendo velas de un símbolo sin datos.
- **Aceptación:** con una cuenta demo de un bróker, descargar 1 mes de M1 de 3 símbolos y que el
  gráfico los muestre sin importar archivo, con el spread del bróker en la ficha del instrumento.

**Fuera de alcance todavía:** colocar órdenes. Cuando llegue, será con confirmación previa,
limite de riesgo por operación y modo demo por defecto.

---

## 7. Riesgos y cómo se tratan

| Riesgo | Impacto | Tratamiento |
|---|---|---|
| Bybit responde 403 desde IPs de datacenter | Medio | Verificar desde el móvil real antes de programarlo; Binance como primario |
| FXAbsolute no documenta licencia | Medio | Etiqueta "Datos de FXAbsolute · solo uso personal" y aviso previo |
| FXAbsolute tiene gaps heredados de Dukascopy | Medio | Contarlos como `quality.gaps` con la sesión del instrumento |
| M1 llena el almacenamiento del móvil | Alto | Ventana de 2 años, bloques mensuales, medidor de espacio, borrado por activo |
| Huecos legítimos (mantenimiento, delistings) | Medio | Contarlos como `quality.gaps` con la sesión del instrumento, no como error |
| Símbolos distintos por fuente (`BTCUSDT` vs `BTC/USDT`) | Medio | Mapa de símbolos en el registro; el dataset guarda el símbolo canónico |
| Licencia no comercial de Binance | Alto | Etiqueta visible y aviso; nunca empaquetar históricos ni revender |
| MT5 en la nube expone la clave del usuario a un tercero | Alto | Contraseña de inversor, aviso antes de conectar y ruta local gratuita como alternativa |
| Histórico MT5 depende del bróker (profundidad y huecos) | Medio | Mostrar cobertura real por símbolo; no prometer años que el bróker no guarda |
| FXAbsolute ~38 MB por instrumento | Medio | Descarga única con barra de progreso, cache en IndexedDB |

---

## 8. Lo que NO se hace en esta fase

- Órdenes y ejecución. Se leen históricos de una cuenta, no se opera con ella.
- Fuentes que exijan API key o registro al usuario (Twelve Data, LSE, AlgoSpecial).
- cTrader y OANDA como fuentes (se valoran después de MT5).
- Datos de pago (Tardis, CoinAPI, Databento, Polygon…).
- WebSocket en tiempo real: aquí solo histórico M1 bajo demanda.
- Cambiar el formato de `Columns` o el motor de replay.
- Empaquetar datos históricos dentro de la app.

---

## 9. Definición de "hecho"

1. Abrir un activo cripto muestra M1 real sin importar nada. — **Hecho**: "Descargar datos"
   → Binance → BTCUSDT guarda 30 días y lo abre en el gráfico.
2. Abrir un activo forex/índice/oro muestra M1 real sin importar nada. — **Hecho** por el
   mismo diálogo con la fuente FXAbsolute.
3. El scroll hacia atrás sigue pidiendo velas y no se detiene hasta el primer día del par. —
   **Hecho** para Binance y FXAbsolute; MT5 ya pagina por rango.
4. Cerrar y reabrir la app no vuelve a descargar lo que ya está guardado. — **Hecho**: los
   bloques viven en IndexedDB.
5. Un replay en curso sobrevive a que lleguen velas viejas nuevas. — Se apoya en `prependBars`
   del motor; sin prueba E2E todavía.
6. `python3 tools/verificar.py` sigue en verde y con comprobaciones nuevas para la fase. —
   Verde (37/37): abre el diálogo, verifica fuentes, licencia, progreso oculto y búsqueda.

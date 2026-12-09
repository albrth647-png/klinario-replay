# Módulo Data (Base de Datos e Instrumentos)

## Descripción General

El módulo **data** provee el almacenamiento persistente (IndexedDB), la lectura de CSV, la gestión de instrumentos y la conexión con fuentes de datos externas. Es el layer de datos puro que las features consumen a través de sus APIs respectivas. Todas las funciones son puro o best-effort y no tienen side effects directos en el DOM.

## Sub-módulos

### `csv.ts` (data/csv)

#### `toBars(columns: Columns): Bar[]`

Convierte columnas CSV (Float64Array) a vectores de Bar (OHLC):

```typescript
export type Columns = {
  time: Float64Array;
  open: Float64Array;
  high: Float64Array;
  low: Float64Array;
  close: Float64Array;
  volume: Float64Array;
};
```

```typescript
export function toBars(columns: Record<string, unknown>[]): OHLCBar[] {
  return columns.map((row) => ({
    time: Number(row.time),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    volume: Number(row.volume) || 0,
  }));
}
```

**Validaciones internas** (en el orquestador chart, no en esta función pura):
- Se descartan filas inválidas (NaN en time, open, high, low, close)
- Se reporta calidad: gaps, duplicates, invalid, outOfOrder

#### `qualityNote(quality: Calidad): string`

*(También exportado desde shared/quality.ts)* - Ver README de shared.

### `db.ts` (data/db)

#### Tipos de store IndexedDB

El database tiene estos object stores:

| Store | Descripción |
|-------|-------------|
| `datasets` | Records de dataset (symbol, timeframe, columns, from, to, count) |
| `instruments` | Fichas de instrumentos (symbol, assetClass, currency, tickSize, etc.) |
| `drawings` | Dibujos del coach (id, symbol, timeframe, state con meta coach) |
| `trades` | Trades cerrados del journal (symbol, side, entry, exit, pnl, etc.) |
| `meta` | Metadatos varios (capital, accountCurrency, fxRates, estado coach, variantes) |

#### `loadDataset(symbol): Promise<DatasetRecord>`

Carga un dataset guardado por símbolo:

```typescript
// Retorna { symbol, timeframe, columns, from, to } o null si no existe
```

#### `saveDataset(record): Promise<void>`

Guarda un dataset en IndexedDB.

#### `loadInstrument(symbol): Promise<InstrumentSpec | null>`

Carga la ficha guardada de un símbolo:

```typescript
// Retorna la ficha { assetClass, symbol, currency, tickSize, ... } o null
```

#### `saveInstrument(spec): Promise<void>`

Guarda la ficha de un instrumento.

#### `listDrawings(symbol): Promise<RegistroDibujo[]>`

Lista todos los dibujos guardados para un símbolo.

#### `saveDrawing(registro): Promise<void>`

Guarda un dibujo con su meta de coach.

#### `deleteDrawing(id): Promise<void>`

Borra un dibujo por ID.

#### `listTrades(): Promise<TradeRecord[]>`

Lista todas las operaciones cerradas.

#### `clearTrades(): Promise<void>`

Borra todas las operaciones (con confirmación en UI).

#### `getMeta<T>(clave): Promise<T>` / `setMeta(clave, valor): Promise<void>`

Almacenamiento general Key-value en el store `meta`.

### `instruments.ts` (data/instruments)

#### `inferInstrument(symbol: string): InstrumentSpec`

**Infiere la ficha desde el símbolo:** intenta adivinar assetClass, currency, tickSize, etc. desde el nombre del símbolo (ej. "EURUSD" → forex, USD, tick 0.0001).

```typescript
// Ejemplo:
// inferInstrument('EURUSD_M1') podría retornar:
// { assetClass: 'forex', symbol: 'EURUSD', currency: 'USD', tickSize: 0.0001 }
// inferInstrument('AAPL') → { assetClass: 'equity', symbol: 'AAPL', currency: 'USD', ... }
```

#### `normalizeSpec(specParcial: InstrumentSpec): InstrumentSpec`

**Normaliza una ficha parcial completando valores defaults:**

```typescript
// Completa tickSize, multiplier, session, timezone, spreads, commissions, etc.
// Usado cuando el usuario ajusta parameters en la UI del journal
```

#### `assetClassLabel(assetClass: string): string`

Etiqueta legible de assetClass:

```typescript
// 'forex' → 'Forex'
// 'equity' → 'Equity'
// etc.
```

#### `sessionLabel(spec: InstrumentSpec): string`

Etiqueta de sesión legible:

```typescript
// Usa SESSION_PRESETS para mapear sessions a labels tipo "24/7", "Forex", "Equity US", etc.
```

#### `costeDeOperacion(ficha: InstrumentSpec): { entry: number, exit: number, fees: number }`

Calcula los costes (spread, deslizamiento, comisión) de una operación given la ficha.

### `parse.worker.ts` (data/)

Worker que descarga datos de fuentes externas (MT5, etc.). No es el foco actual; el gráfico usa datos importados manualmente o desde CSV.

### `corporate.ts` (data/)

**Aplica ajustes corporativos (splits, dividendos, rollovers) a las velas:**
- `applyCorporateActions(parsed, actions)`: ajusta las velas anteriores a cada evento para que el histórico quede en la escala de precios actual. Es opt-in: sin acciones no se toca nada.
- Split `r:1`: divide precios previos por `r` y multiplica volumen.
- Dividendo `D`: resta `D` a precios previos (elimina el hueco de apertura).
- Rollover `delta`: suma `delta` a precios previos (elimina el salto de contrato).

### `aggregate.ts` (data/)

**Agregación de velas a temporalidades superiores:**
- `agregar(barras, tf)`: agrega barras M1 a la temporalidad solicitada.
- Usado por el cargador de historial para devolver velas en la temporalidad que el gráfico está mostrando.
- Todo es puro y determinista: sin DOM, sin red, sin estado.

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/features/chart/` | `toBars()` para cargar datasets; `DatasetRecord` type |
| `src/features/journal/` | `TradeRecord[]` y store operations (`listTrades`, `addTrade`, etc.) |
| `src/features/dock/` | Ficha del instrumento (`ficha()`) para cálculo de riesgo |
| `src/shared/timeframe` | `TF_MINUTES`, `ALL_TIMEFRAMES` para validar temporalidades |
| `src/i18n/t.ts` | Traducciones i18n (`data.*`, nombres de activos) |
| `@tradecanvas/chart` | `DataFeed`, `HistoryLoader`, `setHistoryLoader` para feeds externos |
| `src/data/db` | Las propias funciones IndexedDB (auto-referencia) |

## Puntos de Integración

- **Carga de dataset**: `chart/cargar()` → `db.loadDataset()` → `toBars()` → widget setup
- **Ficha del instrumento**: `journal.usarFicha()` → `db.loadInstrument()` / `inferInstrument()` → `db.saveInstrument()`
- **Persistencia de dibujos**: `coach/conectarCaptura()` → `db.saveDrawing()` / `db.listDrawings()` / `db.deleteDrawing()`
- **Historial de trades**: `journal.registrarFill()` → `store.addTrade()` / `store.listTrades()`
- **Metadatos varios**: `entitlement:changed`, `dataset:changed` → `db.setMeta()` / `db.getMeta()` para capital, FX rates, estado coach, variantes
- **Temporalidades**: `TF_MINUTES` y `ALL_TIMEFRAMES` usados para validar y mostrar temporalidades en UI
- **Fuentes de datos externas**: `DataFeed` + `IndexedDbM1Store` para descarga automática (cuando hay fuente para la assetClass)

## Ejemplos de Uso

### Cargar dataset desde CSV importado:

```typescript
import { crearChart } from './features/chart/orchestrator';
import { toBars } from './data/csv';

// En el orchestador chart, dentro de cargar():
const nuevas = toBars(record.columns); // Convierte columnas a OHLCBar[]
if (nuevas.length === 0) return false; // Error: sin datos válidos

// ... resto del flujo de carga
```

### Inferir ficha desde el símbolo:

```typescript
import { inferInstrument } from './data/instruments';

const spec = inferInstrument('EURUSD_M1');
// spec = { assetClass: 'forex', symbol: 'EURUSD', currency: 'USD', tickSize: 0.0001, ... }

await store.saveInstrument(spec); // Persistir para no volver a inferir
```

### Normalizar ficha después de ajustes usuario:

```typescript
import { normalizeSpec } from './data/instruments';

const specOriginal = await store.loadInstrument('EURUSD_M1');
const specNormalizada = normalizeSpec({
  ...specOriginal,
  session: 'forex',     // Sesión Forex default
  timezone: 'UTC',
  spread: 0.0001,
  commission: 0,
  commissionPerUnit: 0,
  slippageTicks: 0,
});
await store.saveInstrument(specNormalizada);
```

### Cargar ficha guardada:

```typescript
const spec = await store.loadInstrument('EURUSD_M1');
if (spec) {
  // Usar spec para calcular riesgo, mostrar en UI, etc.
}
```

### Guardar y leer metadatos varios:

```typescript
// Guardar capital
await store.setMeta('capital', 1000);

// Leer capital
const capital = await store.getMeta<number>('capital'); // 1000

// Guardar FX rates
await store.setMeta('fxRates', { EUR: 1.05, GBP: 1.20 });

// Leer FX rates
const fxRates = await store.getMeta<Record<string, number>>('fxRates');
```

### Listar drawings guardados:

```typescript
const drawings = await store.listDrawings('EURUSD_M1');
// drawings = [ { id, symbol, timeframe, state: DibujoGuardado, updatedAt }, ... ]
```

### Borrar todas las trades:

```typescript
await store.clearTrades();
// Confirma al usuario y emite journal:changed { total: 0 }
```
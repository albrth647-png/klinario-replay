# Módulo Chart

## Descripción General

El **motor del gráfico** es el dueño del ciclo de vida del widget de `@tradecanvas/chart`, del precio de marca y de la captura de dibujos del coach. Gestiona la carga de datasets, el cambio de temporalidad, el modo replay y la conexión con la cuenta simulada (`PaperExecutionAdapter`). Los fills y el replay terminan en el diario. El cambio de activo lo pide la biblioteca `@tradecanvas/chart`.

## Entradas (Inputs)

| Tipo | Descripción |
|------|-------------|
| `symbol: string` | Símbolo del activo a cargar |
| `timeframe: string` | Temporalidad base del archivo (M1, M5, M15, etc.) |
| `record: DatasetRecord` | Dataset con columnas, symbol, timeframe, from, to |

## Salidas (Outputs)

| Tipo | Descripción |
|------|-------------|
| `ChartApi` | Superficie pública con métodos `montar`, `cargar`, `activar`, `recargar`, `limpiar`, `colocarOrden`, `replayDesdeVisible` |
| `precio:changed` | Evento emitido cuando el markPrice cambia (cada paso de replay y al cargar) |
| `dataset:changed` | Evento emitido cuando se carga o borra un dataset |
| `active:changed` | Evento emitido cuando cambia el activo activo |

## Funciones/Clases Principales

### `crearChart(ctx: Dep): ChartApi` (orchestrator.ts)

Función factory que crea la API del chart. Retorna un objeto con todos los métodos públicos:

| Método | Descripción |
|--------|-------------|
| `montar()` | Composición root: configura listeners de `entitlement:changed` e `instrument:changed`, y el botón de replay |
| `cargar(record): Promise<boolean>` | Carga un dataset: prepara velas, ficha, restore de estado guardado, crea widget, setup history loader |
| `activar(symbol): Promise<boolean>` | Activa un dataset guardado (comando atómico: si falla, conserva el anterior) |
| `recargar(): Promise<void>` | Rehace el chart del dataset actual (p. ej. al cambiar sesión) |
| `limpiar(): void` | Vacia el gráfico sin recargar la página (estado vacío real) |
| `colocarOrden(orden: OrdenMercado): Promise<ResultadoOrden>` | Envía orden a mercado a la cuenta simulada |
| `replayDesdeVisible(): void` | Inicia replay desde el punto visible; si ya está activo, sale del replay (no da play) |
| `indiceDesde(time: number): number` | Busca índice de barra por tiempo en serie visible |
| `conectarCaptura(): Promise<void>` | Conecta los dibujos del coach con el store drawings |
| `desconectarCaptura(): void` | Desconecta la captura de dibujos |

### `replayDesdeVisible(): void` (detalle clave)

Función que inicia o sale del modo replay:

- **Si el replay ya está activo**: Llama a `widget.toggleReplay()` para salir del modo (no da play a las velas)
- **Si no está activo**: Calcula la ancla `visibleFrom` (preferentemente del `visibleFrom` guardado, sino del rango visible actual)
- Busca el índice `start = indiceEnSerie(ancla)` en la serie visible (no en M1)
- Llama a `widget.replayFrom(start, false)` para iniciar

### `colocarOrden(orden: OrdenMercado): Promise<ResultadoOrden>` (detalle clave)

Envía orden a la cuenta simulada:

```typescript
await paper.placeOrder({
  side: orden.side,
  type: 'market',
  price: markPrice,
  quantity: orden.quantity,
  ...(typeof orden.stopLoss === 'number' ? { stopLoss: orden.stopLoss } : {}),
  ...(typeof orden.takeProfit === 'number' ? { takeProfit: orden.takeProfit } : {}),
});
```

Retorna `{ ok: true }` o `{ ok: false, motivo: string }`.

### `indiceEnSerie(time: number): number` (utilidad)

Busca el índice de la primera barra cuyo tiempo >= `time` en la serie visible:

```typescript
function indiceEnSerie(time: number): number {
  const chart = widget?.getChart();
  const serie = (chart?.getData?.() ?? []) as OHLCBar[];
  // Binaria search en la serie visible
}
```

### `conectarCaptura(): Promise<void>` (C0)

Conecta los eventos `drawingCreate`, `drawingUpdate`, `drawingRemove` al store `drawings` de IndexedDB. Solo se conecta si `coachVisible` está en los permisos. Guarda la firma y motivo geométrico en `meta.coach` de cada dibujo.

### `desmontar(): void` (limpieza idempotente)

Limpieza completa:
- Remueve pips y etiquetas
- Desconecta captura de dibujos
- Desconecta ejecución del chart
- Destruye el widget
- Limpia feeds y barras

### `activar(symbol: string): Promise<boolean>` (flujo completo)

1. Carga el dataset desde el store
2. Llama a `cargar(record)`
3. Emite `active:changed` con el símbolo
4. Retorna `true` si se cargó correctamente

### `montar(): void` (eventos críticos)

Configura listeners del bus global:

```typescript
bus.on('entitlement:changed', () => { /* quita pips y desconecta captura si pierde coachVisible; rehace chart si había pips */ });
bus.on('instrument:changed', () => { void recargar(); });
```

También engancha el botón de replay:

```typescript
dom.replay.addEventListener('click', async () => {
  await entitlement.refrescar();
  replayDesdeVisible();
});
```

También configura eventos del widget:

- **`visibleRangeChange`**: Guarda el rango visible por símbolo (excepto durante replay, para que el botón Replay siempre vuelva al mismo punto)
- **`replayStep`**: Actualiza markPrice con el close de la barra actual y llama `journal.actualizarExcursiones(bar)`
- **`replaySeekToBar`**: Bloqueado durante replay (si `isReplayActive()` retorna true, el seek salta al inicio; el scrubber manual usa `replaySeek` y sigue funcionando)
- **`replaySeek`**: Dejado libre para el scrubber manual durante replay
- **`timeframeChange`**: Guarda la nueva temporalidad
- **`drawingCreate/Update/Remove`**: Llama a `conectarCaptura()` para restauración de dibujos
- **`fill` / `positions`**: Emite al journal para registrar fills y sincronizar posiciones

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `@tradecanvas/chart/widget` | Widget de chart (@tradecanvas/chart) |
| `@tradecanvas/chart` | PaperExecutionAdapter, ChartWidget, OHLCBar, TimeFrame, FillEvent |
| `src/data/db` | IndexedDB store para datasets, instrumentos, drawings, meta |
| `src/data/sources` | DataFeed, getCatalog, IndexedDbM1Store para history loader |
| `src/coach/captura.ts` | Conexión de dibujos del coach |
| `src/features/dock/orchestrator.ts` | `replayDesdeVisible()`, eventos dock |
| `src/shared/timeframe.ts` | TF_MINUTES, ALL_TIMEFRAMES, tfLabel |
| `src/shared/entitlement.ts` | Permisos `replay`, `coachVisible` |
| `src/data/instruments.ts` | `inferInstrument`, `InstrumentSpec` |
| `src/i18n/t.ts` | Traducciones i18n |

## Puntos de Integración

- **Con Dock**: Llama a `dockApi.alReplay()` cuando el usuario pulsa Replay. El dock a su vez llama a `chart.replayDesdeVisible()`.
- **Con Journal**: Cada fill emitido por `PaperExecutionAdapter` se registra en el diario mediante `journal.registrarFill(event)`. Las posiciones abiertas se sincronizan via `journal.sincronizarPosiciones()`.
- **Con Coach**: La regla de pips (C4a) se instala dinámicamente si `entitlement.permisos().coachVisible`. Los dibujos se restauran al cargar dataset.
- **Con Script**: El script evalúa reglas sobre velas cerradas usando los mismos datos del chart.
- **Persistencia de estado**: Temporalidad, rango visible y zoom/scroll se guardan en IndexedDB por símbolo con clave `chart:${symbol}`.

## Ejemplos de Uso

### Cargar un dataset y activarlo:

```typescript
import { crearChart } from './features/chart/orchestrator';

// En el composition root:
chart: crearChart(dep),
```

```typescript
// Luego, al activar un símbolo:
await ctx.chart.activar('EURUSD_M1');
```

### Iniciar replay desde el punto visible:

```typescript
// Ll llamado desde la barra dock o atajo de teclado
ctx.chart.replayDesdeVisible();
```

### Colocar una orden a mercado:

```typescript
import { OrdenMercado, ResultadoOrden } from '../../app/ports';

// En el dock o trader panel:
const orden: OrdenMercado = {
  side: 'buy',
  quantity: 0.05,
  stopLoss: 1.5980,
  takeProfit: 1.6040,
};

const resultado = await ctx.chart.colocarOrden(orden);
if (resultado.ok) {
  // Orden enviada, termina en el diario automáticamente
}
```

### Cambiar de temporalidad durante el replay:

```typescript
// El botón de temporalidad llama a:
await ctx.chart.recargar();
// El replay se mantiene activo y se rebasea por tiempo,
// las velas no saltan al cambiar de M1 a M5
```

### Buscar posición por tiempo:

```typescript
const idx = ctx.chart.indiceDesde(1700000000000); // timestamp en ms
// Retorna el índice de la primera barra con time >= timestamp
```

## Límites y Conoces

- **El chart no expone toolbar nativa** de tipos de gráfico, temporalidades ni dibujos: todos fueron desactivados en favor de la barra flotante (`dock`)
- **Los clics sobre velas durante replay** no desplazan el punto del replay (`replaySeekToBar` bloqueado), pero el scrubber manual (`replaySeek`) sigue libre para mover posición
- **Al cambiar de temporalidad** (M1→M5, etc.), el replay se mantiene activo y se rebasea por tiempo; las velas no saltan
- **El ancla `visibleFrom` no se actualiza** mientras el replay está activo: así el botón Replay siempre vuelve al mismo punto
- **Si el replay ya está activo**, el botón Replay sale del modo (no da play/pause), por lo que pulsarlo dos veces seguidas mantiene el mismo ancla
- **La carga de dataset** primero resuelve velas y ficha (lo falible), y solo después desmonta y crea el widget (lo síncrono)
- **No se usan datos sintéticos**: el chart se queda con los datos importados; si no hay fuente para la assetClass, no hay history loader
- **El modo offline/importado**: Funciona sin conexión a datos externos; los datos vienen del archivo CSV importado
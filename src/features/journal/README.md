# Módulo Journal (Diario de Operaciones y Coach)

## Descripción General

El **módulo journal** dueña del diario de operaciones, la ficha del instrumento, el capital, los tipos de cambio y el panel del coach. Las operaciones cerradas vienen del chart a través de `PaperExecutionAdapter.fill` events y se almacenan en IndexedDB. El diario muestra P&L, estadísticas, rachas, profit factor y R múltiple. Además, renderiza el panel del coach con hallazgos, confianza y acciones sugeridas.

## Entradas (Inputs)

| Tipo | Descripción |
|------|-------------|
| `TradeRecord[]` | Lista de operaciones cerradas del store |
| `InstrumentSpec` | Ficha actual (symbol, assetClass, currency, tickSize, etc.) |
| `number` | Capital de la cuenta |
| `Record<string, number>` | Tasas de cambio FX |
| `TradingPosition[]` | Posiciones abiertas actuales del chart |

## Salidas (Outputs)

| Tipo | Descripción |
|------|-------------|
| `JournalApi` | Superficie completa: `montar`, `abrir`, `render`, `renderLimitado`, `refreshBadge`, `registrarFill`, `renderCoach`, `ficha`, `usarFicha`, `actualizarExcursiones`, `sincronizarPosiciones`, `exportar`, `borrar` |
| `Stats` | Estadísticas: trades, wins, losses, winRate, capital, equity, returnPct, net, fees, grossWin, grossLoss, profitFactor, rTotal, rAverage, best, worst, maxStreak, maxDrawdown, byReason, sinCambio |
| `AnalisisCoach` | Resultado del análisis del coach: visible, estado, operaciones, confianza, lectura, ganadas, minimo, motivos |
| `ResumenPanel` | Resumen visual para pintar el panel coach |

## Funciones/Clases Principales

### `crearDiario(ctx: Dep): JournalApi` (orchestrator.ts)

Función factory que crea la API del diario. Retorna un objeto con todos los métodos públicos:

| Método | Descripción |
|--------|-------------|
| `montar(): void` | Composición root, event listeners, setup de permisos |
| `abrir(): void` | Abrir diálogo modal del diario |
| `render(): Promise<void>` | Repintar todo: instrumento, capital, stats, lista de trades |
| `renderLimitado(): void` | Repintado con throttle de 400ms (evita repintados excesivos durante replay) |
| `refreshBadge(): Promise<void>` | Actualizar badge con contador de operaciones |
| `registrarFill(event: FillEvent): Promise<void>` | **Alta de operación cerrada**: persiste en IndexedDB y actualiza UI |
| `renderCoach(lote?: readonly TradeRecord[]): Promise<void>` | Repintar panel coach con análisis actual |
| `ficha(): InstrumentSpec | null` | Obtener la ficha del instrumento actual |
| `usarFicha(spec: InstrumentSpec | null): void` | Cambiar ficha (limpia posiciones abiertas en memoria) |
| `actualizarExcursiones(bar: { high: number; low: number }): void` | Actualizar MFE/MAE de posiciones abiertas con la vela actual |
| `sincronizarPosiciones(posiciones: readonly TradingPosition[]): void` | Sincronizar SL/TP vivos que reporta el chart |
| `exportar(): Promise<void>` | Exportar diario a archivo JSON |
| `borrar(): Promise<void>` | Borrar todo el diario (con confirmación) |

### `registrarFill(event: FillEvent): Promise<void>` (orquestador detallado)

**La función que da de alta una operación cerrada.** Flujo completo:

1. **Identifica la operación** por `event.positionId ?? event.orderId`
2. **Determina si cierra una posición previa:**
   - Si ya hay posición con ese `key` y `known.side !== event.side` → cierra la posición existente
   - Si no hay posición previa: cierra si `event.reason === 'close' || 'stopLoss' || 'takeProfit' || 'reverse'`
3. **Crea o actualiza la posición abierta:**
   - Si no hay posición previa: crea una nueva en `openPositions.set(key, {...})`
   - Si hay y cierra: procede al registro
4. **Construye el `TradeRecord`** con todos los campos:
   - `symbol`: del dataset o ficha
   - `side`: buy/sell
   - `entry`, `exit`: precios neto (con costs) y raw
   - `stopLoss`, `takeProfit`: desde la posición o defaults
   - `quantity`: lotes o unidades
   - `pnl`, `grossPnl`, `fees`, `risk`, `r`: calculados via `shared/pnl.computeTradePnl`
   - `mfe`, `mae`: tracking de excursiones
   - `currency`, `fxRate`, `openedAt`, `closedAt`, `reason`
5. **Persiste en IndexedDB**: `await store.addTrade(trade)`
6. **Actualiza memoria:** `openPositions.delete(key)`, `loggedPositions.add(key)`
7. **Refresh UI:** `await refreshBadge()`, `if (dom.sheet.open) await render()`
8. **Emite evento:** `bus.emit('journal:changed', { total: trades.length })`

### `render(): Promise<void>` (vista detallada)

Repinta todo el diálogo del diario:

```typescript
// 1. Leer trades del store
const trades = await store.listTrades();

// 2. Renderizar instrumento y capital
renderInstrument(dom, ficha);
renderCapital(dom, capital);

// 3. Calcular estadísticas
const s = computeStats(trades, capital);
dom.stats.innerHTML = /* HTML con 8 tarjetas de stats */;

// 4. Renderizar cartera multi-mercado
//    - Monedas de la cuenta y tipos de cambio
//    - Selectores de moneda base y divisas FX

// 5. Lista de trades (reverse order = más reciente primero)
dom.tradeList.innerHTML = trades
  .slice().reverse()
  .map((trade) => `<article class="trade">...</article>`)
  .join('');

// 6. Si no hay trades: mensaje vacío
if (trades.length === 0) {
  dom.tradeList.innerHTML = `<p class="empty-note">${
    posiciones.length ? t('ops.cierra') : t('ops.vacio')
  }</p>`;
}
```

### `renderCoach(lote?: readonly TradeRecord[]): Promise<void>` (orquestador)

Repinta el panel del coach con el estado actual:

1. **Verifica permisos:** Si `!entitlement.permisos().coachVisible`, oculta panel y retorna
2. **Obtiene trades:** `lote ?? await store.listTrades()`
3. **Prepara datos para análisis:**
   - Filtra trades por símbolo del dataset
   - Carga dibujos guardados del símbolo
   - Calcula costes desde la ficha
4. **Import dinámico:** `import('../../coach/agregador')` y `import('../../coach/panel')` (chunks lazy por permiso)
5. **Evalúa análisis:**
   - `analizarDibujos({operaciones, dibujos, bars, costes, ficha, motor: 1})`
   - `resumirPanel(analisis)`
6. **Evalúa estado del coach:** `evaluarEstadoCoach(dataset.symbol)`
7. **Pinta panel:** `pintarPanelCoach()`

### `computeStats(trades: TradeRecord[], capital = 0): Stats` (model.ts)

**La calculadora estadística central.** Devuelve un objeto con todo:

```typescript
export function computeStats(trades: TradeRecord[], capital = 0): Stats {
  // 1. Mapear cada trade con computeTradePnl
  const calculados = trades.map((trade) => ({ trade, pnl: computeTradePnl(trade) }));

  // 2. Separar ganadas y pérdidas
  const wins = calculados.filter((c) => c.pnl.net > 0);
  const losses = calculados.filter((c) => c.pnl.net < 0);

  // 3. Totales brutales
  const grossWin = wins.reduce((sum, c) => sum + c.pnl.net, 0);
  const grossLoss = Math.abs(losses.reduce((sum, c) => sum + c.pnl.net, 0));
  const net = calculados.reduce((sum, c) => sum + c.pnl.net, 0);
  const fees = calculados.reduce((sum, c) => sum + c.pnl.fees, 0);

  // 4. R metrics (expectancy/R total/promedio)
  const withR = calculados.filter((c) => c.pnl.r !== null);
  const rTotal = withR.reduce((sum, c) => sum + (c.pnl.r as number), 0);
  const rAverage = withR.length ? rTotal / withR.length : null;

  // 5. Racha, curva y extremos
  let streak = 0, maxStreak = 0;
  for (const c of calculados) {
    if (c.pnl.net > 0) {
      streak = Math.max(1, streak + 1);
      maxStreak = Math.max(maxStreak, streak);
    } else {
      streak = 0;
    }
  }

  // 6. Equity y drawdown
  let equity = 0, peak = 0, maxDrawdown = 0;
  for (const c of calculados) {
    equity += c.pnl.net;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
  }

  // 7. Best y worst trade
  let best = null, worst = null;
  for (const c of calculados) {
    const valor = c.pnl.net;
    if (best === null || valor > best) best = valor;
    if (worst === null || valor < worst) worst = valor;
  }

  // 8. Stat por razón
  const byReason: Record<string, number> = {};
  for (const trade of trades) byReason[trade.reason] = (byReason[trade.reason] ?? 0) + 1;

  // 9. Operaciones sin tipo de cambio
  const sinCambio = trades.filter(
    (t) => !(typeof t.fxRate === 'number' && Number.isFinite(t.fxRate) && t.fxRate > 0)
  ).length;

  // 10. Equity final = capital + net
  const finalEquity = capital + net;

  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
    capital,
    equity: finalEquity,
    returnPct: capital > 0 ? (net / capital) * 100 : 0,
    net,
    fees,
    grossWin,
    grossLoss,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    rTotal,
    rAverage: withR.length ? rTotal / withR.length : null,
    best,
    worst,
    maxStreak,
    maxDrawdown,
    byReason,
    sinCambio,
  };
}
```

### `formatPrice`, `formatSigned`, `formatMoney`, `formatDate` (model.ts)

Funciones de formateo usadas en la vista del diario:

```typescript
formatPrice(value: number, digits = 2): string     // "1.6000" (2 decimales)
formatSigned(value: number, digits = 2): string     // "+50.00" o "-30.50"
formatMoney(value: number): string                 // "$1,234.56"
formatDate(ms: number): string                     // "14-01-2024, 00:00" o "—" si inválido
```

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/shared/pnl` | `computeTradePnl`, `computeStats`, `formatPrice`, `formatSigned`, `formatMoney`, `formatDate` |
| `src/data/db` | IndexedDB store: `listTrades`, `addTrade`, `clearTrades`, `setMeta`, `getMeta` |
| `src/features/chart/` | ` TradingPosition[]` via `chart.chart().getPositions()`, `precioMarca()`, `barras()` |
| `src/shared/timeframe` | `tfLabel`, `SESSION_PRESETS` para renderizar sesión y fields del instrumento |
| `src/i18n/t.ts` | Todas las traducciones (`ops.*`, `stat.*`, `coach.*`, `q.*`) |
| `src/data/instruments` | `assetClassLabel`, `sessionLabel`, `normalizeSpec`, `costeDeOperacion` |
| `src/coach/` | `renderCoach` importa chunks dinámicos `agregador` y `panel` |
| `src/app/ports` | `JournalApi` type y `bus` para eventos |
| `src/features/chart/orchestrator` | `fill` / `positions` events del `PaperExecutionAdapter` |

## Puntos de Integración

- **Con PaperExecutionAdapter**: Cada fill evento del chart (`paper.on('fill', ...)`) dispara `journal.registrarFill(event)`. Este es el puente principal entre el chart y el diario.
- **Con Coach**: `journal.renderCoach()` es el método principal para pintar el panel del coach. Recibe opcionalmente un lote de trades para evitar leer IndexedDB repetidamente.
- **Con Chart**: `journal.sincronizarPosiciones()` actualiza SL/TP vivos. `journal.ficha()` devuelve la ficha actual.
- **Con Journal UI**: `render()` y `renderLimitado()` son los métodos de vista. `refreshBadge()` actualiza el contador en el header.
- **Con Entitlement**: `bus.on('entitlement:changed')` habilita/deshabilita el botón de exportar y controla visibilidad del coach.
- **Con Dataset changes**: `bus.on('dataset:changed')` dispara `renderCoach()` para recalcular al cambiar de activo/temporalidad.
- **Persistencia**: Todas las operaciones se guardan en IndexedDB bajo ` trades` store. Sobrevive a recargas de página.
- **Export**: `exportar()` genera un JSON con todos los trades y sus campos completos (pnl, fees, risk, r, mfe, mae, fxRate, currency, etc.)
- **Borrado**: `borrar()` pide confirmación y llama a `store.clearTrades()`, emite `journal:changed` con total 0.

## Ejemplos de Uso

### Alta de operación cerrada (desde chart):

```typescript
// En el chart orchestrator, al conectar execution:
paper.on<FillEvent>('fill', (event) => {
  void journal.registrarFill(event).catch(() => undefined);
});
// Esto dispara: registrarFill, refreshBadge, render, y emite journal:changed
```

### Estadísticas del diario:

```typescript
import { computeStats } from '../../shared/pnl';

// Obtener stats actuales
const trades = await store.listTrades();
const s = computeStats(trades, capital);

// Mostrar en UI:
// s.wins      → número de ganadas
// s.losses    → número de pérdidas
// s.winRate   → porcentaje de aciertos
// s.profitFactor → ratio de ganancia (o null)
// s.maxDrawdown → máximo drawdown observado
// s.rAverage  → R promedio por operación
```

### Cambiar ficha (instrumento):

```typescript
// En el journal orchestrator, listener de change de ficha:
dom.instrument.addEventListener('change', onSpecChange);

// Cuando el usuario selecciona un nuevo instrumento:
ficha = normalizeSpec({ ...ficha, session: preset.session, timezone: preset.timezone });
void store.saveInstrument(ficha).then(() => {
  ctx().bus.emit('instrument:changed', { symbol: ficha.symbol });
});
// Esto dispara recarga del chart y journal
```

### Exportar diario a JSON:

```typescript
import { exportar } from './journal/orchestrator';

// En un botón o menú:
await exportar();
// Descarga: klinario-diario-2024-10-27.json
```

### Borrar todo el diario:

```typescript
import { borrar } from './journal/orchestrator';

// En un botón de "Borrar todo":
if (window.confirm('¿Borrar todo el diario de operaciones?')) {
  await borrar();
}
// Emite journal:changed { total: 0 }
```

### Integrar con Coach (panel):

```typescript
// Llamar desde el journal orchestrator cuando cambian los trades:
await renderCoach(); // Usa todos los trades del store

// O pasar un lote específico (para evitar leer IndexedDB):
await renderCoach(trades.slice(0, 10)); // Solo las 10 operaciones más recientes
```

### Sincronizar posiciones abiertas:

```typescript
// El chart reporta posiciones cada replay step:
journal.sincronizarPosiciones(posiciones);

// Actualiza el SL/TP de las posiciones abiertas en memoria
// basándose en lo que reporta el chart en tiempo real
```

## Límites y Conoces

- **Las operaciones se guardan en divisa del instrumento**: El journal guarda P&L, costes y riesgo en la divisa del activo. El R y lo que se pinta se convierte a divisa de cuenta vía `computeTradePnl` (único conversor).
- **El R usa solo operaciones con fxRate válido**: `rAverage` y `rTotal` solo incluyen operaciones donde `trade.r !== null` (tiene tipo de cambio configurado).
- **El drawdown y equity van en divisa de cuenta**: `equity = capital + net`, donde `net` ya fue convertido por `computeTradePnl` en cada operación.
- **Las rachas y streak van en la misma unidad que `net`**: Si una operación está en otra divisa y no se convierte, el drawdown y el neto no cuadrarían entre sí.
- **Sin tipo de cambio = 1:1**: `sinCambio` cuenta las operaciones que no tienen fxRate configurado; sus cifras van a 1:1 (aunque se advierte en la UI).
- **El coach necesita como mínimo 3 velas** para validar: `if (!dataset || bars.length < 3)` en `renderCoach`.
- **El coach se desactiva si no hay permiso**: `if (!entitlement.permisos().coachVisible) { panel.hidden = true; return; }`
- **El panel coach tiene throttle de 400ms**: `renderLimitado()` evita repintados excesivos durante el replay (cada 400ms como mínimo).
- **Las variantes ocultas duran 30 días**: El módulo `coach/estado` lleva un cortacircuitos de variantes que el usuario descartó por 30 días antes de reaparecerlas.
- **El feedback del usuario no cambia el análisis global**: Solo afecta el foco actual y variantes futuras, no el resultado total.
- **Las operaciones sin cerrar no cuentan** para el análisis del coach hasta que se cierren (el journal gestiona `openPositions` y `loggedPositions` para evitar duplicados).
- **El journal no toca el gráfico directamente**: Solo lee `TradingPosition[]` vía `chart.chart().getPositions()` y emite eventos que el chart o el dock pueden escuchar.

## Flujo Completo: Trade Cerrado → Diario Actualizado

1. **Chart** emite `fill` event por `PaperExecutionAdapter`
2. **Journal** captura el evento en `registrarFill(event)`
3. **Journal** persiste el `TradeRecord` en IndexedDB
4. **Journal** actualiza memoria (`openPositions`, `loggedPositions`)
5. **Journal** llama a `refreshBadge()` para actualizar contador
6. **Journal** llama a `render()` para repintar la UI
7. **Journal** emite `journal:changed { total }` por bus
8. **Cualquier feature suscrita al bus** puede reaccionar (coach, dock, etc.)

## Flujo Completo: Coach Actualizado

1. **Journal** recibe `dataset:changed` o se llama `renderCoach()` explícitamente
2. **Journal** filtra trades por símbolo y carga dibujos guardados
3. **Journal** importa chunks dinámicos `coach/agregador` y `coach/panel`
4. **Journal** ejecuta `analizarDibujos({operaciones, dibujos, bars, costes, ficha, motor: 1})`
5. **Journal** ejecuta `resumirPanel(analisis)` para obtener texto formateado
6. **Journal** ejecuta `evaluarEstadoCoach(dataset.symbol)` para estado y foco
7. **Journal** pinta el panel: `estadoEl`, `insightEl`, `accionEl`, `hallazgosEl`
8. **Usuario interactúa** con el panel (feedback, hallazgos, etc.)
9. **Feedback** se guarda en `coach/estado` IndexedDB para persistencia
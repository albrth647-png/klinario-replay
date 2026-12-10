# Módulo Dock

## Descripción General

La **barra flotante** es el único punto de entrada para Replay, Operar, Script, Captura, Coach y Diario dentro de la página del gráfico. Se puede arrastrar y pegar a cualquier borde del gráfico. El panel de operaciones (compra/venta, SL, TP, lotaje) está integrado pegado a ella y calcula riesgo/lote en el cliente. Todas las órdenes terminan en la cuenta simulada (`PaperExecutionAdapter`) y después en el diario.

## Entradas (Inputs)

| Tipo | Descripción |
|------|-------------|
| `symbol: string` | Símbolo del activo activo |
| `price: number` | Precio de marca actual del chart |
| `spec: InstrumentSpec | null` | Especificación del instrumento (assetClass, tickSize, currency, etc.) |
| `capital: number` | Capital de la cuenta simulada |

## Salidas (Outputs)

| Tipo | Descripción |
|------|-------------|
| `alReplay()` | Alterna/reinicia el modo replay |
| `alScript()` | Abre el panel de script |
| `alCerrarScript()` | Cierra el panel de script |
| `alCaptura()` | Toma captura de pantalla del chart |
| `alCoach()` | Abre/renderiza el panel del coach |
| `alDiario()` | Abre el diálogo del diario |
| `alEnviar(orden: OrdenMercado)` | Envía orden a la cuenta simulada, retorna `ResultadoOrden` |
| `contexto(): ContextoDock` | Devuelve el contexto actual (symbol, price, spec, capital) |
| `aviso(mensaje: string)` | Muestra un toast/aviso al usuario |

## Funciones/Clases Principales

### `DatosRiesgo` (riesgo.ts)

Tipo de datos puro para cálculo de riesgo:

```typescript
export type DatosRiesgo = {
  entry: number;      // precio de entrada
  stop: number;       // precio de stop loss
  contractSize: number; // 100_000 para forex, 1 para otros
  conversion: number; // tipo de cambio (1 cuando coinciden)
};
```

**Funciones exportadas:**

- `contratoPorLote(assetClass: string): number` - Devuelve 100_000 para forex, 1 para otros activos
- `riesgoPorLote(datos: DatosRiesgo): number` - Dinero perdido por lote si el precio recorre `entry → stop`
- `lotesDesdeRiesgo(riesgo: number, datos: DatosRiesgo): number` - Lotaje que arriesga exactamente `riesgo` en dinero de cuenta
- `riesgoDesdeLotes(lotes: number, datos: DatosRiesgo): number` - Dinero arriesgado por un lotaje concreto
- `redondearLotes(lotes: number, minimo = 0.01): number` - Redondeo comercial: 2 decimales, nunca por debajo del mínimo

### `crearVistaDock(acciones: AccionesDock): VistaDock` (view.ts)

Función principal que crea la interfaz de la barra flotante y su panel de operaciones. Retorna objetos con métodos:

| Método | Descripción |
|--------|-------------|
| `setVisible(visible)` | Muestra/oculta la barra y su panel |
| `toggleOperacion()` | Abre/ciere el panel de trading |
| `abrirOperacion()` | Abre el panel con precios por defecto (SL 20 pips antes, TP 40 pips después) |
| `cerrarOperacion()` | Cierra el panel de trading |
| `actualizarPrecio(precio)` | Actualiza el precio de marca y desliza SL/TP si el replay no está activo |
| `reposicionar()` | Recalcula la posición de la barra y su panel |

**Estructura UI:**

- **Barra grip** (icono de arrastre) para mover la barra a cualquier borde (top, bottom, left, right)
- **6 botones de herramientas** (Replay, Operar, Script, Captura, Coach, Diario) con arrastre incluido
- **Panel de operaciones** pegado a la barra con:
  - Botones Buy/Sell
  - Inputs: capital, riesgo (% u $), stop loss, take profit
  - Input lotaje manual (0.01, 0.05, 0.1, 0.5, 1.0) o auto
  - Display de riesgo/beneficio y R:R

### `AccionesDock` (view.ts)

Interfaz de callbacks que el orquestador inyecta:

```typescript
export type AccionesDock = {
  alReplay(): void;
  alScript(): void;
  alCerrarScript(): void;
  alCaptura(): void;
  alCoach(): void;
  alDiario(): void;
  alEnviar(orden: OrdenMercado): Promise<ResultadoOrden>;
  contexto(): ContextoDock;
  aviso(mensaje: string): void;
};
```

### `crearDock(dep: Dep): DockApi` (orchestrator.ts)

Función de montaje del dock. Conecta la vista con el contexto global:

- Escucha `vista:changed`, `dataset:changed`, `precio:changed` del bus global
- Emite `precio:changed` al cargar y en cada paso de replay
- Conecta `alReplay` con `dep().chart.replayDesdeVisible()`
- Conecta `alEnviar` con `dep().chart.colocarOrden(orden)`

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/app/ports.ts` | Tipos `OrdenMercado`, `ResultadoOrden`, `ContextoDock`, `VistaDock`, `DockApi` |
| `src/features/dock/riesgo.ts` | Cálculo puro de lote y riesgo |
| `src/coach/captura.ts` | Detección de dibujos y `idDe()` para payloads |
| `src/features/chart/orchestrator.ts` | `replayDesdeVisible()`, `colocarOrden()`, eventos `precio:changed` |
| `src/shared/entitlement.ts` | Permisos `replay`, `coachVisible` |
| `src/data/db.ts` | IndexedDB (`meta 'capital'`) en el diario: fuente única del capital, compartida con el ticket y con el saldo del papel |
| `src/i18n/t.ts` | Traducciones i18n (`dock.*`, `trade.*`) |

## Puntos de Integración

- **Con Chart**: El dock es la UI; el chart maneja el replay, las órdenes y la P&L. El dock llama a `chart.replayDesdeVisible()` y `chart.colocarOrden()`.
- **Con Coach**: Al abrir el coach, el dock cierra automáticamente el panel de operaciones (`cerrarOperacion()`).
- **Con Diario**: Las operaciones cerradas van al diario a través de `PaperExecutionAdapter.fill` events.
- **Con Script**: Igual que coach, el dock cierra el panel de trading al abrir el script.
- **Persistencia**: La posición (borde + ratio) se guarda en `localStorage` con clave `klinario:dock:pos`. El **capital vive solo en el diario** (IndexedDB, meta `capital`): el ticket lo lee del diario al abrir y, al editarlo, lo fija ahí vía `alFijarCapital`; el diario emite `capital:changed` y el papel ajusta su saldo con el delta. No hay copia local en el ticket.

## Ejemplos de Uso

### Montaje del dock (en el composition root):

```typescript
import { crearDock } from './features/dock/orchestrator';

// En la función que crea el contexto:
return {
  // ... otros APIs
  dock: crearDock(dep),
};
```

### Lógica de riesgo (usando `riesgo.ts`):

```typescript
import { riesgoPorLote, lotesDesdeRiesgo, redondearLotes } from './dock/riesgo';

const datos: DatosRiesgo = { entry: 1.6000, stop: 1.5980, contractSize: 100000, conversion: 1 };
const riesgo = riesgoPorLote(datos);       // => 200 (ejemplo)
const lotes = redondearLotes(lotesDesdeRiesgo(10, datos)); // => 0.05 lotes para riesgo de $10
```

### Mover la barra al borde inferior:

La barra tiene un grip (icono de arrastre) en el lado izquierdo. Al hacer clic y arrastrar, se puede mover a:
- `top` - arriba del gráfico
- `bottom` - abajo del gráfico (predeterminado)
- `left` - en el lado izquierdo
- `right` - en el lado derecho

El borde y ratio se guardan en `localStorage` y se restauran al recargar.

## Límites y Conoces

- **La barra cierra el panel de trading** automáticamente al abrir Coach, Script o Captura
- **Las órdenes solo se envían** cuando el panel tiene datos válidos (symbol, price > 0, lots > 0, sl > 0 y tp > 0)
- **El replay se detiene** si se hace clic accidental sobre una vela durante replay (bloqueado `replaySeekToBar`, pero `replaySeek` libre para scrubber manual)
- **El dock se desactiva** cuando no hay dataset cargado o cuando el usuario no tiene permiso `replay`
- **El arrastre** solo funciona sobre el grip (botón con 4 barras `<svg>`), no sobre todo el área de la barra
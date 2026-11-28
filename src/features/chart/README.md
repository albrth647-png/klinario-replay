# `features/chart` — gráfico, replay y captura

> Estado: **implementado** (Fase 3, slice 2). Origen: `createChart`, replay y la conexión de
> dibujos de `main.ts` + `src/coach/captura.ts`.

## Propósito

Poseer el ciclo de vida del widget de `@tradecanvas/chart`: crearlo, cargar datos,
replay, captura de dibujos y destruirlo sin fugas.

## Responsabilidades

- `ChartPort` (en `app/ports.ts`): `load(dataset)`, `destroy()`, `replayFrom(bar)`,
  `getData()`, `placeOrderIntent()`, `closePositionIntent()`.
- `orchestrator.ts`: crear el widget, cargar barras, conectar ejecución y captura,
  reaccionar a `dataset:changed`/`active:changed`/`instrument:changed`.
- `captura.ts`: dibujos del coach (`conectarDibujos`), persistencia y `meta.coach`.
- `view.ts`: contenedor, estados vacíos y controles del chart.

## API pública (`index.ts`)

- `crearChart(contenedor, dataset, spec)` → `{ port, destroy }`
- `cargarDataset(symbol)` → comando de swap atómico
- `replayDesde(bar)`

## Eventos

- Consume: `dataset:changed`, `active:changed`, `instrument:changed`.
- Emite: `chart:ready`, `trade:closed` (para journal), `drawings:changed`.

## Reglas

- Un solo widget vivo: crear el nuevo, cargar, y **después** `widget.destroy()` del anterior.
- Limpieza idempotente: `captura.desconectar()` → `disconnectExecution()` → `destroy()`.
- Si la carga falla, se conserva el chart anterior.
- Nada de `location.reload()`.

## Pruebas

- `tests/chart-*.test.ts` con `ChartPort` falso: 3 cambios de dataset seguidos, fallo a
  mitad de carga, destroy una sola vez, dibujos recargados por dataset.
- `verificar.py`: canvas único, `__fxr.chart.getData()` correcto, sin errores de consola.

## Criterio de aceptación

Cero reloads por cambio de dataset, cero canvas/listeners duplicados, dibujos del coach
presentes tras cada swap.

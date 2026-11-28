# `features/chart` — gráfico, replay y captura

> Estado: **implementado** (Fases 3 y 4, slice 2). Origen: `createChart`, replay y la conexión de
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

- Consume: `instrument:changed` (rehace el widget con la ficha nueva).
- Emite: `dataset:changed` y `active:changed` al completar una carga/activación.
- No consume `dataset:changed`/`active:changed`: es su productor, no su oyente.

## Reglas

- Un solo widget vivo: toda la preparación falible (velas, ficha) ocurre **antes** de
  desmontar; si falla, el chart anterior sigue intacto y se devuelve `false`.
- Limpieza idempotente: `captura.desconectar()` → `disconnectExecution()` → `destroy()`.
- `activar(symbol)` es el comando atómico: carga, fija `meta.active` y emite los hechos.
- `limpiar()` deja el estado vacío real; `recargar()` rehace el dataset actual.
- Nada de `location.reload()` (lo vigila `tests/sin-recargas.test.ts`).

## Pruebas

- `verificar.py` §9: tres cambios de activo seguidos con marca de ventana viva (sin
  recarga), número de canvas estable y sesión rehecha en caliente.
- `tests/sin-recargas.test.ts`: guarda estática; solo el service worker puede recargar.
- Pendiente (Fase 5): `tests/chart-*.test.ts` con `ChartPort` falso para el fallo a mitad
  de carga y el doble destroy.

## Criterio de aceptación

Cero reloads por cambio de dataset, cero canvas/listeners duplicados, dibujos del coach
presentes tras cada swap.

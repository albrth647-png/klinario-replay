# `features/library` — biblioteca de activos

> Estado: **implementado** (Fase 3, slice 3). Origen: `renderLibrary`, importación,
> exportación y borrado de `main.ts`.

## Propósito

Gestionar la lista de activos guardados: ver, importar, exportar, borrar y cambiar el
activo. No posee el chart: pide el cambio y el orquestador lo aplica.

## Responsabilidades

- `model.ts`: agrupación, orden, filtros y validación de nombres de activos.
- `orchestrator.ts`: importar archivos, exportar, borrar uno o todos, elegir activo.
- `view.ts`: lista, progreso de importación, diálogos de confirmación.

## API pública (`index.ts`)

- `listarActivos()`
- `importar(files)` (delega en `features/sources`)
- `exportar(symbol)`
- `borrar(symbol)` / `borrarTodo()`
- `activar(symbol)` → emite `active:changed` a través del orquestador

## Eventos

- Consume: `license:changed` (puerta de descarga).
- Emite: `data:cleared` al borrar todos los activos. Los hechos de carga
  (`dataset:changed`, `active:changed`) los emite el gráfico, que es quien carga.

## Reglas

- Nunca recarga la página: el cambio de activo es un comando del orquestador.
- El gating de descarga/exportación sale de `license/model`, no de un `if` local.
- No conoce el chart ni el journal.

## Pruebas

- `tests/library-*.test.ts`: lista vacía, borrar el activo, borrar el último, permisos,
  exportación bloqueada, nombre con HTML malicioso.
- E2E: importar y cambiar de activo sin reload.

## Criterio de aceptación

Ni `main.ts` ni esta feature llaman a `location.reload()`; el activo cambia con swap atómico
y la lista refleja el estado real.

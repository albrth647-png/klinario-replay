# `features/sources` — fuentes de datos y descargas

> Estado: **implementado** (Fase 3, slice 4). Origen: descargas, MT5, progreso y cancelación
> de `main.ts`, apoyado en `src/data/sources/*`.

## Propósito

Traer datos externos (archivos, Binance, FX Absolute, bridge MT5) y convertirlos en
datasets del store, con progreso y cancelación. No pinta la biblioteca ni toca el chart.

## Responsabilidades

- `SourcePort` (en `app/ports.ts`): `descargar(spec, onProgress, signal)`,
  `importarArchivos(files)`, `cancelar()`.
- `model.ts`: validación y normalización del resultado de cada fuente.
- `orchestrator.ts`: ejecutar la descarga, progreso, cancelación y alta del dataset.
- `view.ts`: panel de fuentes y barra de progreso.

## API pública (`index.ts`)

- `descargar(spec, { onProgress, signal })`
- `importarArchivos(files)`
- `cancelar()`

## Eventos

- Consume: `license:changed` (permiso de descarga).
- Emite: ninguno; al terminar llama a `chart.activar`, que publica `dataset:changed`.

## Reglas

- Toda petición de red respeta `AbortSignal`; cancelar no deja datasets a medias.
- Los adaptadores de red siguen excluidos de cobertura; su lógica (normalización,
  progreso, errores) vive en `model.ts` y sí se prueba.
- No conoce features; habla con `data/*`.

## Pruebas

- `tests/sources-*.test.ts`: progreso, cancelación, archivo corrupto, fuente caída.
- E2E: descarga/importación con la red simulada y sin errores de CSP.

## Criterio de aceptación

Ninguna descarga bloquea la UI; cancelar deja el estado anterior intacto; la CSP permite
los orígenes reales.

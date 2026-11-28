# `src/app` — núcleo de orquestación

> Estado: **implementado** (Fases 2 y 3). Contiene el núcleo (`state`, `bus`, `dom`,
> `events`, `ports`), la API de test y el composition root. `journal.ts` ya vive en
> `features/journal`; aquí no se añade lógica de negocio ni DOM de una pantalla.

## Propósito

Ser el *composition root* de la app: crear las dependencias una sola vez, conectarlas y
arrancar. No contiene reglas de negocio ni DOM específico de una pantalla.

## Responsabilidades

- `state.ts`: estado inmutable de la app y suscripciones.
- `bus.ts`: bus tipado; handlers síncronos, errores capturados y aislados.
- `dom.ts`: caché de nodos y helpers seguros (`textContent`, `escapeHtml`).
- `events.ts`: hechos del sistema (`dataset:changed`, `active:changed`,
  `instrument:changed`, `data:cleared`, `license:changed`).
- `ports.ts`: contratos que implementan `data`, `chart`, `license` y `sources`.
- `orchestrator.ts`: orden de arranque y cableado.
- `test-api.ts`: `window.__fxr` con `{ widget, chart, paper, bars, store }`, activo con
  `?e2e=1` o `DEV`. **Nunca** solo con `DEV`: `verificar.py` corre sobre preview de producción.

## No hace

- No calcula P&L, estadísticas ni geometría.
- No pinta pantallas completas.
- No importa `features/*` directamente: recibe sus factories.

## Orden de arranque

1. Crear/arrancar el widget del chart con el dataset activo.
2. `license.refresh()` (entitlement + repintado de gates).
3. `conectarCapturaDibujos()`.

Los nombres concretos se confirman contra `@tradecanvas/chart@2.17.1`; **no existe**
`chart.start()`.

## Dependencias

- Permitido: `shared`, `data`, `license/model`, `coach`, `features/*/index.ts`.
- Prohibido: que `data`, `license` o `coach` importen `app`.

## Pruebas

- Unitarias de `state`, `bus`, `dom` y de los contratos de `ports` (dobles en memoria).
- El orquestador se prueba con puertos falsos: orden de arranque, errores de un puerto que
  no tumban el resto, limpieza idempotente.
- Objetivo: 90 % en `model`/`orchestrator`; 85 % global.

## Criterio de aceptación

`main.ts` llama solo a `createApp()`; `npm run check` y `verificar.py` verdes; el
comportamiento observable es idéntico al baseline.

# `src/shared` — utilidades puras

> Estado: **previsto** (Fase 2 y 1a/1b). Nada de este directorio debe tocar DOM, IndexedDB
> ni red.

## Propósito

Guardar la lógica pequeña y transversal que hoy está mezclada en `main.ts`, para poder
probarla sin navegador.

## Responsabilidades previstas

- `pnl.ts`: `computeTradePnl({ pnl, fees?, risk?, fxRate? })` → `{ net, fees, risk, r, rate }`
  **todo en divisa de cuenta**. Es la única fuente de verdad del P&L (Fase 1a).
  Las operaciones se guardan en divisa del instrumento; la conversión ocurre al
  mostrar y al agregar. `rate` se reutiliza para MFE/MAE, que se guardan en la
  misma unidad que el P&L.
- `html.ts`: `escapeHtml` puro para los 25 `innerHTML` (Fase 1b).
- `numbers.ts`: redondeo, formateo y comparaciones numéricas estables.
- `tiempo.ts`: fechas y zonas horarias sin `Date.now()` implícito en lógica de negocio.

## Reglas

- Sin imports desde `features`, `app`, `data`, `license` ni `coach`.
- Sin estado global mutable.
- Sin `Math.random`; si hace falta azar, se inyecta un PRNG.
- Cada función con su test unitario; apuntar a 100 % en este directorio.

## Pruebas

- `tests/shared-*.test.ts`, entorno `node`.
- Casos obligatorios de P&L: multiplicador, USD→EUR, costes, `fxRate` ausente, sin spec.

## Criterio de aceptación

`renderJournal`, el R y MFE/MAE usan `computeTradePnl`; los 25 `innerHTML` usan
`escapeHtml`; los tests de `shared` cubren el 100 % de las ramas.

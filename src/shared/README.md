# `src/shared` — utilidades puras

> Estado: **en uso** (Fase 1a/1b hechas; `numbers.ts` y `tiempo.ts` siguen previstos para
> fases posteriores). Nada de este directorio debe tocar DOM, IndexedDB ni red.

## Propósito

Guardar la lógica pequeña y transversal que hoy está mezclada en `main.ts`, para poder
probarla sin navegador.

## Responsabilidades previstas

- `pnl.ts`: `computeTradePnl({ pnl, fees?, risk?, fxRate? })` → `{ net, fees, risk, r, rate }`
  **todo en divisa de cuenta**. Es la única fuente de verdad del P&L (Fase 1a).
  Las operaciones se guardan en divisa del instrumento; la conversión ocurre al
  mostrar y al agregar. `rate` se reutiliza para MFE/MAE, que se guardan en la
  misma unidad que el P&L.
- `html.ts`: `escapeHtml` (texto y atributos) para cada `innerHTML` que interpola un dato
  externo: símbolo importado, nombre remoto de descarga, campos del puente MT5, moneda.
  Las cadenas de `t()` se consideran de confianza; lo que se interpola **dentro** de ellas
  sí se escapa.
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

`renderJournal`, el R y MFE/MAE usan `computeTradePnl`; todo `innerHTML` que interpola
un dato externo usa `escapeHtml`, y `tests/xss-guard.test.ts` fija cada sumidero para que
no vuelva a colarse en crudo; los tests de `shared` cubren el 100 % de las ramas.

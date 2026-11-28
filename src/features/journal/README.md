# `features/journal` — diario y estadísticas

> Estado: **implementado** (Fase 3, slice 1). Origen: `src/app/journal.ts` +
> `renderJournal`/`onFill` de `main.ts`.

## Propósito

Todo lo que ocurre entre una operación cerrada y lo que el usuario ve en el diario:
cálculo, agregación y pintado de la tabla.

## Responsabilidades

- `model.ts`: `computeStats` (equity, drawdown, racha, profit factor, R medio), P&L por
  operación vía `shared/pnl`, formateadores (`formatPrice`, `formatSigned`, `formatMoney`,
  `formatDate`).
- `orchestrator.ts`: alta de una operación cerrada, refresco del badge y repintado.
- `view.ts`: tabla del diario, tarjetas de stats y edición de capital.

## API pública (`index.ts`)

- `computeStats(trades, capital)` → `Stats`
- `registrarOperacion(trade)` → comando que persiste y emite `journal:changed`
- `renderJournal()` → pintado con datos actuales

## Eventos

- Consume: `license:changed` (repinta exportación y panel del coach).
- Emite: `instrument:changed` al guardar una sesión nueva, y `journal:changed` al
  cambiar el número de operaciones.
- No consume `dataset:changed`: el gráfico le avisa por su API (`usarFicha`).

## Reglas

- Ninguna cifra mostrada se calcula con `t.pnl` en bruto: se usa `computeTradePnl`.
- No conoce el chart ni la biblioteca.
- No importa otras features.

## Pruebas

- `tests/journal-*.test.ts`: stats (ya existen en `stats.test.ts`/`format.test.ts`),
  P&L con multiplicador y divisa, render con símbolo malicioso, capital 0.
- Objetivo 90 % en `model.ts`.

## Criterio de aceptación

`main.ts` no calcula ni pinta nada del diario; stats y filas coinciden en unidades;
`verificar.py` sigue viendo la operación de prueba.

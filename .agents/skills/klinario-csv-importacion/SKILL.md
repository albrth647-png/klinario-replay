---
name: klinario-csv-importacion
description: Importación de históricos en Klinario Replay (CSV y CSV.GZ, formatos MT5, TradingView, Binance y genérico). Úsala al tocar el parser, la detección de formato/zona, el almacenamiento en columnas o los chequeos de calidad de datos.
license: Propietario (Klinario Replay)
metadata:
  proyecto: klinario-replay
  modulos: src/data/csv.ts, src/data/parse.worker.ts, src/data/db.ts
---

# Importación CSV de Klinario Replay

## Contrato de salida del parser

```ts
type Parsed = {
  symbol: string;
  timeframe: string;
  count: number;
  from: number;   // epoch
  to: number;     // epoch
  columns: Columns; // Float64Array[]: time, open, high, low, close, volume
  quality: Quality;
  meta: CsvMeta;
};
```

- `Columns` usa **Float64Array**, no objetos `Bar`: 1 millón de velas en IndexedDB sin inflar el almacenamiento. `Bar` existe para código de consumo puntual.
- `Quality` = `{ gaps, duplicates, invalid, outOfOrder, skipped }`. `gaps` solo aplica a series intradía.
- `CsvMeta` = `{ delimiter, hasHeader, source, timezone }`. `source` ∈ MT5, TradingView, Binance, genérico. Sin zona declarada se interpreta **UTC**.

## Detección y nombres

- `symbolFromName()` quita `.csv`, `.txt`, `.tsv` y `.gz` (los históricos suelen venir comprimidos), recorta el sufijo de temporalidad con `TF_SUFFIX` y normaliza `_`/`-` a espacios.
- `TF_SUFFIX` reconoce `M1..M6, M10, M12, M15, M20, M30, H1..H12, D1, W1`.
- Fechas admitidas: epoch, ISO y `dd.mm.aaaa`.

## Reglas

- El parseo corre en `src/data/parse.worker.ts` (Web Worker): no lo importes desde el hilo principal ni le añadas DOM.
- El worker está excluido de coverage a propósito; la lógica que debe probarse vive en `csv.ts`/`aggregate.ts` y se cubre desde `tests/`.
- No cambies el formato de `Parsed` sin actualizar los cuatro chequeos de `tools/verificar.py` (conteo en 17 temporalidades, máx/mín global, P&L, detección de formato/zona/calidad).
- Los CSV del usuario **nunca** se versionan ni se suben a ningún sitio: la app es 100 % local.

## Verificación

```bash
npx vitest run tests/<test-de-importacion>.test.ts
npm run build && python3 -m http.server 4187 --directory dist &
python3 tools/verificar.py --url http://127.0.0.1:4187
```

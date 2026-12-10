# Módulo Data Sources (Fuentes de Datos de Mercado)

## Descripción General

El sub-módulo **sources** (dentro de `src/data/`) provee las fuentes de datos de mercado: descarga de datos históricos desde Binance, FX Absolute, MT5 y otros. Incluye un catálogo de fuentes, un store M1 (IndexedDB) y un data feed para carga automática. Es consumido por `src/features/sources/` que expone la UI de importación.

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `types.ts` | Tipos base (`Bar`, `BarRequest`, `MarketDataSource`, `SourceCapabilities`, `SourceId`, `LicenseInfo`, `FakeDataSource`) |
| `binance.ts` | Fuente Binance (`BinanceDataSource`, `BinanceError`) |
| `binance-zip.ts` | Descarga de zips mensuales (`downloadMonthlyZip`, `downloadRange`, `buildZipUrl`, `buildChecksumUrl`) |
| `fxabsolute.ts` | Fuente FX Absolute (`fetchManifest`, `downloadInstrument`, `parseBinary`, `filterByTime`, `getBars`, `isValidSymbol`, `FXABSOLUTE_INSTRUMENTS`, `FXABSOLUTE_NAMES`) |
| `fxabsolute-source.ts` | Wrapper de fuente FX Absolute (`FxAbsoluteDataSource`) |
| `mt5.ts` | Fuente MT5 (`Mt5DataSource`, `Mt5BridgeConfig`) |
| `download.ts` | Descarga genérica de datasets (`downloadDataset`, `DEFAULT_DAYS`, `DownloadOptions`, `DownloadOutcome`) |
| `feed.ts` | Data feed para carga automática (`DataFeed`, `EnsureCoverageRequest`, `FeedResult`) |
| `m1store.ts` | Store M1 en IndexedDB (`M1Store`, `IndexedDbM1Store`, `mergeMonth`, `monthKeyFromTime`, etc.) |
| `registry.ts` | Catálogo de fuentes (`createCatalog`, `getCatalog`, `setCatalog`, `SourceCatalog`) |
| `index.ts` | Re-exports de la superficie pública |

## Exports Principales (index.ts)

```typescript
// Tipos
export type { Bar, BarRequest, LicenseInfo, SourceCapabilities, SourceId, MarketDataSource } from './types';
export type { ZipDownloadResult } from './binance-zip';
export type { FxAbsoluteManifest, FxAbsoluteSymbol } from './fxabsolute';
export type { SourceCatalog } from './registry';
export type { MonthKey, MonthBlock, CoverageIndex, M1StoreLike } from './m1store';
export type { EnsureCoverageRequest, FeedResult } from './feed';
export type { DownloadOptions, DownloadOutcome } from './download';
export type { Mt5BridgeConfig } from './mt5';

// Clases y funciones
export { FakeDataSource } from './types';
export { BinanceDataSource, BinanceError } from './binance';
export { FxAbsoluteDataSource } from './fxabsolute-source';
export { Mt5DataSource } from './mt5';
export { downloadMonthlyZip, downloadRange, buildZipUrl, buildChecksumUrl } from './binance-zip';
export { fetchManifest, downloadInstrument, parseBinary, filterByTime, getBars, isValidSymbol, buildBinaryUrl, FXABSOLUTE_INSTRUMENTS, FXABSOLUTE_NAMES } from './fxabsolute';
export { createCatalog, getCatalog, setCatalog } from './registry';
export { M1Store, IndexedDbM1Store, mergeMonth, monthKeyFromTime, monthStartFromKey, monthEndFromKey } from './m1store';
export { DataFeed } from './feed';
export { downloadDataset, DEFAULT_DAYS } from './download';
```

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/data/db` | IndexedDB para persistir datasets descargados |
| `src/shared/timeframe` | `TF_MINUTES`, `ALL_TIMEFRAMES` para validar temporalidades |
| `src/features/sources/` | UI de importación que consume estas fuentes |

## Puntos de Integración

- **Con Features/Sources**: `src/features/sources/` usa estas fuentes para importar CSV y descargar datos
- **Con Data/DB**: los datasets descargados se persisten en IndexedDB
- **Con Chart**: los datos descargados se cargan en el gráfico

## Límites y Conoces

- **No hay datos sintéticos**: si una fuente falla, se conserva el estado anterior
- **Toda petición de red respeta `AbortSignal`**: cancelar no deja datasets a medias
- **El catálogo de fuentes es configurable**: `createCatalog` / `setCatalog` permiten cambiar las fuentes disponibles
- **El store M1 es por mes**: los datos se organizan en bloques mensuales para eficiencia
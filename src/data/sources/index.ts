export type { Bar, BarRequest, LicenseInfo, SourceCapabilities, SourceId, MarketDataSource } from './types';
export { FakeDataSource } from './types';
export { BinanceDataSource, BinanceError } from './binance';
export { FxAbsoluteDataSource } from './fxabsolute-source';
export { Mt5DataSource } from './mt5';
export type { Mt5BridgeConfig } from './mt5';
export { downloadMonthlyZip, downloadRange, buildZipUrl, buildChecksumUrl } from './binance-zip';
export type { ZipDownloadResult } from './binance-zip';
export {
  fetchManifest,
  downloadInstrument,
  parseBinary,
  filterByTime,
  getBars,
  isValidSymbol,
  buildBinaryUrl,
  FXABSOLUTE_INSTRUMENTS,
  FXABSOLUTE_NAMES,
} from './fxabsolute';
export type { FxAbsoluteManifest, FxAbsoluteSymbol } from './fxabsolute';
export { createCatalog, getCatalog, setCatalog } from './registry';
export type { SourceCatalog } from './registry';
export { M1Store, monthKeyFromTime, monthStartFromKey, monthEndFromKey } from './m1store';
export type { MonthKey, MonthBlock, CoverageIndex } from './m1store';
export { DataFeed } from './feed';
export type { EnsureCoverageRequest, FeedResult } from './feed';
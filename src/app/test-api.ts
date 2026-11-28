/**
 * API que usa `tools/verificar.py` para pilotar el chart.
 *
 * No se publica en producción: solo con `?e2e=1` o en desarrollo. El objeto
 * expone getters, así que siempre lee el estado vivo y no una copia vieja.
 */

export type TestApi = {
  readonly widget: unknown;
  readonly chart: unknown;
  readonly paper: unknown;
  readonly bars: readonly unknown[];
  readonly store: unknown;
};

export function testApiHabilitada(search: string, dev: boolean): boolean {
  if (dev) return true;
  return new URLSearchParams(search).get('e2e') === '1';
}

export function crearTestApi(leer: () => TestApi): TestApi {
  return {
    get widget() {
      return leer().widget;
    },
    get chart() {
      return leer().chart;
    },
    get paper() {
      return leer().paper;
    },
    get bars() {
      return leer().bars;
    },
    get store() {
      return leer().store;
    },
  };
}

type Opciones = {
  search?: string;
  dev?: boolean;
  objetivo?: Record<string, unknown>;
};

export function instalarTestApi(leer: () => TestApi, opciones: Opciones = {}): void {
  const search = opciones.search ?? (typeof location === 'undefined' ? '' : location.search);
  const dev = opciones.dev ?? Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
  if (!testApiHabilitada(search, dev)) return;
  const objetivo = opciones.objetivo ?? (globalThis as unknown as Record<string, unknown>);
  objetivo.__fxr = crearTestApi(leer);
}

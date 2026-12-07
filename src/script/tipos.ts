/**
 * Tipos del sistema de script.
 *
 * Es el contrato de 8 campos que ya usa `mt5-adversario/motor-reglas/reglas.json`:
 * contexto, disparador, direccion, entrada, stop, objetivo, caducidad y vetos. Todo se
 * evalúa sobre velas **cerradas** y `entrada` es siempre la apertura de la vela siguiente.
 *
 * Nada que no esté aquí está firmado ni se evalúa: un campo fuera del contrato se
 * rechaza en la validación, no se ignora en silencio.
 */

import type { Bar } from '../data/csv';

export type { Bar };

/** Lado de la operación. */
export type DireccionScript = 'long' | 'short';

/**
 * Capas de «cuándo NO entrar» del contrato.
 *
 * `spread` se acepta porque el formato del motor lo tiene, pero no bloquea
 * nunca: los CSV no traen spread por barra y el coste va en `config`.
 */
export type VetoScript =
  | { tipo: 'rango_atr'; mult: number }
  | { tipo: 'hora'; desde: number; hasta: number }
  | { tipo: 'spread' };

/** Una regla del contrato de 8 campos, más los extras que no son del contrato. */
export type ReglaScript = {
  id: string;
  descripcion?: string;
  /** Temporalidad en la que se evalúan el disparador y las salidas. */
  tf_disparo: string;
  /** Temporalidad del filtro de régimen; `null` = sin contexto. */
  tf_contexto: string | null;
  /** Filtro de régimen; `null` = sin contexto. */
  contexto: string | null;
  disparador: string;
  direccion: DireccionScript;
  /** Siempre la apertura de la vela siguiente al cierre del disparador. */
  entrada: 'next_open';
  stop: string;
  objetivo: string;
  /** Velas máximas en posición; si no toca nada, se sale a mercado. */
  caducidad: number;
  /** Velas mínimas entre dos entradas de la misma regla. */
  dedupe_velas?: number;
  vetos?: readonly VetoScript[];
};

/**
 * Coste por operación como fracción del precio.
 *
 * Es una hipótesis conservadora: los CSV M1 no traen spread por barra. Cuando exista el
 * spread real del bróker, se sustituye aquí y el resultado cambia con él.
 */
export type ConfigScript = {
  spread_frac: number;
  slippage_frac: number;
};

/** Archivo completo: el mismo formato de `motor-reglas/reglas.json`. */
export type Script = {
  config: ConfigScript;
  reglas: readonly ReglaScript[];
};

export type MotivoSalidaScript = 'stop' | 'objetivo' | 'caducidad';

/**
 * Una operación del script.
 *
 * `riesgo` va en unidades de precio; `rBruto` y `r` son el resultado en R, y `r` ya
 * lleva el coste descontado. `entradaBar`/`salidaBar` son índices de barra, no tiempos.
 */
export type TradeScript = {
  regla: string;
  direccion: DireccionScript;
  entradaBar: number;
  salidaBar: number;
  entrada: number;
  salida: number;
  stop: number;
  objetivo: number;
  riesgo: number;
  coste: number;
  rBruto: number;
  r: number;
  motivo: MotivoSalidaScript;
};

/** Resultado de una regla. Las métricas se piden a `coach/metricas`. */
export type ResultadoScript = {
  regla: string;
  trades: readonly TradeScript[];
};

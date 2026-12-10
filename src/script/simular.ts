/**
 * Simulador del script: evalúa reglas sobre velas cerradas.
 *
 * Replica la semántica de `mt5-adversario/motor-reglas/motor.mjs`: entrada en la
 * apertura siguiente, stop antes que objetivo, caducidad inclusiva
 * (`iEnt..iEnt+caducidad`), dedupe con defecto 1, veto de hora en UTC y veto de
 * rango con `>= mult × atr14`.
 *
 * El contexto se evalúa sobre las mismas velas cuando no hay `tf_contexto` (o es
 * la misma temporalidad). Un contexto en otra temporalidad exige un remuestreo
 * que v1 no hace: la regla se **descarta** con su motivo, no se simula a ciegas.
 */

import type { Bar } from '../data/csv';

import { evaluarConCache } from './expresiones';
import { indicadoresDe, identificadoresDe } from './expresiones';
import { atr, ema, sma } from './indicadores';
import type { ConfigScript, MotivoSalidaScript, ReglaScript, ResultadoScript, Script, TradeScript } from './tipos';

export type ResumenScript = {
  operaciones: number;
  aciertos: number;
  /** R medio por operación. */
  expectancy: number;
  profitFactor: number | null;
};

/** Una regla que no se puede simular tal cual, con el motivo. */
export type DescartadaScript = { id: string; motivo: string };

export type Simulacion = {
  resultados: ResultadoScript[];
  descartadas: DescartadaScript[];
};

type Series = Record<string, number[]>;

/** Rango y cuerpo de una vela, como los nombra el contrato. */
function entorno(bars: readonly Bar[], i: number, inds: Series, extra: Record<string, number>) {
  const b = bars[i]!;
  const p = i >= 1 ? bars[i - 1]! : b;
  const p2 = i >= 2 ? bars[i - 2]! : p;
  const p3 = i >= 3 ? bars[i - 3]! : p2;
  const env: Record<string, number> = {
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume,
    range: b.high - b.low,
    body: Math.abs(b.close - b.open),
    prev_open: p.open,
    prev_high: p.high,
    prev_low: p.low,
    prev_close: p.close,
    prev_range: p.high - p.low,
    prev_body: Math.abs(p.close - p.open),
    prev2_open: p2.open,
    prev2_high: p2.high,
    prev2_low: p2.low,
    prev2_close: p2.close,
    prev2_range: p2.high - p2.low,
    prev2_body: Math.abs(p2.close - p2.open),
    prev3_open: p3.open,
    prev3_high: p3.high,
    prev3_low: p3.low,
    prev3_close: p3.close,
    prev3_range: p3.high - p3.low,
    prev3_body: Math.abs(p3.close - p3.open),
    ...extra,
  };
  for (const [nombre, serie] of Object.entries(inds)) env[nombre] = serie[i]!;
  // El motor solo expone la vela anterior de `atr14`, no de cualquier indicador.
  if (inds['atr14']) {
    env['atr14_prev'] = i >= 1 ? inds['atr14']![i - 1]! : Number.NaN;
    env['atr14_prev2'] = i >= 2 ? inds['atr14']![i - 2]! : Number.NaN;
  }
  return env;
}

/** Indicadores que piden las expresiones de una regla, calculados una vez. */
function calcularIndicadores(bars: readonly Bar[], regla: ReglaScript): Series {
  const series: Series = {};
  const expresiones = [regla.contexto, regla.disparador, regla.stop, regla.objetivo];
  for (const expresion of expresiones) {
    if (!expresion) continue;
    for (const { tipo, periodo } of indicadoresDe(expresion)) {
      const nombre = `${tipo}${periodo}`;
      if (series[nombre]) continue;
      const cierres = bars.map((b) => b.close);
      if (tipo === 'ema') series[nombre] = ema(cierres, periodo);
      else if (tipo === 'sma') series[nombre] = sma(cierres, periodo);
      else series[nombre] = atr(bars, periodo);
    }
  }
  return series;
}

/** Nombres que la regla usa pero el entorno no define: valen `NaN`, como en el motor. */
function completar(entorno: Record<string, number>, ids: readonly string[]): Record<string, number> {
  for (const id of ids) if (!(id in entorno)) entorno[id] = Number.NaN;
  return entorno;
}

function horaVetada(regla: ReglaScript, hora: number): boolean {
  for (const veto of regla.vetos ?? []) {
    if (veto.tipo !== 'hora') continue;
    const dentro =
      veto.desde < veto.hasta
        ? hora >= veto.desde && hora < veto.hasta
        : hora >= veto.desde || hora < veto.hasta;
    if (dentro) return true;
  }
  return false;
}

function rangoVetado(regla: ReglaScript, env: Record<string, number>): boolean {
  for (const veto of regla.vetos ?? []) {
    if (veto.tipo !== 'rango_atr') continue;
    const atr14 = env['atr14'] ?? Number.NaN;
    if (env['range']! >= veto.mult * atr14) return true;
  }
  return false;
}

function simularRegla(bars: readonly Bar[], regla: ReglaScript, cfg: ConfigScript): TradeScript[] {
  if (regla.entrada !== 'next_open') {
    throw new Error(`entrada «${regla.entrada}» no soportada: el contrato solo usa next_open`);
  }

  const inds = calcularIndicadores(bars, regla);
  const ids = [
    ...new Set(
      [regla.contexto, regla.disparador, regla.stop, regla.objetivo]
        .filter((expresion): expresion is string => Boolean(expresion))
        .flatMap((expresion) => identificadoresDe(expresion)),
    ),
  ];
  const dedupe = regla.dedupe_velas || 1;
  const caducidad = regla.caducidad || 1;
  const trades: TradeScript[] = [];
  let ultimo = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < bars.length; i++) {
    const base = completar(entorno(bars, i, inds, {}), ids);
    const hora = new Date(bars[i]!.time).getUTCHours();
    if (horaVetada(regla, hora) || rangoVetado(regla, base)) continue;

    let dispara: number;
    try {
      dispara = evaluarConCache(regla.disparador, base);
    } catch {
      continue;
    }
    if (!dispara) continue;

    if (regla.contexto) {
      let contexto: number;
      try {
        contexto = evaluarConCache(regla.contexto, base);
      } catch {
        continue;
      }
      if (!contexto) continue;
    }

    if (i - ultimo < dedupe) continue;
    ultimo = i;

    // La entrada es la apertura siguiente; en la última vela no existe.
    const entrada = bars[i + 1]?.open ?? Number.NaN;
    let stop: number;
    let objetivo: number;
    try {
      stop = evaluarConCache(regla.stop, { ...base, entrada });
      objetivo = evaluarConCache(regla.objetivo, { ...base, entrada, stop });
    } catch {
      continue;
    }
    if (!Number.isFinite(stop) || !Number.isFinite(objetivo) || !Number.isFinite(entrada)) continue;

    const riesgo =
      regla.direccion === 'long' ? entrada - stop : stop - entrada;
    if (!(riesgo > 0)) continue;

    const inicio = i + 1;
    if (inicio >= bars.length) continue;
    const fin = Math.min(inicio + caducidad, bars.length - 1);
    const coste = entrada * (cfg.spread_frac + cfg.slippage_frac);

    let salida: number | null = null;
    let motivo: MotivoSalidaScript = 'caducidad';
    for (let j = inicio; j <= fin; j++) {
      const barra = bars[j]!;
      if (regla.direccion === 'long') {
        if (barra.low <= stop) {
          salida = stop;
          motivo = 'stop';
          break;
        }
        if (barra.high >= objetivo) {
          salida = objetivo;
          motivo = 'objetivo';
          break;
        }
      } else {
        if (barra.high >= stop) {
          salida = stop;
          motivo = 'stop';
          break;
        }
        if (barra.low <= objetivo) {
          salida = objetivo;
          motivo = 'objetivo';
          break;
        }
      }
    }
    if (salida === null) {
      salida = bars[fin]!.close;
      motivo = 'caducidad';
    }

    const bruto = regla.direccion === 'long' ? salida - entrada : entrada - salida;
    const rBruto = bruto / riesgo;
    trades.push({
      regla: regla.id,
      direccion: regla.direccion,
      entradaBar: inicio,
      salidaBar: fin,
      entrada,
      salida,
      stop,
      objetivo,
      riesgo,
      coste,
      rBruto,
      r: (bruto - coste) / riesgo,
      motivo,
    });
  }
  return trades;
}

/** Simula todas las reglas del script sobre las velas cargadas. */
export function simular(bars: readonly Bar[], script: Script): Simulacion {
  const resultados: ResultadoScript[] = [];
  const descartadas: DescartadaScript[] = [];

  for (const regla of script.reglas) {
    if (regla.tf_contexto && regla.tf_contexto !== regla.tf_disparo) {
      descartadas.push({
        id: regla.id,
        motivo: `contexto en ${regla.tf_contexto} (v1 solo igual temporalidad)`,
      });
      continue;
    }
    resultados.push({ regla: regla.id, trades: simularRegla(bars, regla, script.config) });
  }
  return { resultados, descartadas };
}

/** Aciertos, expectancy y profit factor, con la fórmula de `coach/validar.ts`. */
export function resumen(trades: readonly TradeScript[]): ResumenScript {
  if (!trades.length) return { operaciones: 0, aciertos: 0, expectancy: 0, profitFactor: null };

  let suma = 0;
  let ganancia = 0;
  let perdida = 0;
  let aciertos = 0;
  for (const trade of trades) {
    suma += trade.r;
    if (trade.r > 0) {
      ganancia += trade.r;
      aciertos += 1;
    } else if (trade.r < 0) {
      perdida -= trade.r;
    }
  }
  return {
    operaciones: trades.length,
    aciertos,
    expectancy: suma / trades.length,
    profitFactor: perdida > 0 ? ganancia / perdida : null,
  };
}

/**
 * Validación de la intención declarada (§7.6).
 *
 * Cuando el usuario dibuja un `riskReward` o una `arrow`, el coach no infiere
 * una familia: comprueba la regla que el usuario ya dijo. Para `riskReward`
 * mide si el objetivo declarado se alcanzó antes del stop declarado y si el
 * stop real era más estrecho que el dibujado. Para `arrow` solo comprueba que
 * sus operaciones van en la dirección y la zona marcadas.
 *
 * Módulo puro: sin DOM, sin red, sin reloj y sin `Math.random`.
 */

import type { Bar } from '../data/csv';
import { CONFIG, atrSerie, mapearBarra } from './geometria';
import type { Geometria } from './tipos';

/** Distancia a la entrada declarada que cuenta como «esa entrada», en ATR. */
const TOLERANCIA_ATR = 0.5;
const MINIMO_OPERACIONES = 5;

export type OperacionIntencion = {
  /** Instante de entrada, como el `openedAt` del diario. */
  entrada: number;
  precioEntrada: number;
  direccion: 'larga' | 'corta';
  /** Stop real de la operación, si el diario lo tiene. */
  stop?: number;
  pnl?: number;
};

export type MotivoIntencion =
  | 'pocas_operaciones'
  | 'sin_intencion'
  | 'objetivo_no_alcanzado'
  | 'stop_antes_del_objetivo';

export type ResultadoIntencion = {
  clase: 'riesgoBeneficio' | 'flecha' | 'ninguna';
  estado: 'valida' | 'no_concluyente' | 'descartada';
  operaciones: number;
  coincidentes: number;
  objetivoAlcanzado: number;
  stopAntes: number;
  stopRealMasEstrecho: number;
  mfeMedioATR: number | null;
  motivos: MotivoIntencion[];
};

function vacio(
  clase: ResultadoIntencion['clase'],
  operaciones: number,
  motivos: MotivoIntencion[],
): ResultadoIntencion {
  return {
    clase,
    estado: 'no_concluyente',
    operaciones,
    coincidentes: 0,
    objetivoAlcanzado: 0,
    stopAntes: 0,
    stopRealMasEstrecho: 0,
    mfeMedioATR: null,
    motivos,
  };
}

/**
 * Valida la intención declarada contra el diario y las velas.
 *
 * Solo cuentan las operaciones de la misma dirección cuya entrada quede a
 * `toleranciaATR` del nivel declarado. El objetivo y el stop se comprueban
 * vela a vela desde la entrada, con el stop primero (peor caso dentro de la
 * vela), igual que en `validarRegla`.
 */
export function validarIntencion(
  operaciones: readonly OperacionIntencion[],
  geo: Geometria,
  bars: Bar[],
  opciones: { toleranciaATR?: number } = {},
): ResultadoIntencion {
  const intencion = geo.intencion;
  if (!intencion) return vacio('ninguna', operaciones.length, ['sin_intencion']);
  if (bars.length < 3) return vacio(intencion.clase, operaciones.length, ['sin_intencion']);

  const atr = atrSerie(bars, CONFIG.atrPeriod);
  const ultima = Math.max(0, bars.length - 2);
  const tolerancia = opciones.toleranciaATR ?? TOLERANCIA_ATR;
  const referencia = intencion.clase === 'riesgoBeneficio' ? intencion.entrada : intencion.desde;

  const coincidentes: Array<{ operacion: OperacionIntencion; bar: number; atr: number }> = [];
  for (const operacion of operaciones) {
    if (operacion.direccion !== intencion.direccion) continue;
    const bar = mapearBarra(bars, operacion.entrada, ultima);
    if (bar === null) continue;
    const atrBar = atr[bar] ?? 0;
    if (!(atrBar > 0)) continue;
    if (Math.abs(operacion.precioEntrada - referencia) > tolerancia * atrBar) continue;
    coincidentes.push({ operacion, bar, atr: atrBar });
  }

  if (intencion.clase === 'flecha') {
    const suficientes = coincidentes.length >= MINIMO_OPERACIONES;
    return {
      clase: 'flecha',
      estado: suficientes ? 'valida' : 'no_concluyente',
      operaciones: operaciones.length,
      coincidentes: coincidentes.length,
      objetivoAlcanzado: 0,
      stopAntes: 0,
      stopRealMasEstrecho: 0,
      mfeMedioATR: null,
      motivos: suficientes ? [] : ['pocas_operaciones'],
    };
  }

  let objetivoAlcanzado = 0;
  let stopAntes = 0;
  let stopRealMasEstrecho = 0;
  let mfeTotal = 0;
  let mfeCuenta = 0;

  for (const { operacion, bar, atr: atrBar } of coincidentes) {
    const objetivo = intencion.objetivo;
    const stop = intencion.stop;
    let mfe = 0;
    let resultado: 'objetivo' | 'stop' | 'ninguno' = 'ninguno';

    for (let j = bar + 1; j <= ultima; j++) {
      const vela = bars[j]!;
      const favorable =
        operacion.direccion === 'larga'
          ? vela.high - operacion.precioEntrada
          : operacion.precioEntrada - vela.low;
      if (favorable > mfe) mfe = favorable;

      const tocaStop =
        operacion.direccion === 'larga' ? vela.low <= stop : vela.high >= stop;
      const tocaObjetivo =
        operacion.direccion === 'larga' ? vela.high >= objetivo : vela.low <= objetivo;

      // Peor caso dentro de la vela: el stop se comprueba antes que el objetivo.
      if (tocaStop) {
        resultado = 'stop';
        break;
      }
      if (tocaObjetivo) {
        resultado = 'objetivo';
        break;
      }
    }

    if (resultado === 'objetivo') objetivoAlcanzado += 1;
    else if (resultado === 'stop') stopAntes += 1;

    mfeTotal += mfe / atrBar;
    mfeCuenta += 1;

    if (operacion.stop !== undefined) {
      const masEstrecho =
        operacion.direccion === 'larga'
          ? operacion.stop > stop && operacion.stop < operacion.precioEntrada
          : operacion.stop < stop && operacion.stop > operacion.precioEntrada;
      if (masEstrecho) stopRealMasEstrecho += 1;
    }
  }

  const suficientes = coincidentes.length >= MINIMO_OPERACIONES;
  const estado: ResultadoIntencion['estado'] = !suficientes
    ? 'no_concluyente'
    : objetivoAlcanzado > stopAntes
      ? 'valida'
      : 'descartada';

  const motivos: MotivoIntencion[] = [];
  if (!suficientes) motivos.push('pocas_operaciones');
  else if (objetivoAlcanzado <= stopAntes) {
    motivos.push(objetivoAlcanzado === 0 ? 'objetivo_no_alcanzado' : 'stop_antes_del_objetivo');
  }

  return {
    clase: 'riesgoBeneficio',
    estado,
    operaciones: operaciones.length,
    coincidentes: coincidentes.length,
    objetivoAlcanzado,
    stopAntes,
    stopRealMasEstrecho,
    mfeMedioATR: mfeCuenta ? mfeTotal / mfeCuenta : null,
    motivos,
  };
}

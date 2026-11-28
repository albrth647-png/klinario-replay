/**
 * Familias de estrategia (§7): una firma da una familia y una rejilla corta de
 * parámetros, nunca una búsqueda libre. El límite duro es 120 combinaciones por
 * familia, que es lo que evita el sobreajuste y acota el tiempo de validación.
 *
 * Módulo puro: sin DOM, sin red y sin `Math.random`.
 */

import type { Familia, Firma, ParametrosEstrategia } from './tipos';

type Rejilla = {
  entrada: readonly string[];
  stop: readonly string[];
  salida: readonly string[];
};

const F1: Rejilla = {
  entrada: ['toque', 'cierre_tras_ruptura', 'retest'],
  stop: ['ultimo_pivote', '0.5 ATR', '0.8 ATR', '1.0 ATR'],
  salida: ['R 1.0', 'R 1.5', 'R 2.0', 'R 3.0', 'raya_opuesta', 'perder_raya'],
};

const F2: Rejilla = {
  entrada: ['banda_baja', 'banda_baja_confirmada', 'ruptura_banda'],
  stop: ['0.3 × anchura', '0.5 × anchura', 'fuera_de_banda'],
  salida: ['banda_opuesta', 'R 1.5', 'R 2.0'],
};

const F3: Rejilla = {
  entrada: ['rebote', 'ruptura', 'ruptura_con_retest'],
  stop: ['0.5 ATR', '0.8 ATR', '1.2 ATR'],
  salida: ['R 1.0', 'R 2.0', 'nivel_siguiente'],
};

/** El abanico (F4) queda fuera de la v1 (§7.4). */
const F4: Rejilla = { entrada: [], stop: [], salida: [] };

/** El rango usa la rejilla del canal con el ancho fijo (§7.5). */
const F5: Rejilla = F2;

const REJILLAS: Record<Familia, Rejilla> = { F1, F2, F3, F4, F5 };

/** Familia que le corresponde a una firma. */
export function familiaDe(firma: Firma): Familia {
  switch (firma.tipo) {
    case 'TEND':
      return 'F1';
    case 'CANA':
      return 'F2';
    case 'HORI':
      return 'F3';
    case 'ABAN':
      return 'F4';
    case 'RANG':
      return 'F5';
  }
}

/** Todas las combinaciones de la familia, en orden determinista. */
export function rejilla(familia: Familia): ParametrosEstrategia[] {
  const { entrada, stop, salida } = REJILLAS[familia];
  const combinaciones: ParametrosEstrategia[] = [];
  for (const e of entrada) {
    for (const s of stop) {
      for (const r of salida) {
        combinaciones.push({ familia, entrada: e, stop: s, salida: r });
      }
    }
  }
  return combinaciones;
}

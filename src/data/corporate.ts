import type { CorporateAction } from './db';
import type { Parsed } from './csv';

/**
 * Ajusta las velas anteriores a cada evento corporativo para que el histórico
 * quede en la escala de precios actual. Es opt-in: sin acciones no se toca nada.
 *
 * - Split `r:1`: divide los precios previos por `r` y multiplica el volumen.
 * - Dividendo `D`: resta `D` a los precios previos (elimina el hueco de apertura).
 * - Rollover `delta`: suma `delta` a los precios previos (elimina el salto de contrato).
 */
export function applyCorporateActions(parsed: Parsed, actions: CorporateAction[]): Parsed {
  if (actions.length === 0) return parsed;
  const sorted = [...actions].sort((a, b) => a.date - b.date);
  // D6-4: se clonan las columnas mutables; la entrada no se toca.
  const columns = {
    time: parsed.columns.time,
    open: Float64Array.from(parsed.columns.open),
    high: Float64Array.from(parsed.columns.high),
    low: Float64Array.from(parsed.columns.low),
    close: Float64Array.from(parsed.columns.close),
    volume: Float64Array.from(parsed.columns.volume),
  };

  for (const action of sorted) {
    for (let i = 0; i < columns.time.length; i++) {
      if (columns.time[i] >= action.date) break;
      if (action.type === 'split') {
        columns.open[i] /= action.ratio;
        columns.high[i] /= action.ratio;
        columns.low[i] /= action.ratio;
        columns.close[i] /= action.ratio;
        columns.volume[i] *= action.ratio;
      } else if (action.type === 'dividend') {
        columns.open[i] -= action.amount;
        columns.high[i] -= action.amount;
        columns.low[i] -= action.amount;
        columns.close[i] -= action.amount;
      } else {
        columns.open[i] += action.adjustment;
        columns.high[i] += action.adjustment;
        columns.low[i] += action.adjustment;
        columns.close[i] += action.adjustment;
      }
    }
  }

  for (let i = 0; i < columns.time.length; i++) {
    if (
      !Number.isFinite(columns.open[i]) ||
      !Number.isFinite(columns.high[i]) ||
      !Number.isFinite(columns.low[i]) ||
      !Number.isFinite(columns.close[i]) ||
      columns.open[i] <= 0 ||
      columns.high[i] <= 0 ||
      columns.low[i] <= 0 ||
      columns.close[i] <= 0
    ) {
      throw new Error('Un ajuste corporativo deja precios en cero o negativos. Revisa la fecha y el valor.');
    }
  }

  return { ...parsed, columns };
}

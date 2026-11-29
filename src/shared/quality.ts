/**
 * Nota legible de la calidad de un CSV importado.
 *
 * La usan la biblioteca (aviso por activo) y las fuentes (toast al terminar la
 * importación). Pura salvo por la traducción.
 */

import { t, tn } from '../i18n/t.ts';

export type Calidad = {
  gaps: number;
  duplicates: number;
  invalid: number;
  outOfOrder: boolean;
};

export function qualityNote(quality: Calidad): string {
  const parts: string[] = [];
  if (quality.gaps > 0) parts.push(tn('q.huecoUno', 'q.huecos', quality.gaps));
  if (quality.duplicates > 0) parts.push(tn('q.duplicadoUno', 'q.duplicados', quality.duplicates));
  if (quality.invalid > 0) parts.push(tn('q.invalidaUna', 'q.invalidas', quality.invalid));
  if (quality.outOfOrder) parts.push(t('q.desordenadas'));
  return parts.length ? ` · ${parts.join(', ')}` : ` · ${t('q.sinIncidencias')}`;
}

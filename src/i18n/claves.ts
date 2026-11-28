/** Tipos y utilidades de idioma, derivados del diccionario español. */
import { es } from './es.ts';

/** Toda clave del producto. Añadir una a `es.ts` la añade aquí sola. */
export type Clave = keyof typeof es;

/** Idiomas publicados. El orden es el del selector. */
export const IDIOMAS = ['es', 'en', 'pt', 'zh', 'ja', 'ko', 'de', 'fr'] as const;

export type Idioma = (typeof IDIOMAS)[number];

/** Nombre de cada idioma **en su propio idioma** (no se traduce nunca). */
export const NOMBRE_IDIOMA: Record<Idioma, string> = {
  es: 'Español',
  en: 'English',
  pt: 'Português (BR)',
  zh: '简体中文',
  ja: '日本語',
  ko: '한국어',
  de: 'Deutsch',
  fr: 'Français',
};

/** Locale BCP-47 para `Intl` (fechas, números, ordenación). */
export const LOCALE: Record<Idioma, string> = {
  es: 'es-ES',
  en: 'en-US',
  pt: 'pt-BR',
  zh: 'zh-CN',
  ja: 'ja-JP',
  ko: 'ko-KR',
  de: 'de-DE',
  fr: 'fr-FR',
};

/** Código que entiende `@tradecanvas/chart` (trae los 30 locales). */
export const CHART_CODIGO: Record<Idioma, string> = {
  es: 'es',
  en: 'en',
  pt: 'pt',
  zh: 'zh',
  ja: 'ja',
  ko: 'ko',
  de: 'de',
  fr: 'fr',
};

/** `true` si el texto parece un idioma válido. */
export function esIdioma(valor: string | null | undefined): valor is Idioma {
  if (typeof valor !== 'string') return false;
  return (IDIOMAS as readonly string[]).includes(valor);
}

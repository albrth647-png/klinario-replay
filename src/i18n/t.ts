/**
 * Motor de idioma. Dos objetos y una función: no hay librería que valga para
 * esto, y en una PWA que presume de funcionar sin conexión cada kilobyte cuenta.
 *
 * Cadena de respaldo: idioma elegido → inglés → español. Así un idioma que aún
 * no está completo (chino, japonés…) nunca deja huecos en español: cae a inglés,
 * que sí es una traducción revisada.
 *
 * Los códigos de error internos (`CONTENIDO`, `venta_no_registrada`) **no** pasan
 * por aquí: son datos, no texto de interfaz.
 */
import { LOCALE, IDIOMAS, esIdioma, type Clave, type Idioma } from './claves.ts';
import { en } from './en.ts';
import { es } from './es.ts';
import { de } from './parciales/de.ts';
import { fr } from './parciales/fr.ts';
import { ja } from './parciales/ja.ts';
import { ko } from './parciales/ko.ts';
import { pt } from './parciales/pt.ts';
import { zh } from './parciales/zh.ts';

export { IDIOMAS, LOCALE, NOMBRE_IDIOMA, esIdioma, type Clave, type Idioma } from './claves.ts';

export type Params = Record<string, string | number>;

const CLAVE_GUARDADO = 'klinario.idioma';

const PARCIALES: Record<Exclude<Idioma, 'es' | 'en'>, Partial<Record<Clave, string>>> = {
  pt,
  zh,
  ja,
  ko,
  de,
  fr,
};

let actual: Idioma = 'es';

/** Sustituye `{nombre}` por su valor. Los parámetros ausentes se dejan tal cual. */
function interpolar(texto: string, params?: Params): string {
  if (!params) return texto;
  return texto.replace(/\{(\w+)\}/g, (todo, clave: string) =>
    Object.prototype.hasOwnProperty.call(params, clave) ? String(params[clave]) : todo,
  );
}

/** Texto de una clave en el idioma activo, con respaldo a inglés y español. */
export function t(clave: Clave, params?: Params): string {
  const dicc = actual === 'es' ? es : actual === 'en' ? en : PARCIALES[actual];
  const texto = (dicc as Record<string, string | undefined>)[clave] ?? en[clave] ?? es[clave];
  return interpolar(texto ?? clave, params);
}

/** Elige entre singular y plural sin concatenar frases. */
export function tn(uno: Clave, varios: Clave, n: number, params?: Params): string {
  return t(n === 1 ? uno : varios, { n, ...params });
}

/** Idioma activo. */
export function idioma(): Idioma {
  return actual;
}

/** Locale BCP-47 del idioma activo, para `Intl`. */
export function locale(): string {
  return LOCALE[actual];
}

/** Fecha y hora cortas en el locale activo. */
export function fecha(segundos: number): string {
  return new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(segundos * 1000),
  );
}

/** Solo fecha, en el locale activo. */
export function fechaCorta(ms: number): string {
  return new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(new Date(ms));
}

/** Número entero con separadores del idioma activo. */
export function num(n: number): string {
  return new Intl.NumberFormat(locale()).format(n);
}

/** Aplica el idioma al documento: `<html lang>`, título y metadatos. */
export function aplicarAlDocumento(doc?: Document): void {
  // Sin DOM (pruebas en Node, SSR) no hay nada que traducir: no es un error.
  if (!doc) return;
  doc.documentElement.lang = actual;
  doc.title = t('meta.title');
  const poner = (selector: string, attr: 'content', valor: string) => {
    const nodo = doc.querySelector(selector);
    if (nodo) nodo.setAttribute(attr, valor);
  };
  poner('meta[name="description"]', 'content', t('meta.desc'));
  poner('meta[property="og:title"]', 'content', t('meta.ogTitle'));
  poner('meta[property="og:description"]', 'content', t('meta.ogDesc'));
  poner('meta[name="twitter:title"]', 'content', t('meta.ogTitle'));
  poner('meta[name="twitter:description"]', 'content', t('meta.ogDesc'));

  // hreflang: una URL por idioma sobre el mismo sitio, más `x-default`.
  const origen = typeof location === 'undefined' ? '' : location.origin + location.pathname;
  if (!origen) return;
  for (const link of doc.querySelectorAll('link[rel="alternate"][hreflang]')) link.remove();
  let canonico = doc.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonico) {
    canonico = doc.createElement('link');
    canonico.rel = 'canonical';
    doc.head.append(canonico);
  }
  canonico.href = origen;
  const insertar = (codigo: string, href: string) => {
    const link = doc.createElement('link');
    link.rel = 'alternate';
    link.hreflang = codigo;
    link.href = href;
    doc.head.append(link);
  };
  for (const codigo of IDIOMAS) insertar(codigo, `${origen}?lang=${codigo}`);
  insertar('x-default', origen);
}

/**
 * Traduce el HTML estático. El marcado lleva `data-i18n="clave"` y variantes
 * para atributos; así el HTML se lee en español y el idioma se aplica al
 * arrancar sin duplicar el marcado en JavaScript.
 */
export function traducirDocumento(raiz?: ParentNode): void {
  if (!raiz) return;
  for (const nodo of raiz.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const clave = nodo.dataset.i18n as Clave | undefined;
    if (clave) nodo.textContent = t(clave);
  }
  for (const nodo of raiz.querySelectorAll<HTMLElement>('[data-i18n-html]')) {
    const clave = nodo.dataset.i18nHtml as Clave | undefined;
    if (clave) nodo.innerHTML = t(clave).replace(/\n/g, '<br />');
  }
  for (const nodo of raiz.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
    const clave = nodo.dataset.i18nAria as Clave | undefined;
    if (clave) nodo.setAttribute('aria-label', t(clave));
  }
  for (const nodo of raiz.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    const clave = nodo.dataset.i18nTitle as Clave | undefined;
    if (clave) nodo.setAttribute('title', t(clave));
  }
  for (const nodo of raiz.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) {
    const clave = nodo.dataset.i18nPlaceholder as Clave | undefined;
    if (clave) nodo.placeholder = t(clave);
  }
  const doc =
    typeof Document !== 'undefined' && raiz instanceof Document
      ? raiz
      : (raiz?.ownerDocument ?? undefined);
  aplicarAlDocumento(doc);
}

/** Cambia el idioma, lo guarda y avisa a quien pinte texto por su cuenta. */
export function cambiarIdioma(nuevo: Idioma): void {
  if (nuevo === actual) return;
  actual = nuevo;
  try {
    localStorage.setItem(CLAVE_GUARDADO, nuevo);
  } catch {
    // Sin almacenamiento (modo privado) el idioma dura la sesión; no se avisa.
  }
  if (typeof document === 'undefined') return;
  traducirDocumento(document);
  document.dispatchEvent(new CustomEvent('idioma', { detail: nuevo }));
}

/** `es-AR` → `es`, `pt-BR` → `pt`, `zh-Hans` → `zh`… Solo si está publicado. */
export function idiomaDeNavegador(etiqueta: string | undefined): Idioma | null {
  if (!etiqueta) return null;
  const base = etiqueta.toLowerCase().split('-')[0];
  return esIdioma(base) ? base : null;
}

/**
 * Idioma inicial, en este orden: `?lang=` → preferencia guardada → navegador → español.
 * El enlace de referido arrastra el idioma (`?ref=…&lang=en`) y la atribución no
 * depende de él: son dos parámetros independientes.
 */
export function iniciarIdioma(href: string = location.href): Idioma {
  let deUrl: string | null = null;
  try {
    deUrl = new URL(href).searchParams.get('lang');
  } catch {
    deUrl = null;
  }
  if (esIdioma(deUrl)) actual = deUrl;
  else {
    let guardado: string | null = null;
    try {
      guardado = localStorage.getItem(CLAVE_GUARDADO);
    } catch {
      guardado = null;
    }
    if (esIdioma(guardado)) actual = guardado;
    else {
      const navegador = idiomaDeNavegador(
        typeof navigator === 'undefined' ? undefined : navigator.language,
      );
      actual = navegador ?? 'es';
    }
  }
  if (typeof document !== 'undefined') traducirDocumento(document);
  return actual;
}

/** Porcentaje de claves traducidas de cada idioma (para la prueba de cobertura). */
export function cobertura(): Record<Idioma, number> {
  const total = Object.keys(es).length;
  const salida = { es: 100, en: 100 } as Record<Idioma, number>;
  for (const [codigo, dicc] of Object.entries(PARCIALES) as [
    Idioma,
    Partial<Record<Clave, string>>,
  ][]) {
    const hechas = Object.keys(dicc).filter((clave) => clave in es).length;
    salida[codigo] = Math.round((hechas / total) * 1000) / 10;
  }
  return salida;
}

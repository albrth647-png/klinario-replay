/**
 * Enlaces de referido: `https://…/?ref=KL-XXXXXX-Y`.
 *
 * Reglas que este módulo garantiza:
 * - Un código inválido **nunca** sale de aquí ni se guarda: se ignora en silencio
 *   (quien solo abrió un enlace no merece un error) y se informa del motivo.
 * - Se aceptan `ref` y `r`, porque el enlace corto es más fácil de dictar.
 * - El idioma viaja aparte (`lang`) y no condiciona la atribución.
 *
 * Módulo puro: no toca `location` ni el almacén. Quien lo usa pasa la URL.
 */

import { normalizar, validar } from './codigo.ts';

export type Idioma = 'es' | 'en';

export type Enlace = {
  /** Código canónico, solo si el checksum cuadra. */
  codigo?: string;
  /** Idioma pedido, si es uno de los soportados. */
  idioma?: Idioma;
  /** Motivo por el que se descartó un código presente. */
  descartado?: string;
};

function idiomaValido(valor: string | null): Idioma | undefined {
  return valor === 'es' || valor === 'en' ? valor : undefined;
}

/** Monta el enlace que se comparte. */
export function construirEnlace(base: string, codigo: string, idioma?: Idioma): string {
  const revision = validar(codigo);
  if (!revision.ok) throw new Error(`Código inválido: ${revision.motivo}`);

  const limpia = base.trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
  const url = new URL(limpia);
  url.searchParams.set('ref', revision.codigo);
  if (idioma !== undefined) url.searchParams.set('lang', idioma);
  return url.toString();
}

/** Lee un enlace (absoluto o solo la query) y devuelve lo que se puede creer. */
export function leerEnlace(entrada: string): Enlace {
  const texto = (entrada ?? '').trim();
  if (texto === '') return {};

  let parametros: URLSearchParams | null = null;
  try {
    parametros = new URL(texto).searchParams;
  } catch {
    // No es absoluta: sirve que venga solo `?ref=…` o `ref=…`.
    const indice = texto.indexOf('?');
    if (indice >= 0) {
      parametros = new URLSearchParams(texto.slice(indice + 1));
    } else if (texto.includes('=')) {
      parametros = new URLSearchParams(texto);
    }
  }
  if (parametros === null) return {};

  const crudo = parametros.get('ref') ?? parametros.get('r');
  const idioma = idiomaValido(parametros.get('lang'));

  if (crudo === null || crudo.trim() === '') {
    return idioma === undefined ? {} : { idioma };
  }

  const revision = validar(crudo);
  if (!revision.ok) {
    return idioma === undefined ? { descartado: revision.motivo } : { idioma, descartado: revision.motivo };
  }

  return idioma === undefined ? { codigo: revision.codigo } : { codigo: revision.codigo, idioma };
}

/** Texto que se comparte hoy, con la instrucción que hace posible la comisión. */
export function mensajeCompartir(codigo: string, url: string, idioma: Idioma = 'es'): string {
  const revision = validar(codigo);
  const canonico = revision.ok ? revision.codigo : normalizar(codigo);

  if (idioma === 'en') {
    return (
      `I use Klinario Replay — market replay with no account and no internet. ` +
      `If you buy it, write my code ${canonico} next to your payment proof and you get 10% extra days. ` +
      `Without the code there is no way to know you came from me. ${url}`
    );
  }

  return (
    `Estoy usando Klinario Replay: replay de mercado sin cuenta y sin internet. ` +
    `Si lo compras, escribe mi código ${canonico} junto al comprobante del pago y te dan un 10 % más de días. ` +
    `Sin el código no hay forma de saber que vienes de mí. ${url}`
  );
}

/**
 * Escape de texto para insertarlo en HTML sin inyectar marcado.
 *
 * Se usa en todos los `innerHTML` que interpolan datos del usuario (símbolo,
 * nombre de dataset, resultados de búsqueda, licencia). Las cadenas traducidas
 * con `t()` se consideran de confianza y no se escapan.
 */

const MAPA: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(valor: unknown): string {
  return String(valor ?? '').replace(/[&<>"']/g, (c) => MAPA[c] ?? c);
}

export function escapeAttr(valor: unknown): string {
  return escapeHtml(valor);
}

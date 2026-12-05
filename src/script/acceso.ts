/**
 * El script ya no depende del derecho de uso: la app está desbloqueada.
 *
 * Se conserva la función por compatibilidad con los orquestadores que la llaman;
 * siempre devuelve `true`.
 */

export function tieneScript(_derecho: unknown = null): boolean {
  void _derecho;
  return true;
}

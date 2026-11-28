export const TOKEN_VERSION = '__KLINARIO_BUILD_VERSION__';

export function crearVersion(version: string, ahora = new Date(), override?: string): string {
  const forzada = override?.trim();
  if (forzada) return forzada;
  const sello = ahora.toISOString().replace(/[-:.TZ]/g, '');
  return `${version}-${sello}`;
}

export function inyectarVersion(codigo: string, version: string): string {
  return codigo.replaceAll(TOKEN_VERSION, version);
}

export const TOKEN_PRECACHE = '__KLINARIO_PRECACHE__';

export function crearPrecache(archivos: readonly string[]): string {
  const normalizados = archivos
    .map((archivo) => archivo.replaceAll('\\', '/').replace(/^\.?\//, ''))
    .filter((archivo) => archivo.length > 0)
    .map((archivo) => `./${archivo}`);
  return JSON.stringify([...new Set(normalizados)].sort());
}

export function inyectarPrecache(codigo: string, archivos: readonly string[]): string {
  return codigo.replaceAll(TOKEN_PRECACHE, crearPrecache(archivos));
}

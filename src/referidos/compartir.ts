/**
 * Compartir el enlace sin depender de un solo camino.
 *
 * El detalle que rompe casi todas las implementaciones: **`navigator.share` no
 * existe en la WebView de Android**, y el APK de Capacitor es una WebView. Por
 * eso hay tres ramas, en este orden:
 *
 * 1. APK con `@capacitor/share` instalado (`Capacitor.Plugins.Share`).
 * 2. PWA: `navigator.share`, que es el camino principal.
 * 3. Portapapeles (`navigator.clipboard`, y `execCommand` como último recurso).
 *
 * `AbortError` es que el usuario cerró la hoja de compartir: no es un fallo y no
 * se le muestra como error.
 */

export type ResultadoCompartir = 'compartido' | 'copiado' | 'cancelado' | 'fallido';

type CompartirNativo = { share: (opciones: Record<string, unknown>) => Promise<unknown> };
type CapacitorLike = {
  isNativePlatform?: () => boolean;
  Plugins?: { Share?: CompartirNativo };
};

function capacitor(): CapacitorLike | undefined {
  const candidato = (globalThis as unknown as { Capacitor?: CapacitorLike }).Capacitor;
  return candidato !== undefined && typeof candidato === 'object' ? candidato : undefined;
}

function esCancelacion(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

async function copiar(texto: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // Cae al método antiguo.
  }

  try {
    if (typeof document === 'undefined') return false;
    const area = document.createElement('textarea');
    area.value = texto;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand?.('copy') ?? false;
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Comparte `texto` (que ya incluye el enlace) y devuelve qué pasó de verdad.
 * Debe llamarse desde un gesto del usuario: `share()` consume la activación.
 */
export async function compartir(args: {
  texto: string;
  url: string;
  titulo?: string;
}): Promise<ResultadoCompartir> {
  const titulo = args.titulo ?? 'Klinario Replay';

  const cap = capacitor();
  // En la APK `navigator.share` no existe (es una WebView): el paquete oficial
  // de Capacitor es quien sabe cómo abrir la hoja del sistema de Android.
  if (cap?.isNativePlatform?.() === true) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: titulo, text: args.texto, url: args.url, dialogTitle: titulo });
      return 'compartido';
    } catch (error) {
      if (esCancelacion(error)) return 'cancelado';
      console.warn('No se pudo usar @capacitor/share; se intenta el resto:', error);
      // Si el plugin falla, se intenta el resto: peor es no poder compartir.
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const datos = { title: titulo, text: args.texto, url: args.url };
      if (navigator.canShare?.(datos) === false) {
        // El navegador dice que no: se copia en vez de fallar.
      } else {
        await navigator.share(datos);
        return 'compartido';
      }
    } catch (error) {
      if (esCancelacion(error)) return 'cancelado';
    }
  }

  return (await copiar(`${args.texto} ${args.url}`.trim())) ? 'copiado' : 'fallido';
}

/** Atajos que en este mercado se usan más que la hoja del sistema. */
export function enlaceWhatsApp(texto: string): string {
  return `https://wa.me/?text=${encodeURIComponent(texto)}`;
}

export function enlaceTelegram(texto: string, url: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(texto)}`;
}

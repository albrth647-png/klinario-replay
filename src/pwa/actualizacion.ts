export type AlmacenSesion = Pick<Storage, 'getItem' | 'setItem'>;

const CLAVE_RECARGA = 'klinario.pwa.recarga';
const VENTANA_RECARGA_MS = 60_000;

function almacenSesion(): AlmacenSesion | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function puedeRecargarPorVersion(
  almacen: AlmacenSesion | null = almacenSesion(),
  ahora = Date.now(),
): boolean {
  if (!almacen) return false;
  try {
    const crudo = almacen.getItem(CLAVE_RECARGA);
    const ultima = crudo === null ? null : Number(crudo);
    if (ultima !== null && Number.isFinite(ultima) && ahora - ultima < VENTANA_RECARGA_MS) {
      return false;
    }
    almacen.setItem(CLAVE_RECARGA, String(ahora));
    return true;
  } catch {
    return false;
  }
}

export function crearManejadorPreloadError(
  recargar: () => void,
  almacen: AlmacenSesion | null = almacenSesion(),
): (event: Event) => void {
  return (event) => {
    event.preventDefault();
    if (puedeRecargarPorVersion(almacen)) recargar();
  };
}

export function registrarRecuperacionDeChunks(
  recargar: () => void = () => window.location.reload(),
): () => void {
  const manejador = crearManejadorPreloadError(recargar);
  window.addEventListener('vite:preloadError', manejador);
  return () => window.removeEventListener('vite:preloadError', manejador);
}

export type UiActualizacion = {
  mostrar(): void;
  ocupado(): void;
};

export function registrarServiceWorker(ui: UiActualizacion): (() => void) | undefined {
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return undefined;

  const teniaControl = Boolean(navigator.serviceWorker.controller);
  let registro: ServiceWorkerRegistration | null = null;
  let recargando = false;
  let pendiente = false;
  let ultimaRevision = 0;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!teniaControl || recargando) return;
    recargando = true;
    window.location.reload();
  });

  const mostrarSiEspera = (reg: ServiceWorkerRegistration) => {
    if (reg.waiting && navigator.serviceWorker.controller) ui.mostrar();
  };

  const observar = (reg: ServiceWorkerRegistration) => {
    reg.addEventListener('updatefound', () => {
      const nuevo = reg.installing;
      if (!nuevo) return;
      nuevo.addEventListener('statechange', () => {
        if (nuevo.state === 'installed' && navigator.serviceWorker.controller) ui.mostrar();
      });
    });
    mostrarSiEspera(reg);
  };

  const revisar = (forzar = false) => {
    const actual = registro;
    if (!actual) return;
    const ahora = Date.now();
    if (!forzar && ahora - ultimaRevision < 60_000) return;
    ultimaRevision = ahora;
    void actual.update();
  };

  const solicitar = () => {
    const actual = registro;
    if (!actual) {
      pendiente = true;
      return;
    }
    if (actual.waiting) {
      ui.ocupado();
      actual.waiting.postMessage({ type: 'SKIP_WAITING' });
      return;
    }
    revisar(true);
  };

  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      registro = reg;
      observar(reg);
      revisar(true);
      if (pendiente) solicitar();
    })
    .catch(() => undefined);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') revisar();
  });

  return solicitar;
}

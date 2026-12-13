/**
 * Arnés de pruebas con puertos falsos.
 *
 * Los orquestadores no se prueban con el widget, IndexedDB ni un navegador
 * real: reciben `AppCtx` por contrato, así que aquí se les da un contexto de
 * mentira que registra lo que piden. Eso cubre sus decisiones (ramas, estado,
 * eventos) sin arrastrar la implementación de cada feature.
 */

import { vi } from 'vitest';

import { crearBus } from '../../src/app/bus';
import type { EstadoApp, AppCtx, StorePort } from '../../src/app/ports';
import { crearStore } from '../../src/app/state';
import type { Hechos } from '../../src/app/events';

export type Oyente = (evento: CualquierEvento) => void;
export type CualquierEvento = {
  type: string;
  target?: unknown;
  key?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  preventDefault?: () => void;
  stopPropagation?: () => void;
  [clave: string]: unknown;
};

export type NodoFalso = {
  id: string;
  textContent: string;
  innerHTML: string;
  hidden: boolean;
  disabled: boolean;
  open: boolean;
  value: string;
  files: FileList | null;
  dataset: Record<string, string>;
  classList: { add: () => void; remove: () => void; toggle: () => void; contains: () => boolean };
  listeners: Map<string, Oyente[]>;
  addEventListener(tipo: string, oyente: Oyente): void;
  removeEventListener(tipo: string, oyente: Oyente): void;
  dispatch(tipo: string, evento?: Partial<CualquierEvento>): CualquierEvento;
  showModal(): void;
  close(): void;
  click(): void;
  focus(): void;
  setAttribute(): void;
  closest(): NodoFalso | null;
  querySelectorAll(): NodoFalso[];
};

export function nodoFalso(id = 'nodo'): NodoFalso {
  const listeners = new Map<string, Oyente[]>();
  const nodo: NodoFalso = {
    id,
    textContent: '',
    innerHTML: '',
    hidden: false,
    disabled: false,
    open: false,
    value: '',
    files: null,
    dataset: {},
    classList: { add: () => undefined, remove: () => undefined, toggle: () => undefined, contains: () => false },
    listeners,
    addEventListener(tipo, oyente) {
      const lista = listeners.get(tipo) ?? [];
      lista.push(oyente);
      listeners.set(tipo, lista);
    },
    removeEventListener(tipo, oyente) {
      const lista = listeners.get(tipo) ?? [];
      listeners.set(
        tipo,
        lista.filter((otro) => otro !== oyente),
      );
    },
    dispatch(tipo, evento = {}) {
      const completo: CualquierEvento = {
        type: tipo,
        preventDefault: () => undefined,
        stopPropagation: () => undefined,
        ...evento,
      };
      for (const oyente of [...(listeners.get(tipo) ?? [])]) oyente(completo);
      return completo;
    },
    showModal() {
      nodo.open = true;
      nodo.dispatch('show');
    },
    close() {
      nodo.open = false;
    },
    click() {
      nodo.dispatch('click', { target: nodo });
    },
    focus() {
      nodo.dispatch('focus');
    },
    setAttribute() {
      // Sin atributos reales: el orquestador no los lee.
    },
    closest() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
  return nodo;
}

/** Nodos del marco, creados al pedirlos: cualquier id devuelve un nodo estable. */
export function nodosFalsos(): { nodos: AppCtx['dom']; mapa: Map<string, NodoFalso> } {
  const mapa = new Map<string, NodoFalso>();
  const nodos = new Proxy(
    {},
    {
      get(_objetivo, clave: string) {
        let nodo = mapa.get(clave);
        if (!nodo) {
          nodo = nodoFalso(clave);
          mapa.set(clave, nodo);
        }
        return nodo;
      },
    },
  ) as AppCtx['dom'];
  return { nodos, mapa };
}

export type CtxFalso = AppCtx & {
  /** Margen para escribir implementaciones distintas en cada test. */
  [clave: string]: never;
};

type Extra = Partial<AppCtx>;

/** Contexto completo con dobles de sustitución para todas las features. */
export function ctxFalso(extra: Extra = {}): AppCtx {
  const { nodos } = nodosFalsos();
  const bus = crearBus<Hechos>({ onError: () => undefined });
  const estado = crearStore<EstadoApp>({
    dataset: null,
    derecho: null,
    vista: 'inicio',
    pendingCorporate: [],
  });

  const store = {
    listDatasets: vi.fn(async () => []),
    getMeta: vi.fn(async () => undefined),
    setMeta: vi.fn(async () => undefined),
    saveDataset: vi.fn(async () => undefined),
    deleteDataset: vi.fn(async () => undefined),
    loadDataset: vi.fn(async () => null),
    listTrades: vi.fn(async () => []),
    addTrade: vi.fn(async () => undefined),
    clearTrades: vi.fn(async () => undefined),
    loadInstrument: vi.fn(async () => null),
    saveInstrument: vi.fn(async () => undefined),
    listDrawings: vi.fn(async () => []),
    saveDrawing: vi.fn(async () => undefined),
    deleteDrawing: vi.fn(async () => undefined),
  } as unknown as StorePort;

  const shell = {
    montar: vi.fn(),
    iniciar: vi.fn(async () => undefined),
    vista: vi.fn(),
    vistaActual: vi.fn(() => 'inicio'),
    toast: vi.fn(),
    progreso: vi.fn(),
    ocultarProgreso: vi.fn(),
  };
  const chart = {
    montar: vi.fn(),
    cargar: vi.fn(async () => true),
    activar: vi.fn(async () => true),
    recargar: vi.fn(async () => undefined),
    limpiar: vi.fn(),
    widget: vi.fn(() => null),
    chart: vi.fn(() => null),
    paper: vi.fn(() => null),
    barras: vi.fn(() => []),
    precioMarca: vi.fn(() => 0),
    indiceDesde: vi.fn(() => 0),
    replayDesdeVisible: vi.fn(),
    cuenta: vi.fn(() => null),
    conectarCaptura: vi.fn(async () => undefined),
    desconectarCaptura: vi.fn(),
    actualizarSubtitulo: vi.fn(),
  };
  const journal = {
    montar: vi.fn(),
    abrir: vi.fn(),
    render: vi.fn(async () => undefined),
    renderLimitado: vi.fn(),
    refreshBadge: vi.fn(async () => undefined),
    registrarFill: vi.fn(async () => undefined),
    anotarIntencion: vi.fn(() => undefined),
    renderCoach: vi.fn(async () => undefined),
    ficha: vi.fn(() => null),
    usarFicha: vi.fn(),
    actualizarExcursiones: vi.fn(),
    sincronizarPosiciones: vi.fn(),
    exportar: vi.fn(async () => undefined),
    borrar: vi.fn(async () => undefined),
    capital: vi.fn(() => 1_000),
    fijarCapital: vi.fn(async () => undefined),
    hidratar: vi.fn(async () => undefined),
  };
  const library = {
    montar: vi.fn(),
    abrir: vi.fn(),
    render: vi.fn(async () => undefined),
    activar: vi.fn(async () => undefined),
    borrar: vi.fn(async () => undefined),
  };
  const sources = {
    montar: vi.fn(),
    importar: vi.fn(async () => undefined),
    abrirDescarga: vi.fn(),
    abrirMt5: vi.fn(),
  };
  const entitlement = {
    montar: vi.fn(),
    permisos: vi.fn(() => ({
      replay: false,
      descargar: false,
      descargarUno: false,
      exportar: false,
      importar: false,
      papel: false,
      script: false,
      mt5: false,
      coachVisible: false,
      lectura: true,
    })),
    derecho: vi.fn(() => null),
    estado: vi.fn(async () => ({ estado: 'lectura' })),
    refrescar: vi.fn(async () => undefined),
    abrirPago: vi.fn(),
  };
  const referidos = {
    montar: vi.fn(),
    abrir: vi.fn(),
  };

  return {
    dom: nodos,
    store,
    bus,
    estado,
    shell,
    chart,
    journal,
    library,
    sources,
    entitlement,
    referidos,
    ...extra,
  } as AppCtx;
}

export type DocumentoFalso = Document & {
  dispatch(tipo: string, evento?: Partial<CualquierEvento>): void;
};

/** Documento mínimo para `porId`, `createElement` y los listeners de documento. */
export function documentoFalso(): {
  doc: DocumentoFalso;
  nodos: Map<string, NodoFalso>;
  creados: NodoFalso[];
  oyentes: Map<string, Oyente[]>;
} {
  const nodos = new Map<string, NodoFalso>();
  const creados: NodoFalso[] = [];
  const oyentes = new Map<string, Oyente[]>();
  const buscar = (id: string) => {
    let nodo = nodos.get(id);
    if (!nodo) {
      nodo = nodoFalso(id);
      nodos.set(id, nodo);
    }
    return nodo;
  };
  const doc = {
    getElementById: buscar,
    querySelectorAll: () => [] as unknown[],
    createElement: (tag: string) => {
      const nodo = nodoFalso(tag);
      creados.push(nodo);
      return nodo;
    },
    addEventListener(tipo: string, oyente: Oyente) {
      const lista = oyentes.get(tipo) ?? [];
      lista.push(oyente);
      oyentes.set(tipo, lista);
    },
    dispatch(tipo: string, evento: Partial<CualquierEvento> = {}) {
      for (const oyente of [...(oyentes.get(tipo) ?? [])]) {
        oyente({ type: tipo, preventDefault: () => undefined, stopPropagation: () => undefined, ...evento });
      }
    },
    dispatchEvent(evento: { type: string; detail?: unknown }) {
      for (const oyente of [...(oyentes.get(evento.type) ?? [])]) {
        oyente({
          type: evento.type,
          detail: evento.detail,
          preventDefault: () => undefined,
          stopPropagation: () => undefined,
        });
      }
      return true;
    },
    body: { classList: { add: () => undefined } },
    documentElement: {},
    head: { append: () => undefined },
    title: '',
  } as unknown as DocumentoFalso;
  return { doc, nodos, creados, oyentes };
}

/** Instala `document`, `window` y `navigator` mínimos y los retira al terminar. */
export function instalarGlobales(): {
  doc: DocumentoFalso;
  nodos: Map<string, NodoFalso>;
  creados: NodoFalso[];
  win: Record<string, unknown>;
  quitar: () => void;
} {
  const { doc, nodos, creados, oyentes } = documentoFalso();
  const win: Record<string, unknown> = {
    location: { hash: '', href: 'http://localhost/', origin: 'http://localhost', pathname: '/' },
    setTimeout: (fn: () => void) => setTimeout(fn, 0),
    clearTimeout,
    dispatchEvent: vi.fn(),
    addEventListener(tipo: string, oyente: Oyente) {
      const lista = (oyentes.get(tipo) ?? []) as Oyente[];
      lista.push(oyente);
      oyentes.set(tipo, lista);
    },
    confirm: vi.fn(() => true),
    matchMedia: () => ({ matches: true }),
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  vi.stubGlobal('navigator', {
    language: 'es-ES',
    storage: { estimate: vi.fn(async () => ({ usage: 1_000 })) },
  });
  return {
    doc,
    nodos,
    creados,
    win,
    quitar: () => {
      vi.unstubAllGlobals();
    },
  };
}

/** Evento de cambio con `target` ya montado, como lo emite el DOM real. */
export function cambio(target: NodoFalso, extra: Partial<CualquierEvento> = {}): CualquierEvento {
  return {
    type: 'change',
    target,
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
    ...extra,
  };
}

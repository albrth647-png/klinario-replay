/**
 * Acceso al DOM: la caché de nodos de la app y los helpers seguros.
 *
 * Todo lo que pinta texto de datos externos pasa por `textContent` o por
 * `escapeHtml` (`shared/html.ts`); aquí solo se resuelven nodos y se escribe
 * texto plano.
 */

export type DocLike = Pick<Document, 'getElementById'>;

/** Caché de nodos del marco. Se resuelve una vez al arrancar. */
export type Nodos = {
  chart: HTMLElement;
  empty: HTMLElement;
  sym: HTMLElement;
  sub: HTMLElement;
  file: HTMLInputElement;
  pick: HTMLButtonElement;
  importBtn: HTMLButtonElement;
  authBtn: HTMLButtonElement;
  replay: HTMLButtonElement;
  ops: HTMLButtonElement;
  opsBadge: HTMLElement;
  sheet: HTMLDialogElement;
  sheetClose: HTMLButtonElement;
  stats: HTMLElement;
  capitalChips: HTMLElement;
  instrument: HTMLElement;
  tradeList: HTMLElement;
  exportBtn: HTMLButtonElement;
  wipe: HTMLButtonElement;
  libBtn: HTMLButtonElement;
  lib: HTMLDialogElement;
  libClose: HTMLButtonElement;
  libList: HTMLElement;
  corporate: HTMLElement;
  libNote: HTMLElement;
  libImport: HTMLButtonElement;
  libWipe: HTMLButtonElement;
  libDownload: HTMLButtonElement;
  dl: HTMLDialogElement;
  dlClose: HTMLButtonElement;
  dlDone: HTMLButtonElement;
  dlSources: HTMLElement;
  dlLicense: HTMLElement;
  dlForm: HTMLFormElement;
  dlQuery: HTMLInputElement;
  dlResults: HTMLElement;
  dlProgress: HTMLElement;
  dlBar: HTMLProgressElement;
  dlStatus: HTMLElement;
  progress: HTMLElement;
  progressText: HTMLElement;
  scriptPanel: HTMLElement;
  scriptEstado: HTMLElement;
  scriptToggle: HTMLButtonElement;
  scriptCuerpo: HTMLElement;
  scriptLead: HTMLElement;
  scriptJson: HTMLTextAreaElement;
  scriptEjemplo: HTMLButtonElement;
  scriptAplicar: HTMLButtonElement;
  scriptLimpiar: HTMLButtonElement;
  scriptResumen: HTMLElement;
  scriptLista: HTMLElement;
  toast: HTMLElement;
  pwaUpdate: HTMLElement;
  pwaUpdateBtn: HTMLButtonElement;
  views: HTMLElement;
  bottomNav: HTMLElement;
  masMenu: HTMLElement;
  btnMas: HTMLButtonElement;
  btnOpenDiario: HTMLButtonElement;
  btnOpenBiblioteca: HTMLButtonElement;
  btnOpenReferidos: HTMLButtonElement;
  btnOpenPago: HTMLButtonElement;
  cmdk: HTMLElement;
  cmdkInput: HTMLInputElement;
  cmdkList: HTMLElement;
};

/** Resuelve un nodo por id. El marcado es estático: si falta, es un bug de build. */
export function porId<T extends HTMLElement = HTMLElement>(id: string, doc: DocLike = document): T {
  return doc.getElementById(id) as T;
}

/** Escribe texto plano. No interpreta marcado ni acepta `null` accidental. */
export function texto(nodo: { textContent: string | null } | null | undefined, valor: string): void {
  if (nodo) nodo.textContent = valor;
}

export function crearNodos(doc: DocLike = document): Nodos {
  const id = <T extends HTMLElement>(valor: string) => porId<T>(valor, doc);
  return {
    chart: id('chart'),
    empty: id('empty'),
    sym: id('sym'),
    sub: id('sub'),
    file: id<HTMLInputElement>('file'),
    pick: id<HTMLButtonElement>('btnPick'),
    importBtn: id<HTMLButtonElement>('btnImport'),
    authBtn: id<HTMLButtonElement>('btnAuth'),
    replay: id<HTMLButtonElement>('btnReplay'),
    ops: id<HTMLButtonElement>('btnOps'),
    opsBadge: id('opsBadge'),
    sheet: id<HTMLDialogElement>('ops'),
    sheetClose: id<HTMLButtonElement>('opsClose'),
    stats: id('stats'),
    capitalChips: id('capitalChips'),
    instrument: id('instrument'),
    tradeList: id('tradeList'),
    exportBtn: id<HTMLButtonElement>('btnExport'),
    wipe: id<HTMLButtonElement>('btnWipe'),
    libBtn: id<HTMLButtonElement>('btnLib'),
    lib: id<HTMLDialogElement>('lib'),
    libClose: id<HTMLButtonElement>('libClose'),
    libList: id('libList'),
    corporate: id('corporate'),
    libNote: id('libNote'),
    libImport: id<HTMLButtonElement>('libImport'),
    libWipe: id<HTMLButtonElement>('libWipe'),
    libDownload: id<HTMLButtonElement>('libDownload'),
    dl: id<HTMLDialogElement>('download'),
    dlClose: id<HTMLButtonElement>('dlClose'),
    dlDone: id<HTMLButtonElement>('dlDone'),
    dlSources: id('dlSources'),
    dlLicense: id('dlLicense'),
    dlForm: id<HTMLFormElement>('dlForm'),
    dlQuery: id<HTMLInputElement>('dlQuery'),
    dlResults: id('dlResults'),
    dlProgress: id('dlProgress'),
    dlBar: id<HTMLProgressElement>('dlBar'),
    dlStatus: id('dlStatus'),
    progress: id('progress'),
    progressText: id('progressText'),
    scriptPanel: id('scriptPanel'),
    scriptEstado: id('scriptEstado'),
    scriptToggle: id<HTMLButtonElement>('scriptToggle'),
    scriptCuerpo: id('scriptCuerpo'),
    scriptLead: id('scriptLead'),
    scriptJson: id<HTMLTextAreaElement>('scriptJson'),
    scriptEjemplo: id<HTMLButtonElement>('scriptEjemplo'),
    scriptAplicar: id<HTMLButtonElement>('scriptAplicar'),
    scriptLimpiar: id<HTMLButtonElement>('scriptLimpiar'),
    scriptResumen: id('scriptResumen'),
    scriptLista: id('scriptLista'),
    toast: id('toast'),
    pwaUpdate: id('pwaUpdate'),
    pwaUpdateBtn: id<HTMLButtonElement>('pwaUpdateBtn'),
    views: id('views'),
    bottomNav: id('bottomNav'),
    masMenu: id('masMenu'),
    btnMas: id<HTMLButtonElement>('btnMas'),
    btnOpenDiario: id<HTMLButtonElement>('btnOpenDiario'),
    btnOpenBiblioteca: id<HTMLButtonElement>('btnOpenBiblioteca'),
    btnOpenReferidos: id<HTMLButtonElement>('btnOpenReferidos'),
    btnOpenPago: id<HTMLButtonElement>('btnOpenPago'),
    cmdk: id('cmdk'),
    cmdkInput: id<HTMLInputElement>('cmdkInput'),
    cmdkList: id('cmdkList'),
  };
}

/**
 * Contratos entre departamentos.
 *
 * Las features dependen de estas interfaces, nunca de la implementación de
 * otra feature. El orquestador es el único que conoce los objetos reales y los
 * inyecta en este contexto.
 */

import type { ChartWidget } from '@tradecanvas/chart/widget';
import type { AccountSummary, FillEvent, OHLCBar, PaperExecutionAdapter, TradingPosition } from '@tradecanvas/chart';

import type * as Db from '../data/db';
import type { CorporateAction, DatasetRecord } from '../data/db';
import type { InstrumentSpec } from '../data/instruments';
import type { Entitlement, Permisos } from '../shared/entitlement';

import type { Bus } from './bus';
import type { Nodos } from './dom';
import type { Hechos } from './events';
import type { Store } from './state';

/** Todo `src/data/db` es el contrato del almacén; no se envuelve dos veces. */
export type StorePort = typeof Db;

export type EstadoApp = {
  /** Dataset que el chart tiene cargado. `null` mientras no haya activo. */
  dataset: DatasetRecord | null;
  /** Derecho de uso vigente. `null` = lectura (fail-closed). */
  derecho: Entitlement | null;
  /** Vista visible; la navegación manda, el hash solo la refleja. */
  vista: string;
  /** Ajustes corporativos que se aplicarán al próximo archivo importado. */
  pendingCorporate: CorporateAction[];
};

export type ChartHandle = ReturnType<ChartWidget['getChart']>;

/** Tipo de orden del ticket del dock (Paso 2). Sin `type` se entiende a mercado. */
export type TipoOrden = 'market' | 'limit' | 'stop' | 'stopLimit';

/**
 * Intención de la operación (Paso 5): lo que el operador escribió en el
 * ticket antes de enviar. Opcional y solo del diario: no viaja al papel.
 */
export type Intencion = {
  setup?: string;
  invalidacion?: string;
  nota?: string;
};

/**
 * Orden de la cuenta simulada. `quantity` va en unidades del activo.
 * `price` es el precio límite/objetivo (obligatorio salvo a mercado);
 * `stopPrice` solo aplica a stop-limit. `trailingStop` es distancia en precio.
 */
export type OrdenMercado = {
  side: 'buy' | 'sell';
  quantity: number;
  type?: TipoOrden;
  price?: number;
  stopPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  trailingStop?: number;
  /** Intención opcional del ticket (Paso 5), solo para el diario. */
  intencion?: Intencion;
};

export type ResultadoOrden =
  | { ok: true }
  | { ok: false; motivo: string };

export type ChartApi = {
  /** Engancha los controles del gráfico (replay) y el redimensionado. */
  montar(): void;
  /** Carga un dataset y lo deja como activo. */
  cargar(record: DatasetRecord): Promise<boolean>;
  /** Activa un dataset guardado (comando atómico: si falla, conserva el anterior). */
  activar(symbol: string): Promise<boolean>;
  /** Rehace el widget del dataset actual. */
  recargar(): Promise<void>;
  /** Vacía el gráfico sin recargar la página. */
  limpiar(): void;
  widget(): ChartWidget | null;
  chart(): ChartHandle | null;
  paper(): PaperExecutionAdapter | null;
  barras(): readonly OHLCBar[];
  precioMarca(): number;
  /** Precio y hora que usa el replay para la P&L de las abiertas. */
  indiceDesde(time: number): number;
  replayDesdeVisible(): void;
  /** Envía una orden a mercado a la cuenta simulada del gráfico. */
  colocarOrden(orden: OrdenMercado): Promise<ResultadoOrden>;
  /** Resumen de la cuenta simulada (`null` sin papel o sin saldo). */
  cuenta(): AccountSummary | null;
  conectarCaptura(): Promise<void>;
  desconectarCaptura(): void;
  actualizarSubtitulo(record: DatasetRecord): void;
};

export type JournalApi = {
  /** Engancha el diálogo del diario: capital, ficha, exportación, borrado. */
  montar(): void;
  abrir(): void;
  render(): Promise<void>;
  /** Repintado con límite de frecuencia para el replay. */
  renderLimitado(): void;
  refreshBadge(): Promise<void>;
  /** Alta de una operación cerrada: persiste y repinta. */
  registrarFill(event: FillEvent): Promise<void>;
  /** Anota la intención del ticket antes de enviar la orden (Paso 5). */
  anotarIntencion(intencion: Intencion): void;
  /** Repinta el panel del coach; si se pasa el lote, no vuelve a leer el diario. */
  renderCoach(lote?: readonly import('../data/db').TradeRecord[]): Promise<void>;
  ficha(): InstrumentSpec | null;
  usarFicha(spec: InstrumentSpec | null): void;
  /** MFE/MAE de las posiciones abiertas con la vela del replay. */
  actualizarExcursiones(bar: { high: number; low: number }): void;
  /** SL/TP vivos que reporta el gráfico. */
  sincronizarPosiciones(posiciones: readonly TradingPosition[]): void;
  exportar(): Promise<void>;
  borrar(): Promise<void>;
  /** Capital inicial vigente, en divisa de la cuenta. Única fuente de verdad. */
  capital(): number;
  /** Fija el capital (chips del diario y campo del ticket convergen aquí) y emite `capital:changed`. */
  fijarCapital(capital: number): Promise<void>;
  /** Carga el capital y los tipos de cambio persistidos. */
  hidratar(): Promise<void>;
};

export type LibraryApi = {
  montar(): void;
  abrir(): void;
  render(): Promise<void>;
  activar(symbol: string): Promise<void>;
  borrar(symbol: string): Promise<void>;
};

export type DockApi = {
  /** Engancha la barra flotante y su panel de operaciones. */
  montar(): void;
};

export type ScriptApi = {
  /** Engancha el panel del script en la página de replay. */
  montar(): void;
  /** Despliega el panel sobre el gráfico. */
  abrir(): void;
  /** Oculta el panel del script. */
  cerrar(): void;
  /** Valida y simula el script; el resultado se pinta en el panel. */
  aplicar(texto: string): void;
  /** Carga el ejemplo en el panel y lo aplica. */
  ejemplo(): void;
  /** Quita las operaciones dibujadas y limpia el panel. */
  limpiar(): void;
};

export type SourcesApi = {
  montar(): void;
  importar(files: FileList): Promise<void>;
  abrirDescarga(): void;
  abrirMt5(): void;
};

export type EntitlementApi = {
  montar(): void;
  permisos(): Permisos;
  derecho(): Entitlement | null;
  estado(): Promise<Entitlement>;
  /** Relee el derecho, repinta los gates y emite `entitlement:changed`. */
  refrescar(): Promise<void>;
  /** Abre el diálogo de planes y pago (checkout de ATLOS en el navegador). */
  abrirPago(): void;
};

export type ReferidosApi = {
  montar(): void;
  abrir(): void;
};

export type ShellApi = {
  montar(): void;
  /** Navegación, cmdk, home, atajos, PWA y arranque de la vista inicial. */
  iniciar(): Promise<void>;
  vista(nombre: string): void;
  vistaActual(): string;
  toast(mensaje: string): void;
  progreso(texto: string): void;
  ocultarProgreso(): void;
};

export type AuthApi = {
  montar(): void;
  estaRegistrado(): Promise<boolean>;
  login(pwd: string): Promise<boolean>;
  registrar(pwd: string): Promise<{ exito: boolean; frase: string }>;
  cerrarSesion(): void;
  usuarioActual(): string | null;
};

export type AppCtx = {
  /** Reloj inyectable (T4-6): el coach y los tests fijan el tiempo sin tocar `Date.now`. */
  ahora?: () => number;
  dom: Nodos;
  store: StorePort;
  bus: Bus<Hechos>;
  estado: Store<EstadoApp>;
  shell: ShellApi;
  chart: ChartApi;
  journal: JournalApi;
  library: LibraryApi;
  sources: SourcesApi;
  entitlement: EntitlementApi;
  referidos: ReferidosApi;
  script: ScriptApi;
  dock: DockApi;
  auth: AuthApi;
};

/**
 * Cada feature recibe el contexto como función: al construirla todavía puede
 * no existir el resto, y así lee siempre los objetos vivos, no una foto.
 */
export type Dep = () => AppCtx;

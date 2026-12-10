# Módulo App (Contratos y Contexto)

## Descripción General

El módulo **app** define los contratos entre departamentos y el contexto global que fluye a todas las features. Ninguna feature depende de la implementación de otra; todas dependen de las interfaces definidas aquí. El orquestador es el único que conoce los objetos reales y los inyecta en el contexto a través de la función `Dep`.

## Entradas (Inputs)

| Tipo | Descripción |
|------|-------------|
| `AppCtx` | Contexto completo inyectado a cada feature: dom, store, bus, shell, chart, journal, library, sources, entitlement, referidos, script, dock, auth |
| `Dep` | Función `() => AppCtx` que lee siempre los objetos vivos, no una foto estática. Permite que features se construyan antes de que el resto existan. |
| `EstadoApp` | Estado de la app: `dataset` (dataset cargado o null), `derecho` (entitlement vigente o null), `vista` (vista visible), `pendingCorporate` (ajustes corporativos pending) |

## Salidas (Outputs)

| Tipo | Descripción |
|------|-------------|
| `ChartApi` | Superficie del gráfico: `montar`, `cargar`, `activar`, `recargar`, `limpiar`, `widget`, `chart`, `paper`, `barras`, `precioMarca`, `indiceDesde`, `replayDesdeVisible`, `colocarOrden`, `conectarCaptura`, `desconectarCaptura`, `actualizarSubtitulo` |
| `JournalApi` | Superficie del diario: `montar`, `abrir`, `render`, `renderLimitado`, `refreshBadge`, `registrarFill`, `renderCoach`, `ficha`, `usarFicha`, `actualizarExcursiones`, `sincronizarPosiciones`, `exportar`, `borrar`, `capital`, `hidratar` |
| `DockApi` | Superficie de la barra flotante: `montar` |
| `ScriptApi` | Superficie del script: `montar`, `abrir`, `cerrar`, `aplicar`, `ejemplo`, `limpiar` |
| `SourcesApi` | Superficie de fuentes: `montar`, `importar`, `abrirDescarga`, `abrirMt5` |
| `EntitlementApi` | Superficie de permisos: `montar`, `permisos`, `derecho`, `estado`, `refrescar` |
| `ShellApi` | Superficie de navegación y utilidades: `iniciar`, `vista`, `vistaActual`, `toast`, `progreso`, `ocultarProgreso` |
| `AuthApi` | Superficie de auth: `montar`, `estaRegistrado`, `login`, `registrar`, `cerrarSesion`, `usuarioActual` |

## Funciones/Clases Principales

### `AppCtx` type (ports.ts)

Contexto inyectado a cada feature mediante función `Dep`:

```typescript
export type AppCtx = {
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
```

**Por qué `Dep` es una función y no un objeto:**
- Al construir la feature todavía puede no existir el resto
- Siempre lee los objetos vivos, no una foto tomada al montar
- Permite lazy initialization y avoid circular dependencies

### `EstadoApp` type (ports.ts):

```typescript
export type EstadoApp = {
  dataset: DatasetRecord | null;     // Dataset que el chart tiene cargado
  derecho: Entitlement | null;      // Derecho de uso vigente (= null = lectura fail-closed)
  vista: string;                     // Vista visible; la navegación manda, el hash solo la refleja
  pendingCorporate: CorporateAction[]; // Ajustes corporativos que se aplicarán al próximo archivo importado
};
```

### `OrdenMercado` type (ports.ts):

```typescript
export type OrdenMercado = {
  side: 'buy' | 'sell';
  quantity: number;          // Unidades del activo
  stopLoss?: number;         // Precio stop loss (opcional)
  takeProfit?: number;       // Precio take profit (opcional)
};
```

### `ResultadoOrden` type (ports.ts):

```typescript
export type ResultadoOrden =
  | { ok: true }
  | { ok: false; motivo: string };
```

### `ChartApi` type (ports.ts - superficie pública del chart):

Todos los métodos disponibles en `ctx.chart`:

| Método | Descripción |
|--------|-------------|
| `montar(): void` | Composición root, setup de eventos, dock, pips, captura |
| `cargar(record: DatasetRecord): Promise<boolean>` | Cargar dataset y dejar activo |
| `activar(symbol: string): Promise<boolean>` | Activar dataset guardado (atómico) |
| `recargar(): Promise<void>` | Rehacer widget del dataset actual |
| `limpiar(): void` | Vaciar gráfico sin recargar página |
| `widget(): ChartWidget | null` | Obtener el widget de chart |
| `chart(): ChartHandle | null` | Obtener el handle del chart interno |
| `paper(): PaperExecutionAdapter | null` | Obtener el adaptador de ejecución simulada |
| `barras(): readonly OHLCBar[]` | Obtener las barras (velas) actuales |
| `precioMarca(): number` | Obtener el precio de marca actual |
| `indiceDesde(time: number): number` | Buscar índice de barra por tiempo |
| `replayDesdeVisible(): void` | Iniciar replay desde punto visible o salir si ya activo |
| `colocarOrden(orden: OrdenMercado): Promise<ResultadoOrden>` | Enviar orden a cuenta simulada |
| `conectarCaptura(): Promise<void>` | Conectar dibujos del coach |
| `desconectarCaptura(): void` | Desconectar dibujos del coach |
| `actualizarSubtitulo(record: DatasetRecord): void` | Actualizar subtítulo con stats del activo |

### `JournalApi` type (ports.ts - superficie del diario):

| Método | Descripción |
|--------|-------------|
| `montar(): void` | Composición root, event listeners |
| `abrir(): void` | Abrir diálogo del diario |
| `render(): Promise<void>` | Repintar todo el diario |
| `renderLimitado(): void` | Repintado con límite de frecuencia (400ms) |
| `refreshBadge(): Promise<void>` | Actualizar badge de operaciones |
| `registrarFill(event: FillEvent): Promise<void>` | Registrar un fill del adaptador de ejecución |
| `renderCoach(lote?: readonly TradeRecord[]): Promise<void>` | Repintar panel del coach |
| `ficha(): InstrumentSpec | null` | Obtener la ficha del instrumento actual |
| `usarFicha(spec: InstrumentSpec | null): void` | Cambiar ficha (limpia posiciones abiertas) |
| `actualizarExcursiones(bar: { high: number; low: number }): void` | Actualizar MFE/MAE de posiciones abiertas |
| `sincronizarPosiciones(posiciones: readonly TradingPosition[]): void` | Sincronizar SL/TP vivos del chart |
| `exportar(): Promise<void>` | Exportar diario a JSON |
| `borrar(): Promise<void>` | Borrar todo el diario |
| `capital(): number` | Capital inicial vigente |
| `hidratar(): Promise<void>` | Cargar capital y tipos de cambio persistidos |

### `DockApi` type (ports.ts):

```typescript
export type DockApi = {
  montar(): void;
};
```
**Notas:** El montaje inyecta la vista del dock y conecta los callbacks (`alReplay`, `alScript`, etc.) con el contexto global. La barra en sí es Chrome, no lógica compleja.

### `ScriptApi` type (ports.ts):

| Método | Descripción |
|--------|-------------|
| `montar(): void` | Composición root |
| `abrir(): void` | Desplegar panel sobre el gráfico |
| `cerrar(): void` | Ocultar panel del script |
| `aplicar(texto: string): void` | Validar y simular el script |
| `ejemplo(): void` | Cargar ejemplo en el panel y aplicarlo |
| `limpiar(): void` | Quitar operaciones dibujadas y limpiar panel |

### `EntitlementApi` type (ports.ts):

| Método | Descripción |
|--------|-------------|
| `montar(): void` | Composición root |
| `permisos(): Permisos` | Obtener permisos vigentes |
| `derecho(): Entitlement | null` | Obtener derecho completo (null = lectura) |
| `estado(): Promise<Entitlement>` | Obtener derecho asíncrono |
| `refrescar(): Promise<void>` | Releer el derecho, repintar gates, emitir `entitlement:changed` |

### `ShellApi` type (ports.ts):

| Método | Descripción |
|--------|-------------|
| `iniciar(): Promise<void>` | Navegación, cmdk, home, atajos, PWA y arranque de vista inicial |
| `vista(nombre: string): void` | Cambiar vista (naviga por cmdk) |
| `vistaActual(): string` | Vista actualmente activa |
| `toast(mensaje: string): void` | Mostrar toast/aviso |
| `progreso(texto: string): void` | Mostrar barra de progreso |
| `ocultarProgreso(): void` | Ocultar barra de progreso |

### `AuthApi` type (ports.ts):

| Método | Descripción |
|--------|-------------|
| `montar(): void` | Composición root |
| `estaRegistrado(): Promise<boolean>` | Verificar si usuario está registrado |
| `login(pwd: string): Promise<boolean>` | Iniciar sesión |
| `registrar(pwd: string): Promise<{ exito: boolean; frase: string }>` | Registrar nuevo usuario |
| `cerrarSesion(): void` | Cerrar sesión |
| `usuarioActual(): string | null` | Obtener usuario actual |

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/features/chart/` | `ChartApi` es la superficie principal que usa el orchestrator |
| `src/features/journal/` | `JournalApi` es usada por el orchestrator y dock |
| `src/features/dock/` | `DockApi` es la barra flotante que usa el orchestrator |
| `src/script/` | `ScriptApi` es inyectada en `AppCtx` |
| `src/data/db/` | `StorePort` es el contrato del almacén IndexedDB |
| `src/shared/entitlement.ts` | `Entitlement` y `Permisos` types |
| `src/i18n/t.ts` | Todas las claves i18n (`app.*`, `dock.*`, `trade.*`, `dibujos.*`, etc.) |
| `src/app/bus.ts` | `Bus<Hechos>` para eventos entre features |
| `src/app/dom.ts` | `Nodos` tipo para nodos DOM |
| `src/app/events.ts` | Tipos de hechos (`Hechos`) |

## Puntos de Integración

- **Entry point**: `src/main.ts` (o equivalente) crea el contexto `AppCtx` e inyecta todas las APIs
- **Feature injection**: Cada feature recibe `Dep = () => AppCtx` y lee lo que necesita en tiempo de ejecución
- **Event bus**: El `Bus<Hechos>` es el medio de comunicación entre features (no hay imports directos entre features)
- **Auth flow**: `AuthApi` maneja login/registro; el estado de auth afecta `EstadoApp.derecho`
- **Entitlement changes**: Cuando los permisos cambian, se reevaluan gates en dock, journal, coach y chart
- **Dataset changes**: `dataset:changed` event fluye a chart, journal y coach para recalcular
- **Price changes**: `precio:changed` event fluye a dock (actualizarPrecio) y journal (P&L)

## Ejemplos de Uso

### Crear el composition root (main.ts o similar):

```typescript
import { createApp } from './app';

// O llenar ctx manualmente:
const ctx: AppCtx = {
  dom: { /* nodos DOM */ },
  store: { /* store IndexedDB */ },
  bus: new Bus<Hechos>(),
  estado: store, // Store<EstadoApp>
  shell: shellApi,
  chart: crearChart(dep),  // chart/api
  journal: crearDiario(dep), // journal/api
  library: crearLibrary(dep),
  sources: crearSources(dep),
  entitlement: crearEntitlement(dep),
  referidos: crearReferidos(dep),
  script: crearScript(dep),
  dock: crearDock(dep), // dock/api
  auth: crearAuth(dep),
};
```

### Escuchar cambios de dataset:

```typescript
// Cualquier feature puede escuchar:
ctx.bus.on('dataset:changed', (payload) => {
  // payload: { dataset: DatasetRecord | null, motivo: 'carga' | 'borrado' }
  // Reaccionar: cambiar vista, recargar coach, etc.
});
```

### Ver permisos vigentes:

```typescript
const permisos = ctx.entitlement.permisos();
if (permisos.replay) { /* mostrar botón replay */ }
if (permisos.coachVisible) { /* mostrar panel coach */ }
if (permisos.exportar) { /* habilitar botón exportar */ }
```

### Cambiar de vista:

```typescript
// Navegar a una vista por nombre
ctx.shell.vista('replay');     // ir a la vista de replay
ctx.shell.vista('journal');   // ir a la vista del diario
ctx.shell.vista('chart');     // ir a la vista del gráfico

// O obtener la vista actual
const actual = ctx.shell.vistaActual(); // ej: 'replay'
```

## Límites y Conoces

- **Ninguna feature importa de otra feature directamente**: Todas dependen de `AppCtx` y los tipos de `ports.ts`
- **El orchestrador es el "conductor"**: Es el único que conoce objetos reales y los inyecta en `Dep`
- **`Dep` es una función, no un objeto fotografiado**: Permite que features se construyan en cualquier momento
- **Los eventos bus son el patrón de comunicación**: No hay imports circulares entre features
- **`entitlement === null` significa modo lectura (fail-closed)**: Si no hay derecho, el sistema opera en modo conservativo (ocultar features pagas)
- **El estado persiste en IndexedDB**: `EstadoApp.dataset`, instrumentos, drawings, meta, capital, fxRates, etc.
- **El módulo app no contiene lógica de negocio**: Es puramente contratos y contexto
- **Los tipos son la contrato principal**: Los exports de `ports.ts` son la superficie que consumen todas las features

## Relación con otros módulos

```
app/ports.ts (contratos)
    ↑         ↑         ↑         ↑         ↑
chart/      journal/    dock/     script/   shared/
(engine)   (diary)   (floating) (simulator) (utils)
```

Cada feature (chart, journal, dock, script) importa de `ports.ts` los tipos que necesita, pero ningún feature importa de otra feature. El flujo de datos es:
1. `Dep = () => AppCtx` es inyectado en cada feature
2. Cada feature lee lo que necesita en tiempo de ejecución
3. La comunicación entre features es vía `ctx.bus.on/emit`
4. El orchestrator coordina el montaje en orden correcto

## Convenios de Nombrado

- **Types en singular** para tipos de datos (`OrdenMercado`, no `OrdenesMercado`)
- **Verbos para acciones** (`montar`, `abrir`, `cerrar`, `renderizar`, `actualizar`)
- **Adjetivos para estados** (`EstadoApp`, `ConfianzaCoach`, `LecturaCoach`)
- **Eventos en pasado** o con `:change` (`dataset:changed`, `precio:changed`, `entitlement:changed`)
- **Constants i18n** en `src/i18n/claves.ts` y `src/i18n/es.ts`/`src/i18n/en.ts`
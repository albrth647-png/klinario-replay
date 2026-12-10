# Módulo Shell (Marco de la App)

## Descripción General

El **shell** posee el marco navegable: barra superior, vistas, paleta de comandos (⌘K), atajos de teclado, toast, progreso y el arranque de la vista inicial. Es el pegamento visual, no la lógica de negocio: pide a cada feature lo que muestra.

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `index.ts` | Superficie pública: solo exporta `crearShell` |
| `orchestrator.ts` | Navegación por vistas, home, cmdk, atajos, idioma, PWA, arranque inicial |
| `view.ts` | Topbar, home, cmdk, toast, badge de operaciones, idiomas, vistas |

## Entradas (Inputs)

| Tipo | Descripción |
|------|-------------|
| `nombre: string` | Nombre de la vista a activar (`inicio`, `grafico`, `diario`, `biblioteca`, `ajustes`) |
| `mensaje: string` | Texto a mostrar en el toast |
| `texto: string` | Texto de progreso a mostrar |
| `CorporateAction[]` | Ajustes corporativos pendientes (leídos del store al arrancar) |
| `StorageEstimate` | Estimación de uso de almacenamiento (en la home) |

## Salidas (Outputs)

| Tipo | Descripción |
|------|-------------|
| `ShellApi` | Superficie: `montar`, `iniciar`, `vista`, `vistaActual`, `toast`, `progreso`, `ocultarProgreso` |
| `vista:changed` | Evento emitido al cambiar de vista (`{ vista: nombre }`) |
| `resize` (window) | Disparado tras 50ms al entrar en `grafico` para recalcular tamaño del chart |

## Funciones/Clases Principales

### `crearShell(ctx: Dep): ShellApi`

Factory del módulo. Retorna la API pública:

| Método | Descripción |
|--------|-------------|
| `montar(): void` | Engancha botones de navegación, cmdk, hashchange, atajos de teclado, home |
| `iniciar(): Promise<void>` | Arranque: hidrata journal, carga dataset activo, refresca entitlement, vista inicial, SW |
| `vista(nombre): void` | Cambia de vista y emite `vista:changed` |
| `vistaActual(): string` | Devuelve la vista actual (`estado.get().vista`) |
| `toast(mensaje): void` | Muestra un toast |
| `progreso(texto): void` | Muestra texto de progreso |
| `ocultarProgreso(): void` | Oculta el progreso |

### `vista(nombre)`: cambio de vista

```typescript
function vista(nombre: string): void {
  if (!VISTAS.has(nombre)) nombre = 'inicio';
  estado.set({ vista: nombre });
  aplicarVista(dom, nombre);
  bus.emit('vista:changed', { vista: nombre });
  // ... persiste lastView, ajusta hash, resize del chart, render home/diario
}
```

### `iniciar()`: arranque

1. `registrarRecuperacionDeChunks()` + `setupNativeShell()`
2. `journal.hidratar()` + `journal.refreshBadge()`
3. Lee `pendingCorporate` del store y lo pone en el estado
4. Lee `active` del store y carga el dataset elegido con `chart.cargar()`
5. `entitlement.refrescar()` (fail-closed)
6. Vista inicial: hash > última vista guardada > `inicio`
7. `montarSelectorIdioma()`, `iniciarHero3D()`
8. En producción: registra el service worker y engancha el botón de actualización PWA

### `montar()`: eventos de UI

- Botones `.bn-item[data-view]` y `masMenu` → `vista()`
- `btnOpenReferidos`, `btnOpenBiblioteca`, `btnOpenDiario` → abrir modales
- `hashchange` → cambiar vista desde el hash
- Home cards con `data-view`/`data-action` → `vista()` o `pick`
- ⌘K/Ctrl+K → abrir/cerrar cmdk (captura en fase de captura para que el widget no abra su paleta encima)
- Escape / ArrowDown / ArrowUp / Enter → navegación dentro del cmdk
- `idioma` (evento document) → repinta idiomas, home, cmdk, journal y subtítulo del chart

### `montarSelectorIdioma()`

Engancha el `<select id="selectorIdioma">`, pinta idiomas y al cambiar llama a `cambiarIdioma()`.

### `setupNativeShell()`

En plataforma nativa (Capacitor): añade la clase `native` al body y configura el StatusBar (overlay, color, estilo oscuro).

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/app/ports.ts` | `ShellApi`, `Dep` |
| `src/app/dom.ts` | `VISTAS`, `aplicarVista`, `porId` |
| `src/app/bus.ts` | Emisión de `vista:changed` |
| `src/brand/hero3d.ts` | `iniciarHero3D()` en el arranque |
| `src/pwa/actualizacion.ts` | `registrarRecuperacionDeChunks`, `registrarServiceWorker` |
| `src/i18n/t.ts` | `t`, `cambiarIdioma`, `idioma`, `IDIOMAS` |
| `src/features/journal/` | `computeStats`, `formatSigned`, `render`, `renderCoach`, `hidratar`, `refreshBadge`, `capital` |
| `src/features/library/` | `abrir`, `activar` |
| `src/features/sources/` | `abrirDescarga` |
| `src/features/referidos/` | `abrir` |
| `src/features/chart/` | `cargar`, `limpiar`, `actualizarSubtitulo` |
| `src/data/db` | `listDatasets`, `getMeta`, `setMeta`, `CorporateAction` |
| `src/shared/pnl.ts` | `computeStats`, `formatSigned` (vía journal) |

## Puntos de Integración

- **Con Chart**: al arrancar carga el dataset activo (`chart.cargar`); al cambiar a `grafico` dispara `resize`; al cambiar de idioma actualiza el subtítulo.
- **Con Journal**: en `iniciar` hidrata y refresca el badge; al cambiar a `diario` llama a `renderCoach()`; en la home calcula stats.
- **Con Library**: cmdk lista los datasets y `library.activar()` los cambia; los botones abren el modal.
- **Con Sources**: los botones de home y biblioteca abren el panel de descargas.
- **Con Referidos**: `btnOpenReferidos` abre el modal.
- **Con Entitlement**: `entitlement.refrescar()` al arrancar (fail-closed); las features pagas reaccionan por su cuenta al evento `entitlement:changed`.
- **Con PWA**: registra el SW en producción y engancha el botón de actualización.
- **Con Idioma**: el evento `idioma` repinta la UI generada por código.

## Límites y Conoces

- **No calcula datos**: pide a las features (`journal`, `chart`, `library`).
- **La navegación es un comando directo**, no un evento consumido: `vista()` se llama explícitamente.
- **El cmdk se captura en fase de captura** (`addEventListener(..., true)`) para que el widget no abra su paleta encima.
- **Sin `innerHTML` sin escapar**: todo el HTML se genera con funciones de `view.ts`.
- **El botón de licencia** no se gestiona aquí directamente; las features que lo necesitan escuchan `entitlement:changed`.
- **No hay `model.ts`**: la definición de vistas (`VISTAS`) y el render viven en `view.ts`.

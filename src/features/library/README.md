# Módulo Library (Biblioteca de Activos)

## Descripción General

La **biblioteca** lista los activos guardados en el dispositivo y permite verlos, importarlos, descargarlos, borrarlos y cambiar el activo. Es también donde vive el panel de **ajustes corporativos** (splits, dividendos y rollovers) que se aplicarán al próximo archivo importado.

No posee el gráfico: pide el cambio de activo y el orquestador del chart lo aplica con un swap atómico, sin recargar la página.

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `index.ts` | Superficie pública: solo exporta `crearBiblioteca` |
| `orchestrator.ts` | Listar activos, cambiar activo, borrar uno o todos, gestionar ajustes corporativos |
| `view.ts` | Render de la lista (`renderBiblioteca`), del panel corporativo (`renderCorporate`) y de la nota de almacenamiento (`notaAlmacenamiento`) |

## Entradas (Inputs)

| Tipo | Descripción |
|------|-------------|
| `symbol: string` | Símbolo del activo a activar o borrar |
| `CorporateAction[]` | Ajustes corporativos pendientes (`estado.get().pendingCorporate`) |
| `DatasetRecord[]` | Lista de datasets guardados (`store.listDatasets()`) |
| `StorageEstimate` | Estimación de uso de almacenamiento (`navigator.storage.estimate()`) |

## Salidas (Outputs)

| Tipo | Descripción |
|------|-------------|
| `LibraryApi` | Superficie: `montar`, `abrir`, `render`, `activar`, `borrar` |
| `data:cleared` | Evento emitido al borrar todos los activos y el diario |
| `active:changed` | Indirecto: lo emite `chart.activar()` al cambiar de activo |
| `dataset:changed` | Indirecto: lo emite el chart al cargar o limpiar |

## Funciones/Clases Principales

### `crearBiblioteca(ctx: Dep): LibraryApi`

Factory del módulo. Retorna la API pública:

| Método | Descripción |
|--------|-------------|
| `montar(): void` | Engancha botones del diálogo, importación, descarga, borrado y ajustes corporativos |
| `abrir(): void` | Abre el diálogo (`dom.lib.showModal()`) y lo repinta |
| `render(): Promise<void>` | Relee datasets, calcula uso de almacenamiento y repinta lista + corporativos |
| `activar(symbol): Promise<void>` | Cambia el activo vía `chart.activar()`; si falla, no cierra el diálogo |
| `borrar(symbol): Promise<void>` | Borra un dataset; si era el activo, activa el siguiente o limpia el chart |

### `activar(symbol)`: cambio de activo atómico

```typescript
async function activar(symbol: string): Promise<void> {
  if (!symbol || symbol === estado.get().dataset?.symbol) { dom.lib.close(); return; }
  if (!(await chart.activar(symbol))) return;  // si falla, se conserva el activo anterior
  dom.lib.close();
  await render();
}
```

### `borrar(symbol)`: borrado sin dejar estado huérfano

1. Pide confirmación al usuario
2. Borra el dataset del store
3. Si era el activo: activa el primero que quede, o `setMeta('active', '')` + `chart.limpiar()`
4. Repinta la lista

### `borrarTodo()`: borrado total (interno, botón `libWipe`)

Borra todos los datasets, limpia las operaciones del diario, limpia el chart, refresca el badge del diario y emite `data:cleared`.

### `onCorporateClick(event)`: ajustes corporativos

Valida y añade acciones al array `pendingCorporate` persistido en `meta`:

| Tipo | Validación | Campo |
|------|-----------|-------|
| `split` | `ratio > 0` | `ratio` |
| `dividend` | `amount >= 0` | `amount` |
| `rollover` | `adjustment !== 0` | `adjustment` |

Cada acción lleva `id` (`crp-<timestamp>-<aleatorio>`), `type` y `date` (ms desde `YYYY-MM-DDT00:00:00Z`). También permite eliminar una acción pendiente por `data-corpDel`.

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/app/ports.ts` | `LibraryApi`, `Dep` |
| `src/data/db` | `listDatasets`, `deleteDataset`, `clearTrades`, `setMeta`, `CorporateAction` |
| `src/features/chart/` | `chart.activar()` y `chart.limpiar()`: la biblioteca no carga datos |
| `src/features/sources/` | `sources.abrirDescarga()` para el botón de descarga |
| `src/features/journal/` | `refreshBadge()` y `render()` tras borrar todo |
| `src/shared/entitlement.ts` | `permisos().descargar` para el gate de descarga |
| `src/i18n/t.ts` | Claves `dl.*`, `corp.*`, `lib.*` |

## Puntos de Integración

- **Con Chart**: `activar()` delega en `chart.activar(symbol)`; `borrarTodo()` y el borrado del activo llaman a `chart.limpiar()`. La biblioteca nunca crea el widget.
- **Con Sources**: `libImport` dispara `dom.file.click()`, que el importador de `sources` escucha. `libDownload` abre el panel de descargas tras refrescar el entitlement.
- **Con Journal**: al borrar todo se limpian las operaciones y se repintan badge y diario.
- **Con Estado**: los ajustes corporativos viven en `EstadoApp.pendingCorporate` y se persisten en `meta` bajo la misma clave.
- **Gate de descarga**: si `entitlement.permisos().descargar` es falso, muestra `dl.modoLectura`, cierra el diálogo y abre el flujo de auth.

## Límites y Conoces

- **No recarga la página**: el cambio de activo es un comando atómico del chart. Si `chart.activar()` devuelve `false`, el activo anterior se conserva.
- **No conoce el chart ni el journal por dentro**: solo usa sus APIs del contexto (`ctx.chart`, `ctx.journal`).
- **No importa archivos por sí misma**: delega en `features/sources`.
- **El gate de descarga no es un `if` local**: se decide con `entitlement.permisos().descargar`, tras `entitlement.refrescar()`.
- **Los ajustes corporativos no se aplican aquí**: solo se acumulan en `pendingCorporate`; la aplicación ocurre al importar el siguiente archivo.

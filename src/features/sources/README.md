# Módulo Sources (Fuentes de Datos)

## Descripción General

El módulo **sources** es el único punto que conoce los tres caminos de entrada de datos: **importación de archivos locales**, **descargas desde fuentes externas** (Binance, FX Absolute, etc.) y el **bridge de MT5**. Convierte cada entrada en un dataset del store y lo deja listo para que el chart lo active.

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `index.ts` | Superficie pública: solo exporta `crearFuentes` |
| `orchestrator.ts` | Compone los tres caminos y los expone como `SourcesApi` |
| `import.ts` | Importación de archivos locales (`FileList` → dataset) |
| `download.ts` | Panel y ejecución de descargas desde fuentes externas |
| `mt5.ts` | Bridge/diálogo de MT5 |

## Entradas (Inputs)

| Tipo | Descripción |
|------|-------------|
| `FileList` | Archivos CSV elegidos por el usuario (`dom.file.files`) |
| `spec` | Especificación de la fuente a descargar (símbolo, rango, temporalidad) |
| `AbortSignal` | Cancelación de descargas en curso |

## Salidas (Outputs)

| Tipo | Descripción |
|------|-------------|
| `SourcesApi` | Superficie: `montar`, `importar(files)`, `abrirDescarga()`, `abrirMt5()` |
| `DatasetRecord` | Dataset resultante guardado en el store (no se emite evento propio) |
| `dataset:changed` | Indirecto: lo emite el chart al activar el dataset resultante |
| `active:changed` | Indirecto: lo emite el chart al activar el dataset resultante |

## Funciones/Clases Principales

### `crearFuentes(ctx: Dep): SourcesApi`

Factory que instancia los tres caminos una sola vez y los expone:

```typescript
export function crearFuentes(ctx: Dep): SourcesApi {
  const importador = crearImportador(ctx);
  const descargas = crearDescargas(ctx);
  const mt5 = crearMt5(ctx);
  // ...
  return {
    montar,
    importar: (files) => importador.importar(files),
    abrirDescarga: () => descargas.abrir(),
    abrirMt5: () => mt5.abrir(),
  };
}
```

| Método | Descripción |
|--------|-------------|
| `montar(): void` | Engancha `pick`/`importBtn` → `dom.file.click()`, el `change` del input, y el botón `libMt5` |
| `importar(files: FileList): Promise<void>` | Importa archivos vía `import.ts` |
| `abrirDescarga(): void` | Abre el panel de descargas |
| `abrirMt5(): void` | Abre el diálogo del bridge MT5 |

### `montar()`: entrada de archivos

```typescript
dom.pick.addEventListener('click', () => dom.file.click());
dom.importBtn.addEventListener('click', () => dom.file.click());
dom.file.addEventListener('change', () => {
  if (dom.file.files) void importador.importar(dom.file.files);
  dom.file.value = '';   // permite reimportar el mismo archivo
});
```

El botón `libMt5` de la biblioteca se engancha aquí: cierra el diálogo de biblioteca y abre MT5.

### `crearImportador(ctx)` (import.ts)

Lee `FileList`, parsea el CSV (worker `parse.worker`), calcula la calidad (gaps, duplicados, inválidos, desorden), aplica los ajustes corporativos pendientes y guarda el `DatasetRecord` en el store.

### `crearDescargas(ctx)` (download.ts)

Panel de fuentes externas con progreso y cancelación. Gestiona el permiso `descargar` del entitlement y las peticiones con `AbortSignal`.

### `crearMt5(ctx)` (mt5.ts)

Diálogo del bridge MT5 para traer datos desde el terminal.

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/app/ports.ts` | `SourcesApi`, `Dep` |
| `src/app/dom.ts` | `porId` para enganchar `libMt5` |
| `src/data/csv` | `toBars()` para convertir columnas a velas |
| `src/data/db` | Guardado de datasets y `pendingCorporate` |
| `src/data/sources` | Catálogo de fuentes, `DataFeed`, `IndexedDbM1Store` |
| `src/data/instruments` | `inferInstrument`, `normalizeSpec` para la ficha |
| `src/shared/quality.ts` | `qualityNote()` para el aviso de calidad del CSV |
| `src/i18n/t.ts` | Claves `dl.*`, `src.*`, `q.*` |

## Puntos de Integración

- **Con Library**: la biblioteca dispara `dom.file.click()` (importar) y `sources.abrirDescarga()` (descargar), y engancha `libMt5` → `mt5.abrir()`.
- **Con Chart**: al terminar, el dataset se activa con `chart.activar(symbol)`, que emite `dataset:changed` y `active:changed`. Sources no emite eventos propios.
- **Con Data**: toda la lógica de red y normalización vive en `src/data/*`; este módulo solo orquesta.
- **Con Entitlement**: el permiso `descargar` se consulta antes de abrir el panel de descargas.

## Límites y Conoces

- **No pinta la biblioteca ni toca el chart directamente**: solo produce datasets y delega la activación.
- **Toda petición de red respeta `AbortSignal`**: cancelar no deja datasets a medias.
- **No hay datos sintéticos**: si una fuente falla, se conserva el estado anterior.
- **El input de archivo se resetea** (`dom.file.value = ''`) para permitir reimportar el mismo archivo.
- **La calidad del CSV se avisa, no se corrige en silencio**: gaps, duplicados e inválidos se reportan con `qualityNote()`.

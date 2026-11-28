# Fases 2 y 3 — núcleo de orquestación y slices

> Cerradas el **28 de noviembre de 2026** sobre `refactor/orchestrators`
> (base `f27dddd`). Gate del plan: comportamiento idéntico, `check` y
> `verificar.py` verdes, y cero referencias al código movido.

## Fase 2 — núcleo

| Archivo | Qué aporta | Tests |
|---|---|---|
| `src/app/state.ts` | Estado inmutable + `subscribe`, avisos solo si cambia | 5 |
| `src/app/bus.ts` | Bus tipado, errores aislados por oyente | 5 |
| `src/app/dom.ts` | Caché de nodos + `texto()` seguro | 6 |
| `src/app/events.ts` | Hechos con carga tipada (5 hechos) | tipos |
| `src/app/ports.ts` | Contratos de las 6 features y `AppCtx` | tipos |
| `src/app/orchestrator.ts` | Composition root: crea, cablea y arranca | E2E |

`main.ts` pasó de **2.022 líneas** a **11**: solo llama a `createApp()`.

## Fase 3 — slices

### Archivos que **desaparecieron** (no solo se editaron)

| Antes | Ahora |
|---|---|
| `src/app-runtime.ts` (1.984 líneas) | eliminado; su contenido vive en `features/*` |
| `src/app/journal.ts` (138) | `features/journal/model.ts` (`git mv`, historial conservado) |
| `src/license/ui.ts` (494) | `features/license/view.ts` (`git mv`) |

### Dónde vive cada cosa

| Slice | Archivos | Líneas |
|---|---|---|
| Journal | `model.ts`, `view.ts`, `orchestrator.ts` | 756 |
| Chart | `orchestrator.ts` | 283 |
| Library | `view.ts`, `orchestrator.ts` | 260 |
| Sources | `import.ts`, `download.ts`, `mt5.ts`, `orchestrator.ts` | 638 |
| Shell | `view.ts`, `orchestrator.ts` | 517 |
| License | `model.ts`, `view.ts`, `orchestrator.ts` | 635 |

Reglas que ahora se cumplen:

- Ninguna feature importa a otra salvo por su `index.ts` (y solo dos casos:
  `shell` y `library` consumen `computeStats`/`formatDate` del diario).
- `shared` no conoce features; `data`, `license` y `coach` tampoco.
- Los seis `index.ts` exponen solo el factory (y el modelo del diario, que es
  API pública documentada).
- El estado compartido real es `dataset`, `derecho`, `vista` y
  `pendingCorporate`; el resto es interno de cada feature.

### Decisiones

- **Puertas repintadas por hecho**: al cambiar el derecho, cada feature escucha
  `license:changed` y repinta su propia puerta (replay, exportar, descargar,
  coach, captura). La licencia ya no toca nodos de otras pantallas.
- **MFE/MAE en el diario**: las excursiones y el SL/TP los calcula el dueño de
  las posiciones (diario); el gráfico solo le pasa la vela y el estado vivo.
- **`qualityNote` a `shared`**: la usaban biblioteca y fuentes; ahora hay una
  sola copia.
- **Temporalidades a `shared/timeframe.ts`**: gráfico, diario, biblioteca y
  home comparten `tfLabel` y la tabla de minutos.
- **Se mantienen los reloads** de importación, cambio de activo y borrado: son
  la Fase 4, no esta.

## Verificación

| Comprobación | Resultado |
|---|---|
| `npm run check` | EXIT 0 · **644 tests** (59 archivos) |
| Cobertura | 93,89 % líneas · 86,42 % ramas · 93,75 % funciones · 96,78 % sentencias |
| Build | 13,24 s |
| `tools/verificar.py` | EXIT 0 · 0 fallos · 0 errores de consola · 0 violaciones CSP |
| Símbolo malicioso | inerte en biblioteca, cabecera, diario, licencia y buscador |

### Exclusiones de cobertura añadidas (y por qué)

`src/app/orchestrator.ts` (composition root), `features/*/view.ts`,
`features/*/orchestrator.ts`, `features/*/index.ts` (barrels) y el pegamento de
fuentes (`import.ts`, `download.ts`, `mt5.ts`). Todos tocan DOM, worker,
IndexedDB o el puente local. La Fase 5 los prueba con puertos falsos, sube el
umbral por glob (90 % en `model`/`orchestrator`) y retira exclusiones.

## Lo que falta (Fase 4 y 5)

- Sustituir los seis `location.reload()` por los hechos `dataset:changed`,
  `active:changed`, `instrument:changed` y `data:cleared`.
- Swap atómico del widget y limpieza idempotente.
- Tests con `ChartPort` falso y `SourcePort` falso.
- `dependency-cruiser`, ADR y limpieza de exclusiones.

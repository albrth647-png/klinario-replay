# ADR-001 — Núcleo de orquestación y seis features

- **Estado:** aceptada
- **Fecha:** 28-nov-2026
- **Sustituye a:** el monolito `src/main.ts` (1.976 líneas)
- **Plan:** `docs/plan_refactor_orquestadores.md`

## Contexto

`src/main.ts` concentraba arranque, gráfico, diario, biblioteca, fuentes,
marco y licencia. Seis recargas de página resolvían cambios que hoy son estado
en memoria, y no había una frontera que impidiera que una pantalla llamara a la
implementación de otra. El coste se notaba al tocar cualquier flujo: un cambio
en el diario obligaba a leer el arranque entero, y las pruebas solo podían
cubrir funciones puras.

## Decisión

1. **Composition root** en `src/app/orchestrator.ts`. Es el único sitio que
   conoce las implementaciones concretas; crea las dependencias, las monta y
   arranca el marco.
2. **Contratos** en `src/app/ports.ts`. Cada feature recibe `AppCtx` como
   función (`Dep`) para leer siempre objetos vivos, nunca una foto del arranque.
3. **Seis features**: `journal`, `chart`, `library`, `sources`, `shell` y
   `license`. Su única superficie pública es `index.ts`; `view.ts` construye
   marcado y `orchestrator.ts` decide y habla con los puertos.
4. **Hechos por el bus, comandos por llamada directa.** El bus no ejecuta
   negocio: transporta hechos ya consumados (`dataset:changed`,
   `active:changed`, `instrument:changed`, `data:cleared`, `license:changed`,
   `journal:changed`). Cargar un dataset es un comando (`chart.cargar`), no un
   evento.
5. **`src/shared` puro**, sin DOM, IndexedDB ni red. **`src/data`,
   `src/license` y `src/coach`** son dominio compartido y no conocen features.
6. **El coach no es un slice.** Es dominio compartido (`src/coach`) con una
   puerta única (`coachVisible`) y una captura de dibujos que pertenece al
   ciclo de vida del gráfico. Se pinta dentro del diario para no duplicar la
   lectura de operaciones.
7. **Fronteras ejecutables** con `dependency-cruiser` en `npm run check`: una
   feature solo usa otra por su `index.ts`, el núcleo no conoce features y no
   hay ciclos.
8. **Cobertura del 85 %**, no 90 % en el código de cableado. Los orquestadores
   se prueban con puertos falsos; el E2E cubre el camino completo con el widget
   y el navegador reales.

## Consecuencias

- **Buenas:** cada flujo tiene un dueño; cambiar un slice no obliga a leer el
  arranque; los orquestadores se prueban sin navegador (765 pruebas en la
  suite) y el E2E se reserva para lo que de verdad necesita el navegador.
- **Coste:** hay que mantener los contratos de `ports.ts` y el arnés de fakes.
  Un cambio de API de una feature obliga a tocar su contrato y sus dobles.
- **Límites declarados:** las vistas y los asistentes con DOM propio
  (`download`, `mt5`) no se cubren por unidad; se verifican en el E2E. El
  camino del coach con licencia de pago no se prueba en el E2E (requiere una
  licencia firmada), aunque sí su lógica y su puerta.

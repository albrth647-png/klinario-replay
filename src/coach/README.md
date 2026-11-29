# `src/coach` — coach y dibujos del gráfico

> Estado: **implementado** y cableado. Módulo de dominio compartido (no es un
> slice): no tiene DOM propio ni estado global; lo consumen dos features. El
> panel usa el análisis completo (dibujo → inferencia → selección → validación)
> cuando hay dataset; sin serie cae al resumen mínimo del diario.

## Propósito

Convertir las operaciones cerradas y los dibujos del gráfico en un veredicto
(confianza, regla inferida, puertas y acción) y persistir esos dibujos con su
firma geométrica. La selección de parámetros se hace solo con la parte de
calibración; el tramo OOS se reserva para P2.

## Quién lo consume

| Consumidor | Qué usa | Dónde |
|---|---|---|
| `features/journal` | `analizarDibujos()` + `resumirPanel()` → panel `#coachPanel`; `analizarCoach()` como respaldo sin serie | `orchestrator.renderCoach()` |
| `features/chart` | `conectarDibujos()` → store `drawings` | `orchestrator.conectarCaptura()` |

## Reglas de cableado

- **Puerta única**: todo pasa por `license.permisos().coachVisible`. Sin ese
  derecho no se pinta el panel y no se engancha la captura de dibujos.
- **Carga diferida**: el diario y el gráfico importan el coach con `import()`
  solo después de comprobar el derecho; el chunk no viaja al usuario gratuito.
- **Ciclo de vida**: el gráfico conecta la captura después de cargar un dataset
  y la desconecta en `desmontar()`; al cambiar de activo no quedan oyentes del
  anterior y los dibujos se restauran por símbolo.
- **Sin duplicados**: `conectarCaptura()` es idempotente por chart; si el widget
  cambió mientras cargaba, la captura recién creada se descarta.
- **Repintado**: el panel se pinta con el mismo lote de operaciones que el
  diario (una sola lectura de IndexedDB) y se vuelve a evaluar al cambiar el
  derecho.

## Módulos

| Archivo | Responsabilidad |
|---|---|
| `coach.ts` | Resumen mínimo del diario y etiqueta de confianza |
| `captura.ts` | Conexión chart ↔ store de dibujos (alta, movimiento, borrado) |
| `firma.ts`, `geometria.ts` | Huella y geometría de un dibujo |
| `inferir.ts` | Dibujo que mejor explica las entradas |
| `seleccion.ts` | Elección determinista de la combinación de la rejilla usando solo IS |
| `validar.ts`, `azar.ts` | Simulación, puertas, controles y estados |
| `agregador.ts` | Encadena inferencia → selección → validación → hallazgos |
| `hallazgos.ts` | 12 reglas deterministas; devuelve id, impacto y parámetros |
| `panel.ts` | Resume el análisis para que el diario lo pinte |
| `informe.ts` | JSON canónico del §13.2 y hash reproducible (C5) |
| `familias.ts` | Familias F1–F5 y sus rejillas |
| `intencion.ts` | Comprueba `riskReward` y `arrow` declarados |
| `unidades.ts` | Conversión a pips/puntos/dólares (C4a) |
| `pips.ts` | Regla de pips (`coachPipRuler`), medición y barra de estado (C4a) |
| `etiquetas.ts` | Distancia de `trendLine`/`horizontalLine` a la vela actual, sin tocar dibujos |
| `exportar.ts` | PNG de una página y vista imprimible para PDF (C5) |
| `tipos.ts` | Contratos internos |

## Verificación

- Suites propias en `tests/coach*.test.ts` (captura, firma, geometría,
  inferencia, selección, agregador, hallazgos, panel, informe, validación,
  familias, azar, unidades, pips e intención).
- **No verificado en este entorno**: no se pudo ejecutar `tsc`, Vitest ni el
  navegador. La regla y las etiquetas necesitan una comprobación visual real.

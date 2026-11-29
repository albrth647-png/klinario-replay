# `src/coach` — coach y dibujos del gráfico

> Estado: **implementado** y cableado. Módulo de dominio compartido (no es un
> slice): no tiene DOM propio ni estado global; lo consumen dos features.

## Propósito

Convertir las operaciones cerradas en un veredicto breve (confianza, insight y
acción) y persistir los dibujos que el usuario hace en el gráfico, con su firma
geométrica, para poder analizarlos después.

## Quién lo consume

| Consumidor | Qué usa | Dónde |
|---|---|---|
| `features/journal` | `analizarCoach()` → panel `#coachPanel` | `orchestrator.renderCoach()` |
| `features/chart` | `conectarDibujos()` → store `drawings` | `orchestrator.conectarCaptura()` |

## Reglas de cableado

- **Puerta única**: todo pasa por `license.permisos().coachVisible`. Sin ese
  derecho no se pinta el panel y no se engancha la captura de dibujos.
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
| `coach.ts` | Veredicto determinista a partir de operaciones cerradas |
| `captura.ts` | Conexión chart ↔ store de dibujos (alta, movimiento, borrado) |
| `firma.ts`, `geometria.ts` | Huella y geometría de un dibujo |
| `inferir.ts`, `validar.ts`, `familias.ts`, `azar.ts` | Clasificación y validación |
| `tipos.ts` | Contratos internos |

## Verificación

- 8 suites propias en `tests/coach-*.test.ts` (coach, captura, firma, geometría,
  inferencia, validación, familias y azar).
- E2E: el panel aparece visible con texto al abrir el diario con derecho de
  prueba, y la rotación de activos no deja canvas ni capturas duplicadas.

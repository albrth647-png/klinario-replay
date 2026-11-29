# Fase 4 — cero recargas y swap del gráfico

> Cerrada el **28 de noviembre de 2026** sobre `refactor/orchestrators`.
> Gate: ningún `location.reload()` en el flujo de datos, tres cambios de activo
> seguidos sin recargar, sin canvas ni oyentes duplicados y E2E verde.

## Qué cambió

### Las seis recargas, una por una

| Antes (recarga) | Ahora (comando + hecho) |
|---|---|
| Importar archivos | `chart.activar(activo)` + `library.render()`; el gráfico emite `dataset:changed` |
| Activar otro activo | `chart.activar(symbol)`; meta `active` y `active:changed` tras cargar |
| Borrar el activo en uso | `chart.activar(siguiente)` o `chart.limpiar()` si no queda ninguno |
| Borrar todos los activos | `chart.limpiar()` + `journal.render()` + `data:cleared` |
| Cambiar la sesión del instrumento | El diario emite `instrument:changed`; el gráfico lo consume y `recargar()` |
| Elegir activo desde ⌘K | `library.activar(symbol)` |

Queda **una sola** recarga legítima: la del service worker al aplicar una versión
nueva (`src/pwa/actualizacion.ts`). La vigila `tests/sin-recargas.test.ts`.

### Ciclo de vida del widget

`cargar(record)` separa lo falible de lo definitivo:

1. **Preparación** (puede fallar): velas, ficha guardada o inferida.
2. Si falla → `return false` y el chart anterior sigue vivo, con sus datos.
3. **Desmontaje + creación** (síncrono, ya no falla): `desconectarCaptura()` →
   `disconnectExecution()` → `widget.destroy()` → nuevo `ChartWidget`.

`activar(symbol)` es el comando atómico: comprueba que el dataset exista, carga,
fija `meta.active` y emite `dataset:changed` + `active:changed`. `limpiar()`
deja el estado vacío real (cabecera, subtítulo y `#empty`) sin recargar.
`recargar()` rehace el dataset actual (sesión nueva) y lo pide el gráfico al oír
`instrument:changed`: el diario ya no conoce al gráfico.

## Hallazgos de cableado (corregidos)

| Hallazgo | Efecto | Arreglo |
|---|---|---|
| Ctrl+K abría **también** la paleta del widget | Su backdrop tapaba la cabecera y bloqueaba clics | El atajo se captura en `document` y hace `stopPropagation` |
| El panel del coach solo se pintaba al cambiar la licencia | Con plan de pago quedaba oculto al abrir el diario | `render()` llama a `renderCoach(trades)` (misma lectura de IndexedDB) |
| Texto «Cambiar la sesión recarga el gráfico» | Mentía tras la Fase 4 | i18n `ops.ajusta` → «rehace el gráfico» (es/en) |
| READMEs declaraban consumos de hechos que no existían | Documentación falsa sobre `chart:ready`, `trade:closed`… | Corregidos a los seis hechos reales y su dirección |

## Auditoría del coach

- Sigue siendo **módulo de dominio** (`src/coach`), no un slice: no tiene DOM ni
  estado propio. Lo consumen `journal` (veredicto) y `chart` (dibujos).
- Puerta única: `license.permisos().coachVisible`. En prueba y lectura es
  **falso por diseño** (documentado en `docs/plan_coach_determinista.md`); el
  E2E comprueba que el panel queda oculto en prueba.
- La captura se conecta tras cada carga y se desconecta en `desmontar()`: los
  dibujos se restauran por símbolo y no quedan oyentes del widget anterior.
- 8 suites propias (`tests/coach-*.test.ts`), incluidas las de `coachVisible`
  falso y verdadero. Nuevo `src/coach/README.md` con el cableado.
- Límite declarado: el camino con licencia de pago no se recorre en el E2E
  (haría falta un token firmado); lo cubren entitlement, gates y captura.

## Verificación

| Comprobación | Resultado |
|---|---|
| `tsc --noEmit` (src y tests) | EXIT 0 |
| `npm run check` | EXIT 0 · **645 tests** (60 archivos) |
| Cobertura | 93,89 % líneas · 86,42 % ramas · 93,75 % funciones · 96,78 % sentencias |
| `tools/verificar.py` | EXIT 0 · 0 fallos · 0 errores de consola · 0 violaciones CSP |
| §9 nueva | 3 activos rotados · canvas estable en 2 · `__sinRecarga` vivo · sesión rehecha |
| Guarda nueva | `tests/sin-recargas.test.ts` |

## Pendiente (Fase 5)

- Tests de `chart`/`library`/`sources` con puertos falsos (fallo a mitad de carga,
  doble destroy, importación sin red).
- Umbrales de cobertura por glob (90 % en `model`/`orchestrator`) y retirada de
  exclusiones.
- Fronteras con `dependency-cruiser` y ADR del swap.
- E2E del coach con licencia de pago si se añade un fixture firmado.

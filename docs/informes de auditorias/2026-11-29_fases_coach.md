# Coach determinista — cierre de Fases 1, 2 y 3

> Fecha: 29 de noviembre de 2026.
> Base: `docs/plan_coach_determinista.md` y auditoría contra el código real.
> Estado de verificación: **ejecutada** el 30 de noviembre de 2026. `npm run check`
> (build, `tsc`, typecheck de tests, coverage y fronteras) en verde. Queda
> pendiente la comprobación visual en navegador de C4a/C5.

## 1. Qué se corrigió en la Fase 1

| Hallazgo | Corrección |
|---|---|
| F5/rectángulo no se podía inferir ni validar | `geometria.ts` calcula `anchoATR`; `inferir.ts` evalúa borde bajo para largos y alto para cortos; `validar.ts` usa la anchura como stop y el borde opuesto como objetivo. |
| P3 podía “pasar” con costes desconocidos | `OpcionesValidacion.costes` es obligatorio (`number \| null`). `null` ⇒ P3 `no_aplicable`, motivo `costes_desconocidos` y estado máximo `orientativo`. |
| El bootstrap medía el diario, no la regla | Se remuestrean los `r` de las operaciones simuladas de la regla. El diario queda para P1 y el conteo de hallazgos. |
| La intención declarada no se comprobaba | Nuevo `intencion.ts` para `riskReward` y `arrow`, con tolerancia de 0,5 ATR y mínimo de 5 operaciones. |
| Fórmula de costes duplicada | `costeDeOperacion()` reutiliza `costePorLado()` y `comisionTotal()`; además sanea fichas con valores inválidos. |

Tests afectados: `coach-geometria`, `coach-inferir`, `coach-validar`,
`coach-intencion` e `instruments`.

## 2. Fase 2 — selección, agregador y panel

### Selección (`src/coach/seleccion.ts`)

- Evalúa la rejilla de la familia con `simularRegla`.
- Ordena por **expectancy IS**, profit factor IS, operaciones IS y orden de la
  rejilla.
- **No usa OOS para elegir**: el OOS se reserva para P2. Así la puerta no es
  decorativa.
- Si ninguna combinación llega a 5 operaciones IS, usa la que más tenga;
  `muestraCorta` queda marcado. Si no hay ninguna con operaciones, devuelve
  `null`.

### Agregador (`src/coach/agregador.ts`)

Encadena:

```
dibujos + operaciones + velas
  → inferir()
  → seleccionarParametros()
  → validarRegla()
```

Devuelve `inferencia`, `dibujo`, `seleccion`, `regla` y `veredicto`. Si falta
cualquiera de las piezas, explica el motivo (`sin_dibujos`, `sin_regla`,
`sin_parametros`) y no emite un veredicto inventado.

### Panel (`src/coach/panel.ts` y diario)

- `resumirPanel()` convierte el análisis en datos para la UI.
- `renderCoach()` usa el análisis completo cuando hay dataset y barras; sin
  serie conserva el resumen mínimo del diario.
- Filtra operaciones por símbolo y calcula el coste con la ficha del instrumento.
- Cachea por símbolo, temporalidad, últimas barras, últimas operaciones, dibujos
  y campos de coste. Sin esa caché, el replay repetiría la rejilla y los
  remuestreos cada 400 ms.
- Textos nuevos en `es.ts` y `en.ts` para los estados y los casos sin dibujo,
  sin regla y sin parámetros.

## 3. Fase 3 — informe y puerta comercial

### Informe (`src/coach/informe.ts`)

- Construye el JSON canónico del §13.2: motor, datos, dibujo, firma, inferencia,
  puertas, estado, métricas, hallazgos, seed y hash.
- `hashDatos` y `hashDibujo` se calculan por separado.
- El hash final usa `hashCanonico` y **excluye `creado`**: el mismo análisis
  produce el mismo hash otro día.
- Los hallazgos se ordenan por id para que el hash no dependa del orden de
  entrada.
- Sin veredicto, regla o dibujo devuelve `null`.

### Carga diferida (C5)

- El diario ya no importa estáticamente `analizarCoach`, `analizarDibujos` ni
  `resumirPanel`: los carga con `import()` después del gate `coachVisible`.
- El gráfico ya no importa estáticamente `conectarDibujos`; lo carga con
  `import()` solo cuando hay derecho y dataset.
- Consecuencia buscada: el chunk del coach no se descarga para prueba/lectura.
- **No verificado en build**: falta ejecutar `npm run check` e inspeccionar
  `dist/`.

### C4 — hallazgos y plantillas

- `hallazgos.ts` implementa las 12 reglas H-01…H-12 con datos puros: id,
  impacto, muestra y parámetros. No redacta ni toca el DOM.
- Las plantillas viven en `es.ts` y `en.ts`; el panel escapa los valores y las
  pinta en `#coachHallazgos`.
- Máximo 3 hallazgos, ordenados por impacto absoluto y desempatados por id.
  H-11, cuando aparece, es el único. Con 5–9 operaciones el veredicto ya limita
  la lista a uno.
- El agregador calcula además las métricas brutas (H-05) y las variantes de
  entrada/salida (H-07/H-09) sin reoptimizar la rejilla.
- El diario pasa `entry`, `stopLoss`, `mfe`, `risk`, `r` y la ficha del
  instrumento; sin ese cableado H-02/H-03 no podrían dispararse y las unidades
  serían genéricas.
- `informe.ts` incluye los hallazgos del análisis por defecto y acepta un
  `referido` opcional que **no entra en el hash**.
- El `.lic` acepta `motor` opcional; el emisor lo firma con `--motor`.

### C4a

`src/coach/unidades.ts` convierte precio a pips/puntos/dólares y tiene tests.
La herramienta visual está implementada en `src/coach/pips.ts` como plugin
`coachPipRuler` (`registerDrawingTool`), con etiquetas superpuestas para
`trendLine`/`horizontalLine` (`src/coach/etiquetas.ts`) y un ítem de barra de
estado. Todo se instala solo con `coachVisible` y carga diferida.

Limitación: no se validó visualmente en el widget real; el terminal no permitió
ejecutar el build ni el navegador.

### C5 UI

`src/coach/exportar.ts` compone el PNG y la vista imprimible para PDF; el botón
`#coachExportar` ya está cableado en el diario. Antes de exportar se guarda el
informe en `coach_informes` y su índice. La captura usa `chart.screenshotBlob()`.

Sin validación visual en navegador real; pendiente de comprobar en un build.

## 4. Archivos tocados o añadidos

Nuevos:

- `src/coach/intencion.ts`
- `src/coach/seleccion.ts`
- `src/coach/agregador.ts`
- `src/coach/panel.ts`
- `src/coach/hallazgos.ts`
- `src/coach/informe.ts`
- `tests/coach-hallazgos.test.ts`
- `tests/coach-intencion.test.ts`
- `tests/coach-seleccion.test.ts`
- `tests/coach-agregador.test.ts`
- `tests/coach-panel.test.ts`
- `tests/coach-informe.test.ts`
- `src/coach/exportar.ts`
- `src/coach/pips.ts`
- `src/coach/etiquetas.ts`
- `tests/coach-pips.test.ts`

Modificados:

- `src/coach/geometria.ts`
- `src/coach/inferir.ts`
- `src/coach/validar.ts`
- `src/coach/README.md`
- `src/data/instruments.ts`
- `src/features/journal/orchestrator.ts`
- `src/features/chart/orchestrator.ts`
- `src/license/types.ts`
- `src/license/token.ts`
- `tools/generar-licencia.mjs`
- `index.html`
- `src/styles.css`
- `src/i18n/es.ts`
- `src/i18n/en.ts`
- `tests/coach-geometria.test.ts`
- `tests/coach-inferir.test.ts`
- `tests/coach-validar.test.ts`
- `tests/instruments.test.ts`
- `docs/plan_coach_determinista.md`

## 5. Decisiones que conviene recordar

1. **IS elige, OOS juzga.** La rejilla nunca se ordena por el tramo OOS.
2. **Coste desconocido no es coste cero.** `null` desactiva P3 y baja el estado
   máximo a `orientativo`.
3. **La confianza mide la regla simulada**, no el resultado del diario.
4. **Un rectángulo se opera en una dirección** (la mayoritaria de las
   operaciones explicadas). Un rango de dos lados sigue siendo un límite.
5. **El informe no incluye la hora en el hash.** La hora se muestra, no altera
   la reproducibilidad.
6. **El coach se carga después del gate.** Los tipos se importan con `import
   type`; el código, con `import()`.

## 6. Verificación ejecutada

Comando único de cierre:

```bash
npm run check   # build + typecheck:tests + test:coverage + fronteras
```

Resultado:

- `tsc --noEmit` y build de Vite: **OK**.
- `tsc -p tsconfig.test.json --noEmit`: **OK**.
- Vitest con coverage: **927/927 tests en 82 archivos**, sin errores no gestionados.
- `depcruise`: **0 violaciones** (117 módulos).
- Suites del coach: `tests/coach*.test.ts` + `tests/orquestador-diario-coach.test.ts`.

Riesgos estáticos que se revisaron: mapeo de velas y dibujos en `renderCoach`,
imports dinámicos de journal/chart, `vi.mock` con `import()` en `captura`,
cobertura de `seleccion.ts`/`agregador.ts`/`panel.ts`/`informe.ts` y separación
del chunk del coach del bundle inicial.

Sigue pendiente la comprobación visual real (regla de pips, etiquetas, barra de
estado y exportación PNG/PDF con los toques marcados).

## 7. Lo que sigue

1. **C4a/C5 visual en navegador** — regla de pips, etiquetas, barra de estado y
   exportación con los toques marcados sobre la captura.
2. ~~**Presupuesto de análisis**~~ — medido: `analizarDibujos` con 199
   operaciones y 2.000 velas tarda ~0,51 s en frío y ~0,23–0,28 s en caliente
   (Node 22, este equipo). Falta repetirlo en un móvil de gama baja.
3. **Prioridad del plan declarado** — decidir si `riskReward`/`arrow` debe mandar
   sobre la regla inferida cuando el usuario tiene ambos. Hoy la inferencia
   conserva el foco y el plan solo se pinta si es la única regla.

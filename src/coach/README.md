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

## Capa de coaching v2: estado, foco y bucle

El motor actual responde **«¿qué pasó?»**. Esta capa responde **«¿qué te digo
ahora, qué espero de ti y cuándo vuelvo?»**. No sustituye al motor: lo consume.

### Bucle cerrado y acotado

La política **no es un `while (true)`**: se evalúa en un solo paso por evento
(operación cerrada, dataset cargado, feedback del usuario) y termina siempre. No
hay bucle que acotar, así que no hay presupuesto de pasos; las guardas que sí
existen son:

- **Sin progreso**: si el hash del análisis y la clave del foco no cambian, no
  se vuelve a escribir ni a pintar; se devuelve silencio.
- **Cooldown**: un foco reevaluado con el mismo hash no genera un aviso nuevo.
- **Cortacircuitos**: un fallo de lectura o de persistencia no se cachea; se
  reintenta en el siguiente repintado. Tras 3 fallos consecutivos el coach se
  bloquea 60 s, el panel queda en silencio y el estado persiste
  `fallosConsecutivos` y `bloqueadoHasta`. Leer el estado durante el bloqueo no
  cuenta como éxito, así que no lo desbloquea antes de tiempo.
- **Timeout/cancelación**: cualquier trabajo asíncrono futuro (LLM, red) debe
  llevar `AbortSignal` y un plazo; el análisis determinista actual no lo necesita.
- **Salida segura**: si no hay foco, el resultado es `null` y el panel no inventa
  una tarjeta. El silencio es una salida válida.

### `CoachEstado`

Se guarda por símbolo en IndexedDB, en `meta['coach-estado:<símbolo>']`:

```ts
type CoachEstado = {
  version: 1;
  simbolo: string;
  ultimoHash: string;
  actualizado: number;
  foco: FocoCoach | null;
  ocultos: Record<string, number>;   // clave de variante -> hasta (epoch ms)
  feedback: Record<'util' | 'no_util' | 'ya_sabia', number>;
  fallosConsecutivos: number;
  bloqueadoHasta: number;
};
```

`FocoCoach` guarda `clave`, `tipo`, `hallazgoId`, `muestra`, `params`, `desde` y
`criterio` (`datos`, `riesgo`, `ejecucion`, `regla`, `refuerzo`). No guarda
frases: el texto se compone con `t()`/`tn()` al pintar.

### Política de foco

Una sola decisión por evaluación, en este orden:

| Prioridad | Situación | Foco |
|---|---|---|
| 1 | Sin dibujos | `sin_dibujos` |
| 2 | Sin regla inferida | `sin_regla` |
| 3 | Sin parámetros suficientes | `sin_parametros` |
| 4 | Riesgo/costes/stop | Hallazgo de riesgo (H-05, H-02, H-04…) |
| 5 | Patrón de ejecución | Hallazgo de mayor impacto no oculto |
| 6 | Regla válida sin problemas | `refuerzo` |
| 7 | Nada nuevo | `null` (silencio) |

Los hallazgos ocultos por feedback se saltan hasta su fecha de reaparición. Un
foco conserva su `desde` mientras la clave no cambie, para poder mostrar
progreso en lugar de reiniciar la conversación.

### Feedback y reaparición

- **Útil**: sube el contador y elimina la ocultación de esa variante.
- **No útil** y **ya lo sabía**: ocultan **esa variante concreta** durante 30 días.
  No silencian el detector entero.
- Al descartar, la tarjeta desaparece **en ese análisis**: no se encadena otra
  distinta como respuesta al clic. La variante oculta se salta en la siguiente
  evaluación, sin reejecutar la rejilla de C3.
- Pasados los 30 días, la variante puede volver a aparecer si el patrón sigue vivo.

### Referencias que justifican esta capa

- **TradesViz AI Coach Trading Review (2026)**: checks deterministas, ranking por
  impacto, evidencia por tarjeta, feedback por variante y reaparición a 30 días.
- **`philippe-ths/ai-running-coach`**: sustrato determinista + memoria dividida +
  learning loop que mide qué consejo aplicó el usuario.
- **MiPP (2026)**: proactividad conservadora, breve, reversible, con procedencia,
  cooldowns y no iniciar si faltan inputs.
- **OpenAI Cookbook, personalización (2026)**: notas de sesión que se consolidan
  en memoria durable, separando usuario y sesión.
- **Annals of Behavioral Medicine (2026)**: goal setting, tracking, feedback y
  personalización; autonomía y tono positivo.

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
| `estado.ts` | Estado por símbolo, hash, foco, feedback y guardas de bucle |
| `informe.ts` | JSON canónico del §13.2 y hash reproducible (C5) |
| `familias.ts` | Familias F1–F5 y sus rejillas |
| `intencion.ts` | Comprueba `riskReward` y `arrow` declarados; `agregador.ts` lo ejecuta aunque no haya regla inferida |
| `unidades.ts` | Conversión a pips/puntos/dólares (C4a) |
| `pips.ts` | Regla de pips (`coachPipRuler`), medición y barra de estado (C4a) |
| `etiquetas.ts` | Distancia de `trendLine`/`horizontalLine` a la vela actual, sin tocar dibujos |
| `exportar.ts` | PNG de una página y vista imprimible para PDF (C5) |
| `tipos.ts` | Contratos internos |

## Verificación

- Suites propias en `tests/coach*.test.ts` (captura, firma, geometría,
  inferencia, selección, agregador, hallazgos, panel, informe, validación,
  familias, azar, unidades, pips e intención).
- `npm run check` (build, `tsc`, typecheck de tests, coverage y fronteras) en
  verde.
- Presupuesto de análisis medido en local (Node 22, Vitest): `analizarDibujos`
  con 199 operaciones y 2.000 velas tarda **~0,51 s en frío** y **~0,23–0,28 s
  en caliente**. El objetivo del plan era ≤ 3 s. No se midió en un móvil de
  gama baja.
- La exportación anota los toques como barras concretas («Toques del dibujo: 3
  · barras #2, #8, #9»). **No se pintan marcadores sobre la captura**: la
  librería del gráfico no expone la conversión de tiempo/precio a píxeles.
- Comprobado visualmente en Chromium (Playwright) con el marcado real: el panel
  (tarjeta, frase, exportación y botones de feedback) y el PNG del informe. Ahí se
  corrigieron la firma técnica que se colaba en la frase, el id interno del dibujo,
  la acción duplicada y la concordancia del resto.
- Queda pendiente la comprobación visual sobre la app con licencia y dataset: la
  regla de pips, las etiquetas, la barra de estado y la persistencia del gráfico al
  recargar.
- Cuando el usuario declara un `riskReward`/`arrow` **y** además hay una regla
  inferida, la inferencia conserva el foco y el plan declarado solo se pinta si
  es la única regla. Darle prioridad es una decisión de producto pendiente.

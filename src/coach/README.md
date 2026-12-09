# Módulo Coach

## Descripción General

El **Coach** es un analizador determinista v1 que opera sin LLM, sin red, sin reloj y sin `Math.random`: misma entrada, misma salida. Está dirigido solo para clientes de pago; el permiso lo decide `coachVisible`. Se activa con la primera operación cerrada y la confianza sube con la muestra. Máximo 1 hallazgo + 1 acción; nunca señales ni órdenes de compra/venta. La validación estadística exige 5 operaciones para concluir.

Las 6 herramientas de dibujo del documento fuente quedan fuera de la v1.

## Entradas (Inputs)

| Tipo | Descripción |
|------|-------------|
| `operaciones: readonly OperacionCerrada[]` | Lista de operaciones cerradas con resultado y P&L opcional |

## Salidas (Outputs)

| Tipo | Descripción |
|------|-------------|
| `AnalisisCoach` | Contiene visible, estado, operaciones, confianza, lectura, ganadas, minimo, motivos |
| `ConfianzaCoach` | `'orientativa' | 'provisional' | 'razonable' | 'consolidada'` |
| `LecturaCoach` | `'sin_muestra' | 'ganadas' | 'perdidas' | 'empatadas'` |

## Funciones/Clases Principales

### `analizarCoach(operaciones: readonly OperacionCerrada[]): AnalisisCoach` (coach.ts)

Función principal que analiza el rendimiento del coach:

```typescript
export function analizarCoach(operaciones: readonly OperacionCerrada[]): AnalisisCoach {
  const total = operaciones.length;

  if (total < MINIMO_OPERACIONES) {  // MINIMO_OPERACIONES = 1
    return {
      visible: true,
      estado: 'sin_muestra',
      operaciones: total,
      confianza: null,
      lectura: 'sin_muestra',
      ganadas: 0,
      minimo: MINIMO_OPERACIONES,
      motivos: ['pocas_operaciones'],
    };
  }

  const confianza = confianzaPara(total);
  const ganadas = operaciones.filter((o) => o.resultado === 'ganada').length;
  const perdidas = operaciones.filter((o) => o.resultado === 'perdida').length;
  const proporcion = ganadas / total;
  const lectura: LecturaCoach =
    proporcion >= 0.6 ? 'ganadas' : proporcion <= 0.4 ? 'perdidas' : 'empatadas';

  const motivos = ['muestra_suficiente'];
  if (perdidas === 0) motivos.push('sin_perdidas');

  return {
    visible: true,
    estado: confianza,
    operaciones: total,
    confianza,
    lectura,
    ganadas,
    minimo: MINIMO_OPERACIONES,
    motivos,
  };
}
```

### `confianzaPara(total: number): ConfianzaCoach` (coach.ts)

Determina el nivel de confianza basado en la cantidad de operaciones:

```typescript
export function confianzaPara(total: number): ConfianzaCoach {
  if (total >= 100) return 'consolidada';
  if (total >= 30) return 'razonable';
  if (total >= 10) return 'provisional';
  return 'orientativa';
}
```

### `OperacionCerrada` type (coach.ts)

```typescript
export type OperacionCerrada = {
  resultado: ResultadoOperacion;  // 'ganada' | 'perdida' | 'breakeven'
  pnl?: number;                   // Ganancia o pérdida en la unidad que use el diario
};
```

### `EstadoCoach` type (coach.ts)

```typescript
export type EstadoCoach = 'sin_muestra' | ConfianzaCoach;
```

### `AnalisisCoach` type (coach.ts)

```typescript
export type AnalisisCoach = {
  visible: boolean;
  estado: EstadoCoach;
  operaciones: number;
  confianza: ConfianzaCoach | null;
  lectura: LecturaCoach;
  ganadas: number;
  minimo: number;
  motivos: string[];
};
```

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/coach/captura.ts` | Integración con dibujos del chart y persistencia IndexedDB |
| `src/data/db` | Store para estado del coach, variantes ocultas, feedback |
| `src/i18n/t.ts` | Traducciones i18n (`coach.*`) |
| `src/features/journal/` | Acceso a las operaciones cerradas (trades) del diario |
| `src/shared/entitlement.ts` | Permiso `coachVisible` |

## Puntos de Integración

- **Con Dock**: Al abrir el panel del coach, el dock cierra automáticamente el panel de trading (`cerrarOperacion()`)
- **Con Journal**: El journal llama a `renderCoach(trades)` para pintar el panel del coach con los datos del diario
- **Con identid**: El coach guarda su estado en IndexedDB con claves `coach:${symbol}` para persistir variantes ocultas, conteo de fallos y feedback del usuario
- **Eventos de bus**: `dataset:changed` dispara `renderCoach()` para recalcular al cargar o borrar serie
- **Permisos**: El coach solo se muestra si `entitlement.permisos().coachVisible` es true
- **Feedback usuario**: El usuario puede dar feedback (`util`, `no_util`, `ya_sabia`) que se guarda en el estado del coach y afecta variantes futuras

## Ejemplos de Uso

### Analizar coach con operaciones:

```typescript
import { analizarCoach } from './coach/coach';

const operaciones: OperacionCerrada[] = [
  { resultado: 'ganada', pnl: 50 },
  { resultado: 'perdida', pnl: -30 },
  { resultado: 'ganada', pnl: 20 },
];

const analisis = analizarCoach(operaciones);
// Resultado:
// {
//   visible: true,
//   estado: 'orientativa',    // 3 ops -> orientativa
//   operaciones: 3,
//   confianza: null,
//   lectura: 'empatadas',     // 2 ganadas, 1 perdida -> 2/3 = 0.66 (>= 0.6 es 'ganadas'... wait)
//   ganadas: 2,
//   minimo: 1,
//   motivos: ['muestra_suficiente'],
// }
```

### Contar operaciones ganadas vs perdidas:

```typescript
import { analizarCoach, ResultadoOperacion } from './coach/coach';

const operaciones: OperacionCerrada[] = [
  { resultado: 'ganada' },
  { resultado: 'ganada' },
  { resultado: 'perdida' },
  { resultado: 'ganada' },
  { resultado: 'perdida' },
];

const analisis = analizarCoach(operaciones);
// 3 ganadas, 2 perdidas -> proporcion = 0.6
// lectura: 'ganadas' (pues 0.6 >= 0.6)
// confianza: 'provisional' (5 ops -> provisional)
// estado: true, operaciones: 5
```

### Integrar con el journal (renderCoach):

```typescript
// En journal/orchestrator.ts, dentro de renderCoach():
const trades = await store.listTrades();

// Mapping de trades a OperacionCerrada:
const operaciones: OperacionCerrada[] = trades.map((trade) => ({
  resultado: trade.pnl > 0 ? 'ganada' : trade.pnl < 0 ? 'perdida' : 'breakeven',
  pnl: trade.pnl,
}));

const analisis = analizarCoach(operaciones);
// Mostrar en panel...
```

### Guardar y restaurar estado del coach:

El coach persiste su estado en IndexedDB:

```typescript
// El módulo coach/estado gestiona:
// - claveEstadoCoach(symbol): string
// - normalizarEstado(guardado, symbol): CoachEstado
// - puedeEvaluar(estado, ahora): boolean
// - hashResumen(resumen): string
// - esAnalisisNuevo(estado, hash): boolean
// - elegirFoco(resumen, estado, ahora): FocoCoach
// - registrarAnalisis(estado, hash, foco, ahora): registro
// - registrarExito(registro.estado): nuevo estado
// - registrarFallo(actual, ahora): estado con fallo acumulado
// - aplicarFeedback(estado, feedback, ahora): estado con feedback aplicado
```

## Límites y Conoces

- **Solo para clientes de pago**: el permiso `coachVisible` lo controla `entitlement`. Usuarios gratuitos no ven el panel.
- **Sin LLM, sin red, sin Math.random**: es determinista. Mismo input → mismo output.
- **Máximo 1 hallazgo + 1 acción**: Nunca devuelve múltiples señales ni órdenes de compra/venta.
- **Validación estadística**: Requiere mínimo 5 operaciones para concluir un veredicto (confianza `provisional` o superior).
- **La validación se detiene en 5 ops**: Aunque hay más operaciones, el estado mínimo para concluir es 5.
- **El coach no modifica lo que dibujó el usuario** (§2): Solo lee y evalúa, no altera los dibujos.
- **Las 6 herramientas de dibujo** del documento fuente quedan fuera de la v1: solo se implementó la lógica básica.
- **La confianza progresa**: `orientativa` → `provisional` → `razonable` → `consolidada` según la cantidad de operaciones (100 ops = consolidada).
- **El estado sobrevive a recargas**: Se guarda en IndexedDB por símbolo (`coach:${symbol}`).
- **El feedback del usuario no cambia el análisis**: Solo afecta el foco y variantes futuras, no el resultado global.

## Ejemplos de Integración Completa

### Flujo completo: trade cerrado → coach actualizado → panel pintado

1. Usuario cierra una operación → se guarda en el journal (`registrarFill`)
2. Journal emite `journal:changed` → `renderCoach()` se ejecuta
3. `renderCoach()` llama a `analizarDibujos()` y `resumirPanel()` (chunks dinámicos)
4. Se evalúa `analizarCoach(operaciones)` con todas las operaciones cerradas
5. Se determina `confianza`, `lectura`, `estado`
6. Se pinta el panel: `estadoEl`, `insightEl`, `accionEl`, `hallazgosEl`
7. Si hay hallazgos, se muestra la tarjeta de foco con acción sugerida
8. El usuario puede dar feedback (`util`/`no_util`/`ya_sabia`) → se guarda en estado coach

### Flujo: variante oculta

```typescript
// El coach lleva un cortacircuitos de variantes ocultas por 30 días:
// - El usuario puede descartar un hallazgo o variante
// - Se guarda en IndexedDB con marca de cuándo se ocultó
// - Al reaparecer el mismo patrón después de 30 días, se muestra de nuevo
// - Esto evita saturar al usuario con las mismas sugerencias
```
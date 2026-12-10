# Módulo Script (Simulador de Reglas)

## Descripción General

El **módulo script** implementa un simulador de reglas de trading. Parsea scripts en texto, evalúa expresiones sobre series de velas, calcula indicadores (EMA, SMA, ATR) y simula operaciones. Replica la semántica de `mt5-adversario/motor-reglas/motor.mjs`.

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `tipos.ts` | Tipos: `Bar`, `DireccionScript`, `VetoScript`, `ReglaScript`, `ConfigScript`, `Script`, `MotivoSalidaScript`, `TradeScript`, `ResultadoScript` |
| `contrato.ts` | Parser de scripts (`parsearScript`), `ErrorScript`, ejemplo (`SCRIPT_EJEMPLO`) |
| `expresiones.ts` | Evaluador de expresiones (`evaluar`, `identificadoresDe`, `indicadoresDe`), `ErrorExpresion` |
| `indicadores.ts` | Cálculo de indicadores (`ema`, `sma`, `atr`) |
| `simular.ts` | Simulación (`simular`, `resumen`) y tipos `Simulacion`, `DescartadaScript`, `ResumenScript` |

## Tipos Principales (`tipos.ts`)

### `Bar`

```typescript
export type { Bar };  // re-exportado desde data/csv o definido aquí
```

### `ReglaScript`

```typescript
export type ReglaScript = {
  entrada: 'next_open' | ...;
  disparador: string;      // expresión booleana
  stop: string;           // expresión para el stop
  objetivo: string;       // expresión para el objetivo
  vetos?: VetoScript[];   // vetos de hora o rango ATR
  dedupe_velas?: number;   // mínimo de velas entre operaciones (default 1)
  caducidad?: number;     // caducidad inclusiva (default 1)
  contexto?: string;      // expresión de contexto adicional
  tf_contexto?: string;   // temporalidad del contexto (si distinta)
};
```

### `VetoScript`

```typescript
export type VetoScript =
  | { tipo: 'hora'; desde: number; hasta: number }
  | { tipo: 'rango_atr'; mult: number };
```

### `Script`

```typescript
export type Script = {
  reglas: ReglaScript[];
  config?: ConfigScript;
};
```

### `TradeScript`

```typescript
export type TradeScript = {
  id: string;
  direccion: DireccionScript;
  entrada: number;
  stop: number;
  objetivo: number;
  pnl: number;
  // ... otros campos
};
```

### `ResultadoScript`

```typescript
export type ResultadoScript = {
  trades: TradeScript[];
  descartadas: DescartadaScript[];
};
```

## Funciones Principales

### `parsearScript(texto: string): Script` (`contrato.ts`)

Parsea un script en texto y retorna un objeto `Script`. Lanza `ErrorScript` si el texto es inválido.

### `evaluar(expresion: string, vars: Readonly<Record<string, number>>): number` (`expresiones.ts`)

Evalúa una expresión booleana o numérica sobre el entorno de variables. Retorna 1 (verdadero) o 0 (falso) para expresiones booleanas.

```typescript
const result = evaluar('close > open', { close: 105, open: 100 });
// result = 1
```

### `identificadoresDe(expresion: string): string[]` (`expresiones.ts`)

Extrae los identificadores (nombres de variables) de una expresión.

```typescript
identificadoresDe('close > open && high > low');
// → ['close', 'open', 'high', 'low']
```

### `indicadoresDe(expresion: string): { tipo: 'ema' | 'sma' | 'atr'; periodo: number }[]` (`expresiones.ts`)

Extrae los indicadores y sus periodos de una expresión.

```typescript
indicadoresDe('ema10');  // → [{ tipo: 'ema', periodo: 10 }]
indicadoresDe('atr14');  // → [{ tipo: 'atr', periodo: 14 }]
```

### `ema(serie, periodo)`, `sma(serie, periodo)`, `atr(bars, periodo)` (`indicadores.ts`)

Cálculo de indicadores técnicos:
- `ema`: Exponential Moving Average
- `sma`: Simple Moving Average
- `atr`: Average True Range

### `simular(bars, script): Simulacion` (`simular.ts`)

Simula un script sobre una serie de velas. Retorna `{ resultados, descartadas }`.

```typescript
const simulacion = simular(bars, script);
// simulacion.resultados: TradeScript[]
// simulacion.descartadas: DescartadaScript[] (reglas que no pudieron simularse)
```

### `resumen(trades): ResumenScript` (`simular.ts`)

Calcula un resumen de las operaciones simuladas.

```typescript
const r = resumen(simulacion.resultados);
// r.operaciones, r.aciertos, r.expectancy, r.profitFactor
```

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/data/csv` | `Bar` type y series de velas desde CSV importado |
| `src/data/db` | Persistencia de trades y datasets |
| `src/i18n/t.ts` | Traducciones i18n (`script.*`) |
| `mt5-adversario/` | Este módulo replica la semántica de `mt5-adversario/motor-reglas/motor.mjs` |

## Puntos de Integración

- **Con Journal**: Los trades simulados pueden registrarse en el diario mediante `journal.registrarFill()`
- **Con Coach**: El coach analiza operaciones reales cerradas; el script simula estrategias pasadas sobre datos históricos
- **Permisos**: no existe un permiso `scriptVisible` en el tipo `Permisos`
  (`src/shared/entitlement.ts`) y el panel no se gobierna por entitlement:
  la barra flotante lo abre siempre (`alScript` en `features/dock/view.ts` →
  `script.abrir()`), sin consultar `coachVisible` ni `replay`. El propio
  orquestador lo declara: «Nada de aquí toca el diario ni la licencia»
  (`features/script/orchestrator.ts`).
- **CSV import**: Las reglas se evalúan sobre los datos importados vía `toBars()` desde `src/data/csv`

## Ejemplo de Uso

```typescript
import { parsearScript } from './script/contrato';
import { simular, resumen } from './script/simular';
import type { Bar } from './script/tipos';

const script = parsearScript(`
  regla: close > open
  entrada: next_open
  stop: close - atr14
  objetivo: close + atr14
`);

const simulacion = simular(bars, script);
const r = resumen(simulacion.resultados);

console.log(`${r.operaciones} operaciones, ${r.aciertos} aciertos`);
```

## Límites y Conoces

- **El script no ejecuta órdenes reales**: Simula sobre datos históricos. Las operaciones generadas no afectan al chart, journal o cuenta simulada a menos que se maneje explícitamente.
- **Sin LLM, sin red**: Igual que el coach, el script es determinista: misma entrada, misma salida.
- **Vetos en UTC**: Todas las horas de veto se interpretan en zona horaria UTC.
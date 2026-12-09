# Módulo Shared (Utilidades Compartidas)

## Descripción General

El módulo **shared** contiene funciones puras y utilidades usadas en todo el proyecto: conversión de P&L, estadísticas de trading, calidad de CSV, etiquetas de temporalidad y formateo. Todas las funciones son puro (sin side effects) y no dependen de estado global ni del DOM. Sirven como puente entre las features y evitan duplicación de lógica.

## Sub-módulos

### `timeframe.ts`

#### `TF_MINUTES: Record<string, number>`

Mapeo de temporalidades a minutos por vela:

```typescript
export const TF_MINUTES: Record<string, number> = {
  '1m': 1,
  '3m': 3,
  '5m': 5,
  '10m': 10,
  '15m': 15,
  '30m': 30,
  '45m': 45,
  '1h': 60,
  '2h': 120,
  '3h': 180,
  '4h': 240,
  '6h': 360,
  '8h': 480,
  '12h': 720,
  '1d': 1440,
  '1w': 10_080,
  '1M': 43_200,
};
```

#### `ALL_TIMEFRAMES: readonly string[]`

Lista de todas las temporalidades de mayor a menor:

```typescript
export const ALL_TIMEFRAMES = [
  '1m', '3m', '5m', '10m', '15m', '30m', '45m',
  '1h', '2h', '3h', '4h', '6h', '8h', '12h',
  '1d', '1w', '1M',
] as const;
```

#### `tfLabel(tf: string): string`

Convierte `1m` → `M1`, `1h` → `H1`, `1M` → `MO1` (para no confundir con "1 millón"):

```typescript
export function tfLabel(tf: string): string {
  const match = tf.match(/^(\d+)([mhdwM])$/);
  if (!match) return tf.toUpperCase();
  return `${TF_UNITS[match[2]] ?? match[2].toUpperCase()}${match[1]}`;
}
```

**Unidades** `TF_UNITS`: `m: 'M'`, `h: 'H'`, `d: 'D'`, `w: 'W'`, `M: 'MO'`

### `pnl.ts`

**Funciones puras de conversión de P&L a divisa de cuenta.**

#### `PnlCuenta` type

Estructura de P&L en divisa de cuenta:

```typescript
export type PnlCuenta = {
  net: number;       // Resultado neto en divisa de cuenta
  fees: number;      // Costes (spread, deslizamiento, comisión) en divisa de cuenta
  risk: number;      // Riesgo asumido en divisa de cuenta
  r: number | null;  // R = neto / riesgo, o null si no hay riesgo
  rate: number;      // Tipo de cambio aplicado (1 si no había uno válido)
};
```

#### `ResultadoPnl` type

```typescript
export type ResultadoPnl = {
  pnl: number;
  fees?: number;
  risk?: number;
  fxRate?: number;
};
```

#### `tipoCambio(fxRate?: number): number`

Devuelve la tasa de cambio, o 1 si está ausente, es cero o no es finito:

```typescript
export function tipoCambio(fxRate?: number): number {
  return typeof fxRate === 'number' && Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 1;
}
```

#### `computeTradePnl(resultado: ResultadoPnl): PnlCuenta`

**La única función de conversión**: evita que una fila muestre dólares y el equity euros, o que el R se calcule con dos unidades distintas.

```typescript
export function computeTradePnl(resultado: ResultadoPnl): PnlCuenta {
  const rate = tipoCambio(resultado.fxRate);
  const net = finito(resultado.pnl) * rate;
  const fees = finito(resultado.fees) * rate;
  const risk = Math.max(0, finito(resultado.risk)) * rate;
  return {
    net,
    fees,
    risk,
    r: risk > 0 ? net / risk : null,
    rate,
  };
}
```

#### `finito(valor: number | undefined): number`

Devuelve el valor si es número finito, sino 0.

### `html.ts`

#### `escapeHtml(valor: unknown): string`

Escapa `&`, `<`, `>`, `"`, `'` para insertar texto en HTML sin inyectar marcado. Se usa en todos los `innerHTML` que interpolan datos del usuario. Las cadenas traducidas con `t()` se consideran de confianza y no se escapan.

#### `escapeAttr(valor: unknown): string`

Alias de `escapeHtml`; mismo comportamiento.

### `pago/` (utilidades para referidos)

Utilidades compartidas con el módulo de referidos: tipos de red y plan, planes y montos, codificación base64url, checksum EIP-55 para direcciones Ethereum, y clave pública para verificar snapshots firmados.

> El sistema de licencias legacy (tokens `.lic`) fue eliminado. Este sub-módulo ya no contiene `TokenPayload`, `PayRecord` ni serialización canónica.

Archivos: `base64url.ts`, `eip55.ts`, `plans.ts`, `pubkey.ts`, `types.ts`.

Tipos vigentes: `PlanId` (`'1m' | '3m' | '6m' | '12m'`) y `Net` (`'trc20' | 'bep20'`), usados por `plans.ts` y `referidos/`.

Funciones vigentes en `plans.ts`: `montoEsperado(plan, net)`.

### `quality.ts`

#### `Calidad` type

Calidad de un CSV importado:

```typescript
export type Calidad = {
  gaps: number;       // Número de huecos (filas faltantes)
  duplicates: number; // Número de filas duplicadas
  invalid: number;    // Número de filas inválidas
  outOfOrder: boolean; // Si las filas están fuera de orden
};
```

#### `qualityNote(quality: Calidad): string`

Devuelve una nota legible:

```typescript
export function qualityNote(quality: Calidad): string {
  const parts: string[] = [];
  if (quality.gaps > 0) parts.push(tn('q.huecoUno', 'q.huecos', quality.gaps));
  if (quality.duplicates > 0) parts.push(tn('q.duplicadoUno', 'q.duplicados', quality.duplicates));
  if (quality.invalid > 0) parts.push(tn('q.invalidaUna', 'q.invalidas', quality.invalid));
  if (quality.outOfOrder) parts.push(t('q.desordenadas'));
  return parts.length ? ` · ${parts.join(', ')}` : ` · ${t('q.sinIncidencias')}`;
}
```

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/features/chart/` | `computeTradePnl` para convertir P&L de operaciones a divisa de cuenta |
| `src/features/journal/` | `computeTradePnl` para convertir P&L de operaciones a divisa de cuenta |
| `src/features/dock/` | `computeTradePnl` para convertir P&L en el panel de operaciones |
| `src/coach/` | `computeTradePnl`, `escapeHtml`, `qualityNote` usados en panel coach |
| `src/coach/` | Funciones de formateo y calidad usadas en panel coach |
| `src/i18n/t.ts` | Traducciones i18n (`q.*`, `stat.*`, `trade.*`, `coach.*`) |
| `src/data/csv` | Formato de datos esperados por `toBars()` |

## Puntos de Integración

- **P&L unificado**: `computeTradePnl` es el punto único de conversión de P&L a divisa de cuenta. Usado por journal, dock y coach.
- **P&L unificado**: `computeTradePnl` es el punto único de conversión de P&L a divisa de cuenta. Usado por `journal/model.ts`, `dock/riesgo.ts` y `coach/`.
- **Estadísticas y formateo del diario**: `computeStats`, `formatPrice`, `formatSigned`, `formatMoney`, `formatDate` viven en `journal/model.ts` (no en shared).
- **Cálculo de lote y riesgo**: `riesgoPorLote`, `lotesDesdeRiesgo`, `riesgoDesdeLotes`, `redondearLotes` viven en `dock/riesgo.ts` (no en shared).
- **Etiquetas de temporalidad**: `TF_MINUTES`, `ALL_TIMEFRAMES`, `tfLabel` son usados por `chart/orchestrator.ts`, `journal/view.ts` y fuentes de datos.
- **Calidad CSV**: `qualityNote` es usado por bibliotecas de importación y vistas para mostrar avisos de calidad del archivo cargado.

## Ejemplos de Uso

### Convertir P&L a divisa de cuenta:

```typescript
import { computeTradePnl, tipoCambio } from './shared/pnl';

const resultado: ResultadoPnl = {
  pnl: 100,       // Ganancia en divisa del instrumento
  fxRate: 1.1,    // 1 USD = 1.1 EUR (ejemplo)
};

const pnlCuenta = computeTradePnl(resultado);
// { net: 110, fees: 0, risk: 0, r: null, rate: 1.1 }
```

### Calcular riesgo y lote en el dock (vive en dock/riesgo.ts):

```typescript
import { riesgoPorLote, lotesDesdeRiesgo, redondearLotes } from '../../features/dock/riesgo';
```

### Formatear precio para mostrar (vive en journal/model.ts):

```typescript
import { formatPrice, formatSigned, formatMoney, formatDate } from '../../features/journal/model';

// Ejemplo:
formatPrice(1.60002);     // "1.6000" (2 decimales por defecto)
formatSigned(-50.5);      // "-50.50"
formatMoney(1234.56);     // "$1,234.56"
formatDate(1700000000000); // "14-01-2024, 00:00"
```

### Obtener etiqueta de temporalidad:

```typescript
import { TF_MINUTES, ALL_TIMEFRAMES, tfLabel } from './shared/timeframe';

tfLabel('5m');    // "M5"
tfLabel('1h');    // "H1"
tfLabel('1M');    // "MO1"
TF_MINUTES['1h'] // 60
ALL_TIMEFRAMES.includes('1d'); // true
```

### Nota de calidad de CSV:

```typescript
import { qualityNote } from './shared/quality';

const calidad: Calidad = { gaps: 2, duplicates: 0, invalid: 1, outOfOrder: false };
console.log(qualityNote(calidad)); // " · 2 huecos, 1 invalida · Sin incidencias" (dependiendo i18n)
```
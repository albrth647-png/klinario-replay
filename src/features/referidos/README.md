# Módulo Referidos (Feature — UI y Orquestación)

## Descripción General

El módulo **referidos** (feature) provee la capa de UI y orquestación del sistema de referidos. Monta el modal de referidos, gestiona el perfil del referidor (captura de código desde URL), y delega la lógica de negocio al módulo core `src/referidos/`. El módulo core contiene la lógica pura (códigos, libro, auditoría, snapshots); este módulo solo maneja la presentación y el flujo de usuario.

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `orchestrator.ts` | Factory del módulo (`crearReferidos`) que retorna `ReferidosApi` |
| `view.ts` | Vista del modal de referidos (`abrirReferidos`) |
| `perfil.ts` | Captura de código desde URL (`capturarRefDesdeUrl`), código propio (`obtenerCodigoPropio`), constantes (`CLAVE_CODIGO_PROPIO`, `CLAVE_REF_PENDIENTE`, `TTL_REF_DIAS`) |
| `index.ts` | Re-exports de la superficie pública |

## Exports Principales

```typescript
// index.ts
export { crearReferidos } from './orchestrator';
export { capturarRefDesdeUrl, obtenerCodigoPropio } from './perfil';

// orchestrator.ts
export function crearReferidos(_ctx: Dep): ReferidosApi;

// perfil.ts
export const CLAVE_CODIGO_PROPIO = 'codigoPropio';
export const CLAVE_REF_PENDIENTE = 'refPendiente';
export const TTL_REF_DIAS = 90;
export type RefPendiente = { ... };
export async function obtenerCodigoPropio(): Promise<string>;

// view.ts
export async function abrirReferidos(): Promise<void>;
```

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/referidos/` | Lógica core de referidos (códigos, libro, auditoría, snapshots) |
| `src/app/ports.ts` | Tipo `ReferidosApi`, `Dep` |
| `src/i18n/t.ts` | Traducciones i18n |

## Puntos de Integración

- **Con Core/Referidos**: delega toda la lógica de negocio a `src/referidos/`
- **Con Auth**: los códigos de referido se generan para usuarios registrados
- **Con Shell**: `referidos.abrir()` monta el modal desde la UI

## Límites y Conoces

- **No contiene lógica de negocio**: solo UI y orquestación
- **El código propio viene del entitlement**: `codigoPropio` se obtiene del servidor
- **La captura de ref desde URL tiene TTL de 90 días**: `TTL_REF_DIAS`
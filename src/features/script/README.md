# Módulo Script (Feature — UI y Orquestación)

## Descripción General

El módulo **script** (feature) provee la capa de UI y orquestación del simulador de reglas sobre velas. Monta el panel de script, gestiona la vista y delega la lógica de negocio al módulo core `src/script/`. El módulo core contiene el parser, el evaluador de expresiones y el simulador; este módulo solo maneja la presentación y el flujo de usuario.

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `orchestrator.ts` | Factory del módulo (`crearScript`) que retorna `ScriptFeature` |
| `view.ts` | Vista del panel de script (`crearVistaScript`, tipos `AccionesScript`, `VistaScript`) |
| `index.ts` | Re-exports de la superficie pública |

## Exports Principales

```typescript
// index.ts
export { crearScript } from './orchestrator';

// orchestrator.ts
export type ScriptFeature = { ... };
export function crearScript(dep: Dep): ScriptFeature;

// view.ts
export type AccionesScript = { ... };
export type VistaScript = { ... };
export function crearVistaScript(dom: Nodos, acciones: AccionesScript): VistaScript;
```

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/script/` | Lógica core del script (parser, expresiones, simulador, indicadores) |
| `src/app/ports.ts` | Tipo `ScriptApi`, `Dep` |
| `src/i18n/t.ts` | Traducciones i18n |

## Puntos de Integración

- **Con Core/Script**: delega toda la lógica de negocio a `src/script/`
- **Con Chart**: el script simula sobre los datos del gráfico (velas, indicadores)
- **Con Dock**: el dock abre el panel de script (`alScript`)
- **Con Shell**: el shell gestiona la vista del script

## Límites y Conoces

- **No contiene lógica de negocio**: solo UI y orquestación
- **El script no ejecuta órdenes reales**: simula sobre datos históricos
- **Sin LLM, sin red**: determinista, misma entrada → misma salida
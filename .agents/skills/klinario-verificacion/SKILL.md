---
name: klinario-verificacion
description: Verifica cambios en Klinario Replay con la suite real del proyecto (tsc, vitest con umbral 85 %, depcruise y E2E Playwright). Úsala siempre que haya que comprobar que un cambio no rompe nada, o antes de dar una tarea por terminada.
license: Propietario (Klinario Replay)
metadata:
  proyecto: klinario-replay
  stack: vite + typescript + vitest
---

# Verificación de Klinario Replay

## Pipeline canónico

`npm run check` encadena, en este orden y **sin saltarse ninguno**:

1. `npm run build` → `tsc --noEmit && vite build`
2. `npm run typecheck:tests` → `tsc -p tsconfig.test.json --noEmit`
3. `npm run test:coverage` → `vitest run --coverage`
4. `npm run fronteras` → `depcruise src --config .dependency-cruiser.cjs`

## Reglas de test

- Los tests viven en `tests/**/*.test.ts` y son de **lógica pura**: entorno `node`, sin DOM real, `testTimeout` 10 s. Si un test tarda más, el diseño está mal, no el test.
- Umbral de cobertura: **85 % en líneas, sentencias, funciones y ramas**, global y también por glob en `src/app/**/*.ts` y `src/features/*/orchestrator.ts`.
- **Prohibido** bajar umbrales, añadir exclusiones de coverage o borrar tests para pasar. Si un archivo nuevo no se puede cubrir, es una señal de diseño: sácalo a una función pura en `src/shared` o un `model`/`html` de la feature.
- Las vistas (`view.ts`), barrels (`index.ts`), `main.ts`, workers y adaptadores de red están excluidos a propósito: su lógica se prueba en los módulos puros que consumen y en el E2E.

## Ejecutar solo lo que toca (importante en Termux)

```bash
npx vitest run tests/<area>.test.ts      # un archivo
npx vitest run -t "texto del test"       # un test concreto
npx tsc --noEmit                         # solo tipos
npm run fronteras                        # solo fronteras
```

Evita `npm run check` completo tras cada edición: en Termux (proot) tarda y consume RAM. Úsalo al cerrar la tarea.

## E2E visual (cuando el cambio toca datos, P&L o importación)

```bash
npm run build
python3 -m http.server 4187 --directory dist &
python3 tools/verificar.py --url http://127.0.0.1:4187
```

`tools/verificar.py` genera sus propios CSV deterministas (no usa datos privados) y comprueba: conteo de velas en las 17 temporalidades, máximo/mínimo global, P&L = (salida − entrada) × cantidad, y detección de formato/zona/calidad (duplicados, huecos, inválidas). Requiere Playwright de Python.

## Qué es "hecho"

Tests verdes + `npx tsc --noEmit` limpio + `npm run fronteras` limpio + (si aplica) E2E verde. Reporta los comandos que ejecutaste y su resultado real; nunca digas "debería pasar".

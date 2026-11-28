# Fase 6 — Verificación final

> Ejecutada el 28-nov-2026 sobre `refactor/orchestrators`, sin push.

## Comandos y resultado

| Comprobación | Comando | Resultado |
|---|---|---|
| Build + typecheck + pruebas + cobertura + fronteras | `npm run check` | **OK** |
| Typecheck del proyecto | `npx tsc -p tsconfig.json --noEmit` | sin errores |
| Typecheck de las pruebas | `npx tsc -p tsconfig.test.json --noEmit` | sin errores |
| Pruebas | `npx vitest run` | **765/765**, 69 archivos |
| Cobertura | `npx vitest run --coverage` | 94,69 % líneas · 87,18 % ramas · 94,72 % funciones · 97,3 % sentencias |
| Fronteras | `npx depcruise src --config .dependency-cruiser.cjs` | 0 violaciones (105 módulos, 180 dependencias) |
| E2E de producción | `python3 tools/verificar.py --url http://127.0.0.1:4187` | **0 fallos**, 0 errores de consola, 0 violaciones CSP |

El E2E se ejecutó contra `npm run preview` del build de producción, no contra
el servidor de desarrollo. Cubre importación, temporalidades, precios,
operación a coste cero, reimportación, zona horaria, descarga, símbolo
malicioso, rotación de tres activos sin recarga, sesión en caliente, coach
oculto en prueba y cierre de los diálogos dinámicos (MT5 y licencia).

## Fallos corregidos en esta verificación

- **MT5 (y licencia) no cerraban**: `dialog.sheet` seguía visible al cerrarse
  porque `.sheet` le daba `display:flex`. Regla añadida:
  `dialog.sheet:not([open]) { display:none }`. Cubierto por la sección 10 del
  E2E.
- **Fogonazo blanco al refrescar**: faltaba fondo en el primer pintado porque
  el CSS se importa desde `main.ts`. Estilo crítico en `index.html`,
  comprobado con JavaScript desactivado.

## Límites declarados

- El camino del coach con licencia de pago no se prueba en el E2E: requiere una
  licencia firmada. Sí se prueban su lógica, su puerta y su pintado.
- Los asistentes con DOM propio (`sources/download.ts`, `sources/mt5.ts`) no
  tienen pruebas unitarias; el E2E verifica que abren y cierran y la suite de
  datos cubre `data/sources/*`.
- No se hizo push ni PR: pendiente de autorización explícita.

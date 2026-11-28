# `features/license` — licencia y entitlement

> Estado: **implementado** (Fase 3, slice 6). Origen: `src/license/ui.ts` (494 líneas) y el
> gating de `main.ts`.

## Propósito

Separar el **modelo** del entitlement (puro, testeable) de la **vista** del panel de
licencia (DOM), y ser la única fuente del permiso que usan los demás departamentos.

## Responsabilidades

- `model.ts`: `estadoLicencia()`, `refrescar()`, lectura del registro, estados
  (`prueba`/`licencia`/`lectura`), `coachVisible` y permisos.
- `orchestrator.ts`: activar/importar `.lic`, pagar, refrescar y emitir `license:changed`.
- `view.ts`: panel, botones, textos y estados de error.

## API pública (`index.ts`)

- `estadoLicencia(): Promise<Entitlement>`
- `refrescar(): Promise<Entitlement>` — relee y emite `license:changed`
- `abrirLicencia(): Promise<Entitlement | null>` — abre el panel y devuelve el estado final
- `puede(accion)` — consulta el entitlement vigente

## Eventos

- Emite: `license:changed` (hecho: el derecho cambió).
- Consume: `active:changed` si el registro depende del activo (no debería).

## Reglas

- **Fail-closed:** si el registro no se puede leer, `lectura` con permisos premium a false,
  aviso visible y reintento; nunca `null` que salte los guards.
- Tras pagar o importar: `await refrescar()` y repintado de botones, `coachVisible` y
  captura de dibujos, sin recargar la página.
- La vista no decide permisos: los recibe del modelo.

## Pruebas

- `tests/license-model.test.ts`: prueba vencida, licencia válida, registro corrupto,
  reintento, `coachVisible`, importación de `.lic`.
- `tests/license-view.test.ts`: solo con jsdom **si** se decide añadirlo; si no, la vista
  queda excluida y se cubre con E2E.
- Objetivo 90 % en `model.ts`.

## Criterio de aceptación

Ningún `if (derecho && …)` en `main.ts`; el entitlement se refresca tras pagar; el modo
lectura bloquea replay/descarga/exportación y oculta el coach.

# `features/shell` — marco de la app

> Estado: **implementado** (Fase 3, slice 5). Origen: topbar, home, cmdk, teclado y botón de
> licencia de `main.ts`.

## Propósito

Poseer el marco navegable: barra superior, vistas, paleta de comandos, atajos y el botón
de licencia. Es el pegamento visual, no la lógica de negocio.

## Responsabilidades

- `model.ts`: definición de vistas, ítems de cmdk, mapa de atajos y reglas de navegación.
- `orchestrator.ts`: cambiar de vista, abrir/cerrar paneles, disparar comandos.
- `view.ts`: topbar, home, cmdk, toast, badge de operaciones.

## API pública (`index.ts`)

- `montarShell()`
- `setView(view)`
- `registrarComando(item)`

## Eventos

- No consume hechos: la navegación es un comando directo, no un evento.
- Emite: ninguno (delega en `chart.activar` y `library.activar`).
- ⌘K/Ctrl+K se captura en `document` para que el widget no abra su paleta encima.

## Reglas

- No calcula datos: pide a las features.
- Los comandos premium consultan el entitlement vigente, nunca un `derecho` cacheado a mano.
- El botón de licencia no puede quedar deshabilitado tras pagar: escucha `license:changed`.
- Sin `innerHTML` sin escapar.

## Pruebas

- `tests/shell-*.test.ts`: navegación por hash, cmdk con lista vacía, atajos, gating.
- E2E: abrir/cerrar panel, cambiar de vista y volver, teclado.

## Criterio de aceptación

`main.ts` no contiene listeners de UI del marco; la navegación funciona sin recargar; el
botón de licencia se repinta al cambiar el entitlement.

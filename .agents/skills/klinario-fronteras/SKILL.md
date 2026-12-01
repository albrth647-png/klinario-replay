---
name: klinario-fronteras
description: Reglas de arquitectura y fronteras de módulos de Klinario Replay (depcruise). Úsala antes de crear un archivo, importar entre carpetas o refactorizar, para no romper npm run fronteras.
license: Propietario (Klinario Replay)
metadata:
  proyecto: klinario-replay
  archivo_reglas: .dependency-cruiser.cjs
---

# Fronteras de Klinario Replay

`npm run fronteras` ejecuta `depcruise src --config .dependency-cruiser.cjs`. Las reglas son **errores**, no avisos: si una importación cruza un límite, el check no pasa.

## Reglas vigentes

| Regla | Qué prohíbe |
|---|---|
| `feature-a-feature-solo-por-index` | Una feature no puede importar `orchestrator`, `view` ni `model` de **otra** feature; solo su `index.ts` |
| `shared-no-importa-features` | `src/shared` es puro: no conoce `features`, `data`, `license`, `coach` ni `app` |
| `dominio-no-importa-features` | `src/data`, `src/license` y `src/coach` no pueden depender de la interfaz |
| `features-no-importan-composition-root` | Ninguna feature importa `src/app/orchestrator.ts` |
| `nucleo-no-importa-features` | `src/app/*` (salvo `orchestrator.ts`) no conoce features |
| `sin-ciclos` | Ciclos entre módulos |

## Mapa de capas

```
src/main.ts          arranca createApp(); sin lógica
src/app/             núcleo: state, bus, ports, orchestrator (único composition root)
src/features/<x>/    chart, journal, library, license, shell, sources
                     index.ts (público) · orchestrator.ts · view.ts · model.ts
src/data/            dominio: csv, aggregate, db, instruments, corporate, sources/
src/coach/           dominio: captura, geometria, informe, intencion, seleccion, validar
src/license/         dominio: tipos y verificación de licencia
src/i18n/            es/en + parciales, t(), claves
src/shared/          utilidades puras sin dependencias de dominio
src/brand/           identidad visual (scene.ts es puro y testeable)
```

## Cómo colocar código nuevo

- **Lógica reutilizable sin I/O** → `src/shared`.
- **Regla de negocio de datos/velas/P&L** → `src/data` o `src/coach` (nunca importan UI).
- **Pantalla o flujo de usuario** → `src/features/<x>/`, exponiendo solo lo necesario por `index.ts`.
- **Cableado entre features** → `src/app/orchestrator.ts` y los puertos de `src/app/ports.ts`.
- Si dos features necesitan hablarse, se añade un puerto en `app/ports.ts`; **no** se importan entre ellas.

## Al terminar

`npm run fronteras` debe salir limpio. Si una importación es legítimamente imposible de evitar, primero propón el movimiento de código; no relajes la regla sin pedir permiso.

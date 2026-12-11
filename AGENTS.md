# AGENTS.md — Klinario Replay

Contexto permanente para el agente cuando se abre Freebuff **dentro de esta carpeta**
(`klinario-replay/`). El hijo es un proyecto completo e independiente: su propio `.git`,
`package.json`, `node_modules/` y `src/`. No necesita el repo padre para compilar.

**Responde en español.** Ante una decisión de producto o de alcance, para y avisa.

## Qué es

Replay manual de mercados y diario de operaciones para Android, **100 % local**:
históricos, diario y ajustes viven en IndexedDB del dispositivo. La cuenta y la
suscripción se validan contra el servidor (entitlement firmado con Ed25519 y gracia de
24 h tras el `exp`); el replay y el diario siguen funcionando sin conexión. La app no
opera sola: el usuario coloca entrada, SL y TP y avanza vela a vela.

Stack verificado en `package.json`: TypeScript ~5.9.3 (strict, `verbatimModuleSyntax`),
Vite 7, Vitest 5, Capacitor ^7.6.10, `@tradecanvas/{chart,commons,core}` **3.13.0 exacto**.

## Comandos

```bash
npm run dev              # vite --host
npm run build            # tsc --noEmit && vite build -> dist/
npm test                 # vitest run (solo tests/*.test.ts)
npm run typecheck:tests  # tsc -p tsconfig.test.json --noEmit
npm run fronteras        # depcruise src --config .dependency-cruiser.cjs
npm run presupuesto      # node tools/presupuesto.mjs (tope 700 KiB gzip, exige dist/)
npm run check            # build + typecheck:tests + test:coverage + fronteras
npm run raices:actualizar # tools/panel/actualizar-raices.mjs
```

**No existe script `lint`**: no lo inventes ni lo ejecutes. Los gates reales son
`tsc --noEmit`, `typecheck:tests`, los vitest afectados y `fronteras`; si cambia el
bundle, además `build` + `presupuesto`.

## Cómo verificar (escala con el cambio)

- Cambio de lógica pura → el `.test.ts` que cubre ese módulo.
- Cambio en una feature u orquestador → `npm test` (la cobertura exige **85 %** en
  líneas, sentencias, funciones y ramas, también por glob en `src/app/**` y
  `src/features/*/orchestrator.ts`).
- Cambio de imports o de estructura → `npm run fronteras`.
- Cambio que toca el bundle → `npm run build && npm run presupuesto`.
- Antes de cerrar un lote grande → `npm run check`.

Vitest corre en `environment: node`, `fileParallelism: false` (el paralelismo colapsa en
este entorno) y `testTimeout: 10_000`. Hay **84** archivos `tests/*.test.ts`.

## Arquitectura y fronteras

Las reglas de `.dependency-cruiser.cjs` son **errores**, no sugerencias:

| Regla | Qué impide |
|---|---|
| `feature-a-feature-solo-por-index` | Usar otra feature por algo que no sea su `index.ts` (nunca `orchestrator`/`view`/`model` ajenos) |
| `shared-no-importa-features` | `src/shared` importando `features`, `data`, `coach` o `app` |
| `dominio-no-importa-features` | `data`, `coach` o `license` dependiendo de `features/` |
| `features-no-importan-composition-root` | Features importando `app/orchestrator.ts`; se conectan por `app/ports.ts` |
| `nucleo-no-importa-features` | `app/*` (salvo el composition root) conociendo features |
| `sin-ciclos` | Cualquier ciclo entre módulos |

El cableado vive en `src/app/orchestrator.ts` (único sitio que conoce implementaciones).
Las features reciben `Dep = () => AppCtx` y hablan entre sí con el bus tipado
(`src/app/bus.ts`): solo hechos consumados, nunca comandos.

## Mapa de módulos

Cada carpeta tiene su `README.md` con entradas, salidas y dependencias; enlaza ahí en vez
de duplicar. Los principales:

| Módulo | Rol |
|---|---|
| `src/app/` | `ports.ts` (contratos), `bus.ts`/`events.ts`, `state.ts`, `dom.ts`, composition root |
| `src/features/chart/` | Widget `@tradecanvas`, replay, `PaperExecutionAdapter`, fills al diario |
| `src/features/journal/` | Diario, P&L, estadísticas, capital único (`fijarCapital`) |
| `src/features/dock/` | Barra flotante y ticket (riesgo, lote, `avisoMargen`) |
| `src/features/sources/` | Importación CSV/CSV.GZ, descargas, puente MT5 |
| `src/features/library/` | Datasets guardados y ajustes corporativos |
| `src/features/{auth,suscripcion,referidos,script,shell}/` | UI y orquestación de cada dominio |
| `src/data/` | IndexedDB, CSV, instrumentos, agregación, fuentes de mercado |
| `src/auth/` | Argon2, biometría, login/registro, sesión, servidor, recuperación |
| `src/coach/`, `src/script/`, `src/referidos/`, `src/identidad/` | Dominio puro, determinista |
| `src/shared/` | P&L, temporalidades, calidad CSV, entitlements, escape HTML |
| `src/i18n/` | 8 idiomas (es es la base de claves), `t()`/`tn()` |

## Reglas del entorno y de trabajo

- **Ejecuta los comandos que hagan falta**: build, tests, typecheck, `fronteras`,
  `presupuesto` y servidores locales de verificación. Comprobar el cambio es parte del
  trabajo, no un extra. Acota los procesos largos con `timeout` y mira su salida real.
- Si un proceso queda colgado, ciérralo **por PID exacto** (`kill <pid>`). Nunca uses
  `pkill` ni `killall` con patrones: ya mató la sesión de Termux del usuario varias
  veces porque el patrón coincidía con su propia línea de comandos.
- `tests/e2e/*.py` son sondas de navegador (Playwright/Chromium): se pueden ejecutar si
  el cambio lo pide. `medicion-carga-probe.py` está abandonada por decisión del usuario.
- **Sin dependencias nuevas** sin OK expreso. Edita solo lo pedido: sin refactors ni
  polish extra.
- **Git:** commits en español con prefijo de tipo (`feat:`, `fix:`, `test:`…), sin footer
  de IA. Stagea por **rutas o hunks explícitos** del lote, nunca `git add .` ni `-A`.
  No pushees hasta orden expresa.
- **Cuatro manifiestos npm independientes:** `/` (la app), `mt5-bridge/` (puente
  local: `ws` + `tsx`), `electron/` (`electron` + `@capawesome/capacitor-electron`) y
  `klinario-saas/` (Worker: `jose` + `@simplewebauthn/server`, Node ≥22.5 por
  `node:sqlite`). Cada uno se instala aparte: una dependencia de `src/` no cubre a los
  demás.
- **Fuera de alcance salvo orden expresa:** `mt5-bridge/`, `electron/` y
  `klinario-saas/` (este **sí está** en el checkout, al contrario de lo que decía el
  briefing anterior). El repo padre `../` no se toca: su índice tiene borraduras viejas
  staged.
- **Secretos:** `.env*` (salvo `.env.example`) y `licencias/` nunca se versionan; rige
  `.gitignore`.

## Mapa y territorio (leer antes de usar un README)

Los `README.md` de módulo son un mapa excelente y están alineados en su mayoría, pero
**algunos están desfasados**. Ejemplos comprobados el 2026-12-10:

- `src/identidad/README.md` documenta `panel.ts`, `URL_PANEL_POR_DEFECTO` y
  `leerIdentidad()`; en la carpeta solo existe `atestacion.ts`.
- `src/referidos/README.md` lista `auditoria.ts` y `reintentos.ts`; no existen.

Regla: usa el README para orientarte y **confirma el export real** antes de importar algo
que no hayas visto en el código.

## Estado verificado (2026-12-10)

- Rama actual: **`feat/login-handoff`**, HEAD `10a042b` (`fix(deps): audit Capacitor
  limpio con overrides y docs de la gracia 24h`). La afirmación anterior de que todo
  estaba fusionado a `main` **no se cumple en este checkout**: no asumas que la rama es
  `main`.
- `AGENTS.md` estaba **sin trackear** (`?? AGENTS.md`) antes de esta actualización.
- Simulador estilo bróker sobre `@tradecanvas` 3.13.0: ejecución con brackets `place`,
  cuenta papel con leverage 100 y `balance` del diario, operar durante el replay,
  intención opcional en el ticket.
- **Un solo capital sincronizado**: `JournalApi.fijarCapital` es el único setter (chips
  del diario y ticket convergen vía `capital:changed`). El ticket manual **avisa sin
  recortar** el lotaje (`avisoMargen`); SL/TP vacíos por defecto (se configuran en la
  gráfica).
- Presupuesto medido: 622,6 KiB gzip el 2026-12-09; el techo de 700 KiB es de regresión,
  no un objetivo. Subirlo exige justificarlo en el commit.
- El APK se compila solo a mano: `.github/workflows/apk.yml` (`workflow_dispatch`, Node
  22, Java 21, `npm run build` → `cap add android` → plugin de atestación →
  `assembleDebug` → artifact).
- Arquitectura y planes largos viven en `docs/` (`docs/proyectid/`, `docs/plan_*.md`,
  `docs/refactor/`). No los copies aquí: enlaza.

## Skills y MCP de este proyecto (2026-12-11)

Freebuff lee las skills de `.agents/skills/` del proyecto (prioridad alta) y de
`~/.agents/skills/` (globales). Las de este repo son cinco y son las que mandan:
`klinario-verificacion`, `klinario-fronteras`, `klinario-i18n`,
`klinario-csv-importacion` y `mcp-local`.

Las 343 skills de ECC están archivadas en `~/.agents/skills.ecc-archivadas/`
(no se cargan). En `~/.agents/skills/` quedan 28 genéricas que sí aplican al
stack: TypeScript, Vite, testing, e2e/Python, arquitectura hexagonal, i18n,
accesibilidad, seguridad, SQLite/D1, migraciones, git y verificación. No hace
falta reactivar las demás.

MCP: `Freebuff` lee `.agents/mcp.json` (proyecto), `../.agents/mcp.json` (padre)
y `~/.agents/mcp.json` (home), y **gana el último**. Por eso `filesystem`, `git`
y `longhand` viven fuera del home: si el home los define con la misma ruta, la
config del proyecto queda anulada. El proyecto declara ocho servidores
(`chrome-devtools`, `playwright`, `context7`, `filesystem`, `memory`,
`sequential-thinking`, `git`, `github`) con `filesystem` y `git` acotados a esta
carpeta. **Sin `longhand`**, por decisión del usuario.

El fichero `.mcp.json` ya no existe: lo sustituye `.agents/mcp.json`, y el
puente `bin/mcp` (Aider) lee esa ruta.

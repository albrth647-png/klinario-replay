# Cómo se va a hacer — cerrar los 19 huecos de pagos/licencias

> ⚠️ **Documento histórico — obsoleto (2026-12-09).** Plan del modelo de licencias `.lic` sin servidor, ya retirado. El sistema vigente es SaaS (`klinario-saas/`, pagos ATLOS). Se conserva como registro; no ejecutar sus fases ni referenciar `src/license/**` (ya no existe).

> **Objetivo:** completar todo lo de `docs/plan_pagos_licencias.md` que quedaba sin implementar
> (lista de huecos #1-19). **No se toca lo que ya está correcto.** Sin arquitectura nueva,
> **sin servidor**, sin libs nuevas salvo justificación. **TDD obligatorio**, cobertura ≥85.
> **Sin commits** (no pedido). **No se lee ni se imprime `licencias/privada.jwk`.**
> **No se inventa finalidad on-chain ni resultados de tests.**

---

## Skills a usar (`skill` tool, verificadas en el entorno)

- **Planificación:** `intent-driven-development`, `change-impact`, `blueprint`,
  `orch-change-feature` + `orch-pipeline`, `product-capability`.
  *(Nota honesta: no existe skill `planner`; sí existe el **agente `planner`** vía `task`.)*
- **TDD (obligatorio en este repo):** `tdd-workflow`, `test-collaboration`, `tdd-guide`.
  Tests **RED → GREEN → refactor**; **nada de mover tests para verde**.
- **Seguridad (código con licencias/claves/pagos):** `security-review`, `security-scan`,
  agente `security-reviewer`. **Sin libs nuevas** salvo justificación.
- **Calidad/cierre:** `verification-loop`, `module-regression`, `code-reviewer`, `santa-method`
  (gate final), `conventional-commit-review` **solo si se pide commit**, `git-workflow`, `safety-guard`.
- **Docs:** `doc-updater`, `writing-guidelines`, `docs-governance`; corregir contradicción
  cabecera/§12, §5, §9, §10.1, §11, §12 L1/L3, §14.
- **TS/Vite:** `typescript-patterns`, `coding-standards`, `vite-patterns`, `documentation-lookup`.
- **UI (solo texto/atributos/estados, sin nuevos componentes):** `web-design-guidelines`,
  `frontend-a11y`. *(`magic_*` no necesario.)*

## MCP a usar

- **Context7** (`context7_resolve-library-id` → `context7_query-docs`): docs vigentes de
  **TypeScript, Vitest, Vite, Capacitor, WebCrypto `SubtleCrypto`, IndexedDB**. Preferido sobre web.
  No hace falta SDK blockchain (**no se añaden dependencias**).
- **memory** (`memory_*`): guardar decisiones/estado del plan y hallazgos en el grafo.
- **longhand**: recall previo + **CLI `longhand ingest`** para re-guardar el chat actualizado al
  final; **no tiene API de escritura MCP**.
- **filesystem** + **`bash`**: leer/editar repo, `npm run check`, `npx vitest`, `python3 tools/verificar.py`.
- **sequential-thinking**: descomponer dependencias si hace falta.
- **`question`**: preguntar antes de lo irreversible si hay duda.
- **OMEGA** (`omega_*`): el system pide `omega_welcome/protocol/store`, pero **no está expuesto**
  en el toolset actual; no se puede usar; se usa `memory` + `longhand`.
- *No necesarios aquí:* `magic_*`, `evalview_*`, `mcp-server-patterns`, `websearch`
  (solo para verificar afirmaciones blockchain externas).

### Revisión previa honesta
- **`planner` skill ❌** (es agente). `tdd-guide` / `code-reviewer` / `security-reviewer` /
  `architect` **sí** como agentes `task`.
- No se inventan endpoints ni se cambia la arquitectura *sin servidor*. No se re-implementa lo correcto.
- **`hwid` sin backend:** pseudoaleatorio local estable, **no criptográfico**; se documentan límites.
  No se añade `@capacitor/device` sin pedirlo.

---

## Orden de trabajo (dependencias primero)

### Fase 0 — Preparación
1. Cargar skills + Context7. **Baseline `npm run check`.** `change-impact` sobre
   `src/license/**`, `tools/generar-licencia.mjs`, `docs/`, `README`. `memory_create_entities` plan.
2. **Acceptance criteria explícitos por hueco (#1-19).** Marcar **doc-only** vs **código**.
3. **Una sola semántica de `expiresAt`** (ver Resolución R2) dejada en código + doc + tests.

### Fase A — Cadena: finalidad, origen, expiración, anti-replay *(cierra #1,#2,#7,#10,#11,#12)*
**Tests RED primero** en `tests/license-chain.test.ts`, `tests/license-entitlement.test.ts`,
`tests/licencia-emisor.test.ts`, `tests/license-token.test.ts`, `tests/license-store.test.ts`.

1. **`chain/*`:** `verificarPago` **único**; **normalizar TXID** `trim`, `0x`+lower (BSC), TRON hex lower;
   rechazar `T…` como txid. **`ChainErrorCode` + `'YA_USADO'`.**
2. **`verificarTrc20/Bep20`:** formato; **`PagoVerificado{at}` real**; **`from`**.
3. **Finalidad retry (#1):**
   - TRON: `FALTA_FINALIDAD` → reintentar `walletsolidity` con backoff **~5 s, ~60 s máx**;
     mensaje **"esperando confirmación (~1 min)"**; distinguir `NO_ENCONTRADA`.
   - BSC: `FALTA_FINALIDAD` → **reintentar ~2 s hasta ~15 s** vs `finalized`; mensaje **~0,65 s**;
     no 15-conf.
   - `AbortSignal`/cancelación; no ocultar errores.
4. **`entitlement.aplicarPago` (#2):** `{txid,net,at,amount,from}`; `expiresAt = base + días`.
   **No `Number` cripto.** Semántica R2.
5. **Anti-replay `YA_USADO` (#7,#8,#11,#15):**
   - `usados` normalizado; `yaUsado`; `RegistryError('YA_USADO')` **y** `ChainError('YA_USADO')`
     (doc §12); clave `net:txid`.
   - **registro rico:** `usados` + `pagos[]` `PayRecord{net,txid,amount,at,from,plan,expiresAt}`;
     `v:1` back-compat.
   - **Modo B `.lic` (#6):** `aplicarToken` valida `payload.pays[]` contra `usados`, rechaza
     repetido, **añade `pays` a `usados`.** `pays` sigue recibo.
6. **Sobrepago (#9):** `amount ≥ esperado`; **`sobrepago = amount - esperado`**; guardar
   `PayRecord.amount`; no reembolso automático; no inventar `montoEsperado` si hay `amount` real.
7. **`hwid` (#5,#17):** `src/license/hwid.ts` `obtenerHwid()`; persistir; **no** clave secreta;
   `verifyToken(token,{hwid})`; `hwid` no vacío si app; **portátil si `''`.** `notBefore`/`issuedAt`
   mostrados. (R4)
8. **`expiresAt` real `.lic` (#12,#17):** L3 emite `notBefore/issuedAt/expiresAt`;
   `pays.at/amount` real si verifica; **`aplicarToken` no re-`days`.**

### Fase B — L3 emisor `tools/generar-licencia.mjs` *(#12)*
- `--txid` **TRON 64hex** (no `T…`); `net` real; `pays.net`; `pays.amount` **real**;
  `pays.at` **`PagoVerificado.at`**; `at=inicio` solo fallback cortesía; **`--verificar`** llama
  `verificarPago`; **no afirmar "valida que el TXID exista" si no se verifica**; `pays` vacío
  permitido pero honesto; `hwid`. **Node 22.18.** no leer `privada.jwk`. Tests `licencia-emisor`.
- §5 claves: **no derivar direcciones**; doc corregir; `config.ts` inmutable.

### Fase C — UX recuperación/renovación/lectura *(#3,#4,#13,#14,#15,#19,#16)*
`ui.ts` + `main.ts` + `store.ts`.
- **`verificarPago` UI (#10).** (hoy llama `verificarTrc20/Bep20` directo; unificar.)
- **estados `esperando`/`confirmando`/`activo hasta X`/`error`.**
- **`comisión de red la paga él`.**
- **`Recuperar compra` (#4):** persistir TXID pendiente **antes** verificar; al reabrir ofrecer;
  no perder pago. "Ya compré" sigue.
- **`expiresAt` preview (#3):** mostrar `nuevoVencimiento` **antes de pagar**.
- **`hwid` UI + `notBefore` + `issuedAt` + `pays` (#17).**
- **BEP-20 recomendado/default (#13)** sin jerarquía forzada; ambos visibles; **coste estimado
  red**; `README` + app **direcciones inmutables** + comparar/avisar (#14).
- **Gating completo (#19):** `puedeImportar`, `puedeDescargar` **todas las fuentes**,
  `puedeReplay` real no solo `disabled`, `puedeExportar`, `coachVisible`, lectura; **no** bloquear
  importar. `main.ts`.
- **`coach` (#16):** `coachVisible` hoy calculado pero no consumido; **no hay coach.** Resolución
  R5 (abajo).
- **Modo A+B más completo (#15):** combinar `derecho` A+B `max`, `usados`, `notBefore`, trial
  `firstRun`, lectura.

### Fase D — Docs
Corregir `docs/plan_pagos_licencias.md`: **cabecera vs §12**, `licencias.json`→IndexedDB `meta`
`license`, `YA_USADO`, `block_timestamp`, `verificarPago`, `hwid`, `pays` anti-replay,
`Recuperar compra`, `esperando confirmación`, `comisión`, §5 direcciones, L3 on-chain,
`pays.amount/at`, `notBefore`, `issuedAt`, `pid`, §14; `plan_referidos` no tocar; `README`
direcciones; `pubkey` comentario.

### Fase E — Verificación *(#18)*
1. **`npm run check`.**
2. **`tools/verificar.py`** ejecutar; Playwright/Chrome si disponible; **`npm run build`**;
   **`npm run typecheck:tests`.**
3. **security-reviewer** + **code-reviewer**; **module-regression** `src/license` + `tools`;
   **santa-method** gate; `verification-loop`.
4. **memory** + **longhand ingest** chat actualizado. **No commit salvo petición.**

---

## Cómo se trata cada #1-19

| # | Acción |
|---|---|
|1|retry finalidad + msg ~1min/~0,65s|
|2|`at`→`expiresAt`, `from`, semántica una (R2)|
|3|preview `nuevoVencimiento` antes de pagar|
|4|`Recuperar compra`, TXID pendiente|
|5|`hwid` generar + `verifyToken hwid`|
|6|`.lic pays`→`usados`, `YA_USADO` B|
|7|normalizar `trim/lower`, `net:txid`, `YA_USADO` case|
|8|registro `PayRecord`/`pagos[]`, `v1` compat|
|9|`sobrepago`, `amount` real, no `montoEsperado` si real|
|10|UI `verificarPago`, no doble path|
|11|`ChainError YA_USADO` + `RegistryError`, doc|
|12|L3 `--txid` **64hex**, `pays` real, `--verificar`, quitar aviso falso|
|13|BEP-20 recomendado/default, docs; no romper TRC|
|14|comisión UI + README dirección inmutable|
|15|A+B `max`, `usados`, `notBefore`, trial, lectura|
|16|R5 (`coachVisible` + coach determinista v1; ver abajo)|
|17|`hwid`,`notBefore`,`issuedAt`,`pays` UI/emisor|
|18|ejecutar `tools/verificar.py` + `npm run check` + build|
|19|gating completo `main.ts`/`ui`|

**Ya corregido en informe/doc, no requiere código:** nombres `licencias.json` vs IndexedDB
`license`; `YA_USADO`; cabecera §12; §14; `PUBKEY_ES_DEV`.

---

## Resoluciones (preguntas del plan, aplicadas)

- **R1 · Confirmación:** cerrar **#1-15 + #17-19** con TDD + `npm run check` + `tools/verificar.py`
  + build + security/code review. **Aplicado.**
- **R2 · `expiresAt`:** `base = max(at_block, nowEfectivo, vencimientoActual) + días`.
  `at` no se descarta; renovación §9 `max(ahora, actual)` incluida. **Se unifica en código+doc.**
- **R3 · `hwid`:** local pseudoaleatorio estable aceptable; **no** `@capacitor/device`. `hwid=''`
  portátil. **Sin** secreto. (R4 → punto 7.)
- **R4 · `YA_USADO`:** **`ChainError 'YA_USADO'` + `RegistryError 'YA_USADO'`, doc**; no se
  elimina `RegistryError`. Unificar mensaje.
- **R5 · `coach` (#16):** implementar **`coachVisible` real** + **coach determinista v1 mínimo**
  por `plan_coach_determinista.md` (solo pago/`coachVisible`, `firstRun`, determinista, máx 1
  insight + 1 acción, **nunca** señales/órdenes, se activa con 5 operaciones cerradas, sin
  fabricar). **Las 6 herramientas de dibujo quedan pendientes** en su doc fuente (no se
  reimplementa el motor de dibujo). `coachVisible` consumido.
- **R6 · Guardado:** **memory** + **longhand ingest**. No commit.

---

## Restricciones
TDD, `npm run check`, coverage ≥85, **security-first**, no secretos, no `privada.jwk`, no `Number`
cripto, no servidor nuevo, no commit sin pedir, **honestidad**, no pago sin confirmación.
`plan_coach_determinista` no se mezcla silenciosamente; no se inventan `CONFIG_LICENCIA_*`,
`GITHUB_TOKEN`, `KLR1…`, contraseñas MT5.

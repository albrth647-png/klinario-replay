# Aceptación de licencias — huecos #1-19

> ⚠️ **Documento histórico — obsoleto (2026-12-09).** Evidencia del modelo de licencias `.lic` sin servidor, ya retirado (sistema vigente: SaaS en `klinario-saas/`, pagos ATLOS). Las rutas citadas (`src/license/**`, `tools/generar-licencia.mjs`) ya no existen; se conserva solo como registro histórico.
> Evidencia ejecutable del cierre de `plan_implementacion_licencias.md`.
> Última verificación: 27-11-2026 · `npm run check` 26 archivos / 267 tests ·
> `tools/verificar.py` TODO OK.

| # | Requisito | Evidencia | Estado |
|---|---|---|---|
| 1 | Reintento por finalidad (TRON ~1 min, BSC ~15 s) | `src/license/chain/index.ts`; `tests/license-chain.test.ts` | Hecho |
| 2 | `at` real, `from` y semántica R2 | `src/license/entitlement.ts`; `tests/license-entitlement.test.ts` | Hecho |
| 3 | Preview del nuevo vencimiento antes de pagar | `src/license/ui.ts` (`licPreview`) | Hecho |
| 4 | TXID pendiente y "Recuperar compra" | `src/license/ui.ts` (`licensePendiente`) | Hecho |
| 5 | `hwid` local y `verifyToken` estricto | `src/license/hwid.ts`, `src/license/token.ts`; `tests/license-hwid.test.ts`, `tests/license-token.test.ts` | Hecho |
| 6 | `pays` del `.lic` → `usados` con rechazo | `src/license/entitlement.ts` (`aplicarToken`); `tests/license-entitlement.test.ts` | Hecho |
| 7 | Normalización `trim`/lower, `net:txid`, rechazo `T…` | `src/license/chain/normalizar.ts`; `tests/license-chain.test.ts` | Hecho |
| 8 | Registro rico `pagos[]` compatible v1 | `src/license/store.ts`, `src/license/types.ts` | Hecho |
| 9 | Sobrepago: `amount` real y aviso sin reembolso | `src/license/chain/index.ts`, `src/license/ui.ts` | Hecho |
| 10 | UI usa solo `verificarPago` | `src/license/ui.ts` | Hecho |
| 11 | `YA_USADO` en cadena y registro | `src/license/chain/errors.ts`, `src/license/entitlement.ts` | Hecho |
| 12 | Emisor: TXID 64 hex, `--verificar`, `pays` reales | `tools/generar-licencia.mjs`; `tests/licencia-emisor.test.ts` | Hecho |
| 13 | BEP-20 por defecto/recomendada | `src/license/ui.ts`, `README.md` | Hecho |
| 14 | Comisión visible y direcciones inmutables | `src/license/ui.ts` (`licComision`), `README.md` | Hecho |
| 15 | Modo A+B: `max`, `usados`, `notBefore`, prueba, lectura | `src/license/entitlement.ts`, `src/license/token.ts` | Hecho |
| 16 | Coach determinista v1 consumido | `src/coach/coach.ts`, `src/main.ts` (`renderCoach`); `tests/coach.test.ts` | Hecho |
| 17 | `issuedAt`, `notBefore`, `pays`, `hwid` en UI | `src/license/token-resumen.ts`, `src/license/ui.ts`; `tests/license-token-resumen.test.ts` | Hecho |
| 18 | `npm run check` + `tools/verificar.py` + build | Verificación de esta sesión | Hecho |
| 19 | Gating real de replay, descarga, exportación y coach | `src/main.ts` (guards + `derecho`) | Hecho |

## Límites conocidos

- Las revisiones independientes (`santa-method`, `code-reviewer`/`security-reviewer` como
  subagentes) no se ejecutaron por falta de cuota; sí se hizo revisión manual de secretos,
  `console.log`, diff y suite completa.
- `longhand ingest` de esta sesión no se pudo hacer: no hay transcripción exportable.
- El anti-replay es local: el mismo TXID en otro equipo no se detecta (decisión de diseño §10.2).

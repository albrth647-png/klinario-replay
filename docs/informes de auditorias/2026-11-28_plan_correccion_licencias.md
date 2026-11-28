# Plan de corrección — licencias, TRC-20 y PWA

> Fecha: 28-11-2026
> Base: `2026-11-28_auditoria_licencias.md`.
> Estado: **propuesta**. No aplicar cambios funcionales hasta aprobación.
> Regla: TDD, cambios mínimos, sin debilitar tests, cobertura ≥85 %.

## 1. Objetivo

Dejar el flujo de licencias en un estado verificable:

- Un pago real de USDT TRC-20 a la dirección correcta se acepta.
- Un pago a otra dirección, otro contrato o monto insuficiente se rechaza con el código correcto.
- Después de pagar o importar, la app se desbloquea sin recargar.
- Cancelar/cerrar no acredita un pago.
- La UI en inglés no mezcla español; el modal es accesible.
- La PWA sigue funcionando offline o se documenta el límite real.

## 2. Orden de ejecución

| Fase | Trabajo | Bloquea cobro | Depende de |
|---|---|---|---|
| 0 | Confirmar dirección de cobro con el dueño | Sí | Nada |
| 1 | P0-1: contrato TRC-20 40 vs 42 hex | Sí | Nada |
| 2 | P0-2: dirección configurada / TXID real | Sí | Fase 0 |
| 3 | P1-1: refresco de gating tras pago/importación | No, pero crítico | Fase 1 |
| 4 | P1-2: cancelar/cerrar y doble clic | No, pero crítico | Fase 1 |
| 5 | P2-1/P2-2: i18n y accesibilidad | No | Fase 3 |
| 6 | P2-3: PWA offline | No | Nada |
| 7 | Regresión completa y aceptación | — | 1-6 |

## 3. Fase 0 — Confirmar la dirección de cobro

**Pregunta al dueño**

> ¿La dirección `TYco5yabPRzEmMqq1GGySTANvah3D1EeCV` es tu dirección de cobro TRC-20?

**Si sí**

- `DIRECCIONES.trc20` debe cambiar a `TYco5yabPRzEmMqq1GGySTANvah3D1EeCV`.
- Actualizar `tests/license-config.test.ts`.
- El TXID real sigue siendo inválido por monto (`5,00948 < 9,99`), pero al menos el destino sería correcto.
- Añadir una prueba de que el topic de configuración coincide con el destino esperado.

**Si no**

- No tocar `DIRECCIONES.trc20`.
- Documentar que el TXID real se pagó a otra cuenta y no es evidencia de compra.
- Pedir un TXID de prueba pagado a `TKfYKV...` con al menos `9,99 USDT`.

**Criterio de salida**

- Dirección de cobro confirmada por escrito.
- Ningún cambio de configuración sin esa confirmación.

## 4. Fase 1 — P0-1: corregir la comparación del contrato TRC-20

### 4.1 RED

Añadir/ajustar tests en `tests/license-chain.test.ts`:

1. `address` del log con la forma real de TronGrid: `a614f803b6fd780986a42c78ec9c7f77e6ded13c` (40 hex) → debe aceptar.
2. `address` con prefijo `41a614...` (42 hex) → debe aceptar si se decide ser tolerante.
3. `address` de otro contrato (`b...`) → debe lanzar `CONTRATO_MAL`.
4. Mantener el test de destino incorrecto → `DESTINO_MAL`.
5. Mantener el test de monto bajo → `MONTO_BAJO`.

El test 1 debe fallar contra el código actual. Ese es el RED.

### 4.2 GREEN

Opción recomendada:

```ts
const delContrato = (solido.log ?? []).filter(
  (log) =>
    ultimos40(log.address) === ultimos40(CONTRATO_HEX) &&
    normalizaHex(log.topics?.[0]) === TEMA_TRANSFER,
);
```

Alternativa:

- Guardar `CONTRATO_HEX` como 40 hex desde el inicio y usarlo solo en esta comparación.

No cambiar la dirección de cobro ni la lógica de destino/monto en esta fase.

### 4.3 Verificación

```bash
npx vitest run tests/license-chain.test.ts
```

Debe pasar con el fixture real de 40 hex. Después:

```bash
npm run check
```

### 4.4 E2E

- Mock TRC-20 con `address: a614...`, destino `6a59...`, monto `9.990.000` → `Payment confirmed`.
- Mock con `address: a614...`, destino `f86e9c...` → `DESTINO_MAL`.
- Mock con `address: a614...`, monto `5.009.480` → `MONTO_BAJO`.
- TXID real: seguirá fallando, pero ahora por destino/monto, no por contrato.

### 4.5 Criterio de aceptación

- El fixture principal usa 40 hex.
- Un pago real con contrato USDT, destino correcto y monto suficiente se acepta.
- La suite sigue verde sin debilitar aserciones.

## 5. Fase 2 — P0-2: dirección configurada y TXID real

### 5.1 Si el dueño confirma `TYco5...`

- Cambiar `DIRECCIONES.trc20` y su test.
- Repetir el E2E con el TXID real: debe fallar por `MONTO_BAJO` (5,00948 < 9,99), no por destino.
- Documentar que el TXID real no alcanza para 1 mes.

### 5.2 Si el dueño confirma `TKfYKV...`

- No cambiar configuración.
- El TXID real no es válido; pedir uno nuevo.
- Añadir una nota en `docs/aceptacion_licencias.md` con la dirección correcta y el monto mínimo.

### 5.3 Prueba de configuración

Añadir un test que verifique:

- `tronDireccionHex(DIRECCIONES.trc20)` termina en el topic que usa `verificarTrc20`.
- `DIRECCIONES.bep20` sigue en 40 hex.

### 5.4 Criterio de aceptación

- La dirección de cobro está confirmada y testeada.
- El TXID real se clasifica correctamente: destino y monto.

## 6. Fase 3 — P1-1: refresco de gating sin recargar

### 6.1 RED

E2E con pago mock aceptado:

1. Sembrar registro en modo lectura (`firstRun` antiguo, `derecho: null`).
2. Abrir modal, pagar con mock válido.
3. Cerrar modal.
4. Comprobar sin recargar:
   - `#btnReplay.disabled === false`
   - `#libDownload.disabled === false`
   - `#btnExport.disabled === false`
   - `#licViewEstado` muestra licencia activa
   - coach visible si corresponde

El test debe fallar contra el código actual (los tres siguen `true`).

### 6.2 GREEN

En `src/main.ts`, extraer:

```ts
async function refrescarDerecho(): Promise<void> {
  const ent = await estadoLicencia();
  derecho = ent;
  el.replay.disabled = !ent.puedeReplay;
  el.libDownload.disabled = !ent.puedeDescargar;
  el.exportBtn.disabled = !ent.puedeExportar;
  await renderCoach();
  await renderLicenseView();
}
```

Llamarlo:

- al arrancar (reemplaza el bloque actual),
- después de pago exitoso en `ui.ts`,
- después de importación `.lic`,
- después de recuperar compra.

Evitar dependencias circulares: si `ui.ts` no puede importar `main.ts`, exponer un callback/evento (`license:changed`) que `main.ts` escuche.

### 6.3 Prueba unitaria

- `refrescarDerecho` con entitlement de prueba, licencia y lectura.
- Verifica que los `disabled` se asignan en ambos sentidos, no solo a `true`.

### 6.4 Criterio de aceptación

- Pago/importación desbloquean la app en la misma sesión.
- La vista de licencia y el coach se actualizan.
- No hace falta recargar.

## 7. Fase 4 — P1-2: cancelar/cerrar y doble clic

### 7.1 RED

E2E con `page.route` retrasado:

1. Abrir modal, iniciar verificación.
2. Pulsar Cancelar antes de que responda.
3. Avanzar la respuesta.
4. Comprobar:
   - mensaje de cancelación,
   - `usados` no contiene el TXID,
   - no se registró pago,
   - no se acreditó licencia.
5. Cerrar el modal durante la petición y repetir.
6. Doble clic en Verificar:
   - solo una petición activa,
   - Cancelar sigue funcionando,
   - no se registra dos veces.

### 7.2 GREEN

- Pasar `signal` a `fetch` en `trc20.ts` y `bep20.ts`.
- En `verificarPago`, comprobar `signal.aborted` después del `fetch` y antes de devolver.
- En `verificarYRegistrar`, comprobar `signal.aborted` antes de `registrarPago`.
- Usar un controlador local:
  ```ts
  const control = new AbortController();
  abort = control;
  ...
  finally {
    if (abort === control) abort = null;
  }
  ```
- Deshabilitar `#licVerificar` mientras hay una verificación.
- Abortar en `close`/backdrop.

### 7.3 Criterio de aceptación

- Cancelar/cerrar no registra pagos.
- Doble clic no deja Cancelar inerte.
- El pago válido sigue funcionando.

## 8. Fase 5 — P2: i18n y accesibilidad

### 8.1 i18n

- `ui.ts`: usar `t('lp.sinCodigo')` en Compartir.
- Añadir clave para `Pendiente:`.
- Mapear `ChainErrorCode` a claves i18n; no mostrar `error.message` crudo.
- `licVarios`: mostrar errores traducidos.
- Test: UI en inglés, Compartir sin código, verificar que no aparece “Todavía no tienes código”.

### 8.2 Accesibilidad

- `<h2 id="licTitulo">` + `aria-labelledby="licTitulo"` en el dialog.
- `#licMsg` con `role="status"` y `aria-live="polite"`.
- Errores críticos con `role="alert"`.
- Foco inicial en el primer campo útil; restaurar foco al cerrar.
- Test de atributos y de anuncio básico.

### 8.3 Criterio de aceptación

- Sin textos españoles en la UI inglesa.
- Dialog con nombre accesible.
- Mensajes de estado/error anunciados.

## 9. Fase 6 — P2-3: PWA offline

### 9.1 RED

Playwright:

1. Cargar preview, esperar `navigator.serviceWorker.ready`.
2. Comprobar `caches.keys()` y `cache.match()` de `index.html`, JS y CSS reales.
3. `context.set_offline(True)`.
4. Recargar.
5. Comprobar que la app carga sin `ERR_FAILED`.

### 9.2 GREEN

- Si falla, ajustar `public/sw.js`/`vite.config.ts` para precachear los assets hasheados reales.
- No cachear respuestas opacas innecesarias.
- Mantener la actualización `SKIP_WAITING`.

### 9.3 Criterio de aceptación

- Recarga offline con la app funcional.
- Los tests PWA existentes siguen verdes.

## 10. Fase 7 — Regresión y aceptación

### 10.1 Comandos

```bash
npm run check
npx vitest run tests/license-chain.test.ts tests/license-entitlement.test.ts tests/license-store.test.ts
npm run build
```

### 10.2 Matriz de aceptación

| # | Caso | Resultado esperado |
|---|---|---|
| 1 | TRC-20 real, contrato USDT, destino correcto, monto ≥ 9,99 | Licencia activa |
| 2 | TRC-20, contrato ajeno | `CONTRATO_MAL` |
| 3 | TRC-20, destino ajeno | `DESTINO_MAL` |
| 4 | TRC-20, monto 5,00948 | `MONTO_BAJO` |
| 5 | BEP-20 válido | Licencia activa |
| 6 | Pago duplicado | `YA_USADO` |
| 7 | Cancelar durante fetch | Sin registro |
| 8 | Cerrar durante fetch | Sin registro |
| 9 | Pago/importación sin recargar | Gating actualizado |
| 10 | UI inglesa | Sin textos españoles |
| 11 | Dialog | Nombre accesible + live region |
| 12 | Offline | App carga |
| 13 | Reloj atrás | `maxVisto` |
| 14 | Prueba vencida | Modo lectura |
| 15 | `.lic` válido | Licencia activa |

### 10.3 Criterio de cierre

- Todos los P0/P1 corregidos.
- P2 corregidos o documentados con aceptación explícita.
- `npm run check` verde con cobertura ≥85 %.
- Informe de aceptación actualizado.
- Sin secretos en el diff; sin pagos reales en tests.

## 11. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Cambiar la dirección equivocada | Fase 0 con confirmación escrita |
| Test verde falso | Fixture con forma real de TronGrid |
| Romper BEP-20 al tocar TRC-20 | Tests separados por red |
| Refresco circular `ui.ts` ↔ `main.ts` | Evento/callback `license:changed` |
| Cancelar deja pagos a medias | `signal` en fetch + chequeo antes de registrar |
| PWA cachea versiones viejas | `SKIP_WAITING` + versión de precache |
| Cambios concurrentes | Diffs pequeños, sin `git add -A`, revisar `git status` |

## 12. Fuera de alcance

- Backend, revocación global, Play Store, fiat.
- APK/Capacitor más allá de no romper la PWA.
- Coach C0 (geometría/DB) salvo el refresco de visibilidad.
- Cambios de precio o de planes.
- Rotación de claves o generación de `.lic` reales.

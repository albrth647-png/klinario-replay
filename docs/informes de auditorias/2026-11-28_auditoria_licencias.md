# Auditoría del módulo de licencias, referidos y PWA

> Fecha: 28-11-2026
> Proyecto: `klinario-replay`
> Alcance: licencia-llave (token, cadena, entitlement), UI del modal, frontend/PWA y referidos.
> Modo: **auditoría de solo lectura**. No se modificó código funcional.
> Documento hermano: `2026-11-28_plan_correccion_licencias.md`.

## 1. Veredicto

**No apto para cobrar por TRC-20 todavía.** Hay un fallo P0 que rechaza **todos** los pagos reales de USDT TRC-20: la dirección del contrato se compara con un formato distinto al que devuelve TronGrid. El test que debería cubrirlo usa un fixture con el formato equivocado, por eso la suite pasa en verde.

BEP-20 no tiene ese fallo de prefijo, pero comparte el problema P1 de refresco: después de pagar o importar, la app puede seguir en modo lectura hasta recargar.

El TXID real aportado por el usuario tampoco pagó a la dirección configurada. Aunque se corrija el P0, ese TXID no sirve para activar la licencia; primero hay que confirmar si la dirección de cobro correcta es `TYco5...` o `TKfYKV...`.

## 2. Evidencia y método

- Baseline ejecutado antes de la auditoría: `npm run check` verde con **453 tests**; cobertura 93,17 % statements / 85,39 % branches / 92,28 % functions / 96,36 % lines; build Vite correcto.
- Test dirigido de la cadena: `npx vitest run tests/license-chain.test.ts` → **30/30 tests pasan**. Ese verde es un falso positivo para TRC-20 (ver P0-1).
- E2E con Python Playwright sobre el preview `http://127.0.0.1:4173/`, Chromium `--no-sandbox`, porque el MCP de Playwright no arranca como root.
- Se mockeó TronGrid con dos formas del mismo log:
  - `address: a614...` (40 hex, forma real de TronGrid).
  - `address: 41a614...` (42 hex, forma que usan los tests).
- Se usó el TXID real `bcf8f2347c1d31f1afd4b7f6caca4cff3fcef8a7ca30d53e52a477a7a0628ddf`.
- No se leyó `licencias/privada.jwk`. No se usaron pagos reales. No se aplicaron correcciones.

## 3. Hallazgos priorizados

### P0-1 — TRC-20 compara 40 hex contra 42 hex y rechaza todo pago real

**Ubicación**
- `src/license/chain/trc20.ts:19`: `const CONTRATO_HEX = tronDireccionHex(CONTRATO_TRC20);`
- `src/license/chain/trc20.ts:53-60`: filtro `normalizaHex(log.address) === CONTRATO_HEX` y error `CONTRATO_MAL`.

**Qué pasa**
- `tronDireccionHex()` devuelve 21 bytes = **42 caracteres hex**, con prefijo `41`.
- TronGrid devuelve `log.address` como **40 caracteres hex**, sin prefijo `41`. Ejemplo real: `a614f803b6fd780986a42c78ec9c7f77e6ded13c`.
- La comparación nunca coincide. El array `delContrato` queda vacío y se lanza `CONTRATO_MAL` antes de comprobar destino o monto.

**Evidencia E2E**
- TXID real → mensaje: `La transacción no contiene un Transfer del USDT de TRON`.
- Mock con `address: a614...` (forma real) → mismo error.
- Mock con `address: 41a614...` (forma del test) → pago aceptado y licencia registrada.

**Por qué los tests no lo detectan**
- `tests/license-chain.test.ts:19` define `CONTRATO_TRON_HEX = tronDireccionHex(CONTRATO_TRC20)`.
- `tests/license-chain.test.ts:38` usa ese valor de 42 hex como `address` del log.
- `tests/license-chain.test.ts:339` repite el mismo fixture.
- Los 30 tests pasan porque validan una respuesta de TronGrid que no existe en la realidad.

**Impacto**
- Ningún usuario puede activar una licencia pagando USDT TRC-20.
- El modo B (`importar .lic`) sigue funcionando, pero el camino automático TRC-20 está roto.
- BEP-20 no tiene este problema: su contrato se compara en 40 hex (`src/license/chain/bep20.ts`).

**Corrección recomendada**
- Comparar los últimos 40 caracteres en ambos lados, por ejemplo:
  `ultimos40(log.address) === ultimos40(CONTRATO_HEX)`.
- Alternativa: guardar `CONTRATO_HEX` ya sin el prefijo `41` y usarlo solo para esta comparación.
- Cambiar el fixture del test a la forma real de TronGrid (`a614...`), y añadir un caso extra que acepte también `41a614...` si se quiere ser tolerante.
- Añadir regresión: contrato real de 40 hex aceptado; contrato ajeno rechazado con `CONTRATO_MAL`.

**Criterio de aceptación**
- Un mock con `address: a614...`, destino configurado y monto suficiente devuelve `PagoVerificado`.
- Un mock con otro contrato sigue lanzando `CONTRATO_MAL`.
- El test deja de usar 42 hex como forma principal.

---

### P0-2 — El TXID real no pagó a la dirección configurada

**Datos on-chain del TXID real**
- Red: TRC-20.
- Bloque: `88197790`.
- `blockTimeStamp`: `1795267491000`.
- `receipt.result`: `SUCCESS`.
- Contrato: `41a614f803b6fd780986a42c78ec9c7f77e6ded13c` (USDT TRON).
- Monto: `0x4c7048` = **5,00948 USDT**.
- Destino real del log: `f86e9c4156192a938464d5c1c83bb2329e4e564d`, que decodifica a `TYco5yabPRzEmMqq1GGySTANvah3D1EeCV`.

**Dirección configurada**
- `src/license/config.ts`: `DIRECCIONES.trc20 = TKfYKV9XQAzNDUBAHPzawYvb9fnTpnoJzi`.
- Esa dirección decodifica a `6a59e5693870e0bc7b53b6b977dbf92e8cd4e5c8`.
- `tests/license-config.test.ts` fija exactamente `TKfYKV...`.

**Conclusión**
- El destino real (`f86e9c...`) **no coincide** con el destino esperado (`6a59...`).
- Aunque se corrija P0-1, este TXID fallará con `DESTINO_MAL`.
- Además, el monto `5,00948` es menor que el mínimo de 1 mes (`9,99 USDT`), así que también fallaría con `MONTO_BAJO` si el destino coincidiera.

**Acción**
- Confirmar con el dueño si `TYco5yabPRzEmMqq1GGySTANvah3D1EeCV` es su dirección de cobro.
  - Si sí: `DIRECCIONES.trc20` está mal y hay que corregirla con confirmación explícita.
  - Si no: el TXID se pagó a otra cuenta y no es evidencia válida de compra.
- No cambiar direcciones ni tests hasta esa confirmación.

---

### P1-1 — El gating de replay/descarga/exportación queda obsoleto tras pagar o importar

**Ubicación**
- `src/main.ts:1896-1899`: solo asigna `derecho` y **deshabilita** botones; no vuelve a habilitarlos.
- `src/main.ts:1386`: `renderCoach()` depende de `derecho?.coachVisible`.
- `src/main.ts:1415`: `renderLicenseView()` solo se llama al cambiar de vista o al arrancar.
- `src/license/ui.ts`: `verificarYRegistrar()` llama a `actualizarDatos()` del modal, pero no a un refresco de `main.ts`; `licImportar` tiene el mismo problema.

**Evidencia E2E**
- Con un pago mock aceptado (fixture de 42 hex):
  - `#btnReplay.disabled = true`
  - `#libDownload.disabled = true`
  - `#btnExport.disabled = true`
  - tras recargar: los tres pasan a `false`.
- Es decir, la licencia se registró, pero la UI principal siguió en modo lectura hasta recargar.

**Impacto**
- El usuario paga o importa y la app no se desbloquea en la misma sesión.
- El coach puede seguir oculto.
- La vista de licencia puede seguir mostrando el estado anterior.
- Es un P1 de percepción y soporte: parece que el pago no funcionó.

**Corrección recomendada**
- Extraer un `refrescarDerecho()` único que:
  - lea `estadoLicencia()`,
  - actualice `derecho`,
  - asigne `disabled = !ent.puedeReplay`, etc. (no solo `if (!...)`),
  - llame a `renderCoach()` y `renderLicenseView()`.
- Llamarlo después de pago exitoso, importación `.lic` y recuperación de compra.
- Añadir E2E: pagar con mock, cerrar modal, comprobar botones habilitados y vista de licencia actualizada **sin recargar**.

---

### P1-2 — Cancelar/cerrar no detiene la petición; posible acreditación posterior

**Ubicación**
- `src/license/chain/trc20.ts:105`: `fetch` sin `signal`.
- `src/license/chain/bep20.ts`: `rpc()` también hace `fetch` sin `signal`.
- `src/license/chain/index.ts`: comprueba `signal.aborted` al inicio de cada intento, pero no después del `fetch` ni antes de registrar.
- `src/license/ui.ts:323-382`: `abort?.abort(); abort = new AbortController();`, y `finally { cancelar.hidden = true; abort = null; }`.

**Qué puede pasar**
- El botón Cancelar aborta el `AbortController`, pero la petición HTTP sigue viva.
- Si la respuesta llega después de cerrar el modal, `verificarYRegistrar` puede ejecutar `registrarPago` igualmente.
- Doble clic en Verificar: la primera llamada aborta a la segunda; el `finally` de la primera pone `abort = null` y deja el Cancelar de la segunda inerte.
- El modal se puede cerrar y el pago se registra después.

**Estado**
- El `signal` no usado está confirmado en código.
- La carrera de doble clic y la acreditación post-cierre están detectadas estáticamente; falta E2E con respuesta retrasada para convertirlas en evidencia ejecutable.

**Corrección recomendada**
- Pasar `signal` a `fetch` en TRC-20 y BEP-20.
- Comprobar `signal.aborted` inmediatamente antes de `registrarPago` y antes de limpiar el pendiente.
- Usar un controlador local por llamada; no poner `abort = null` si el controlador actual no es el propio.
- Deshabilitar Verificar mientras hay una verificación en curso.
- Abortar en `close`/backdrop y probar con `page.route` retrasado.

---

### P2-1 — i18n incompleto en el modal

**Ubicación**
- `src/license/ui.ts:254`: texto duro `'Todavía no tienes código: se asigna al comprar con un referido.'`.
- `src/license/ui.ts:390`: `recuperar.title = \`Pendiente: ...\``.
- `src/license/ui.ts`: errores de `ChainError` se muestran con `error.message` (mensajes en español) aunque la UI esté en inglés.
- `src/license/ui.ts`: `licVarios` concatena errores crudos.

**Evidencia E2E**
- Con la UI en inglés, al pulsar Compartir sin código aparece:
  `Todavía no tienes código: se asigna al comprar con un referido.`
- El botón de copiar código sí usa `lp.sinCodigo` y muestra inglés. La clave existe; Compartir no la usa.

**Impacto**
- Mezcla de idiomas visible en una acción principal.
- Los errores de red/cadena aparecen en español en la UI inglesa.

**Corrección recomendada**
- Usar `t('lp.sinCodigo')` en Compartir.
- Añadir claves para `Pendiente:` y para los códigos de `ChainError`; mapear código → clave i18n.
- Añadir test de UI en inglés que pulse Compartir y compruebe que no hay texto español.

---

### P2-2 — Accesibilidad del modal

**Evidencia E2E**
- `dialog#license` no tiene `aria-labelledby` ni `aria-label` (ambos `null`).
- `#licMsg` no tiene `aria-live`.
- `#licEstado` no tiene `aria-live`.

**Impacto**
- El diálogo puede anunciarse sin nombre accesible.
- Los cambios de estado y los errores de verificación no se anuncian a lectores de pantalla.

**Corrección recomendada**
- Dar `id` al `<h2>` y usar `aria-labelledby`.
- `#licMsg` como `role="status"` + `aria-live="polite"`; errores críticos como `role="alert"`.
- Enfocar el primer campo útil al abrir y devolver el foco al botón que abrió.
- Añadir aserciones de atributos en E2E.

---

### P2-3 — PWA offline: riesgo abierto, no revalidado en esta pasada

**Evidencia previa**
- En una prueba anterior, al pasar offline y recargar, el navegador intentó descargar los assets hasheados y falló:
  - `GET /assets/index-buNha3_F.js -> net::ERR_FAILED`
  - `GET /assets/index-DWdrWLh2.css -> net::ERR_FAILED`

**Estado**
- No se revalidó después de reiniciar el preview.
- El precache de 27 archivos está implementado y los tests PWA pasan, pero el fallo de red es consistente con una estrategia de cache que no cubre los assets hasheados o con un SW no activo en el momento de la prueba.
- No es bloqueante para cobrar, pero sí para la promesa offline.

**Corrección recomendada**
- Repetir la prueba con preview limpio: esperar `navigator.serviceWorker.ready`, comprobar `caches.keys()` y `cache.match()` de los assets reales, y recargar offline.
- Si falla, ajustar `public/sw.js`/`vite.config.ts` y añadir E2E offline.

---

### P3 — Hallazgos menores

- `src/license/chain/index.ts`: el comentario dice que `normalizarTxid` rechaza `T…`, pero la validación real la hace `formatoValido` después. El comportamiento es correcto; el comentario induce a error.
- `licVarios` verifica TXID en serie sin `signal`, sin estado pendiente y mostrando errores crudos; no actualiza `ultimoPago` ni comprobante.
- `comprobanteBtn` puede copiar un comprobante con código vacío si el referido es inválido.
- `licCopiar` falla en silencio si el portapapeles no está disponible.
- Al cambiar de idioma con el modal abierto, las opciones de plan, la comisión y el preview no se regeneran; los textos estáticos sí.
- `abrirLicencia` captura el fallo de `showModal()` si ya hay otro modal abierto; en ese caso la licencia no se muestra y no hay aviso.

## 4. Lo que sí funciona

- BEP-20 usa contrato en 40 hex y no tiene el P0 de TRC-20.
- TRC-20 exige transacción solidificada (`walletsolidity`) y distingue `FALTA_FINALIDAD` de `NO_ENCONTRADA`.
- Montos con `BigInt`; no se usa `Number` para unidades.
- Anti-replay local por `net:txid`; `YA_USADO` en cadena y registro.
- Token `.lic`: canonical JSON, base64url, firma, `notBefore`, `pays`, `hwid`.
- Entitlement: prueba de 7 días, licencia, modo lectura; `puedeImportar` sigue disponible en lectura.
- Atribución de referido: primer `?ref=` válido gana 90 días; no otorga días por sí sola.
- UI: todos los IDs dinámicos del modal tienen selector; no hay IDs huérfanos.
- PWA: banner de actualización, `SKIP_WAITING`, guardas de `controllerchange`, `vite:preloadError`, precache de 27 archivos.
- No se encontraron secretos en claro en el código revisado; no se leyó la llave privada.

## 5. Pruebas pendientes para cerrar la auditoría

| Área | Prueba | Estado |
|---|---|---|
| TRC-20 | Mock con `address` de 40 hex y destino/monto correctos | Hecha: falla P0-1 |
| TRC-20 | TXID real en UI | Hecha: falla `CONTRATO_MAL` |
| TRC-20 | Destino real vs configurado | Hecha: no coincide |
| BEP-20 | Pago mock válido, `finalized`, monto y destino | Pendiente |
| BEP-20 | Pendiente/`null`, 429, timeout, `YA_USADO` | Pendiente |
| Cancelar | Fetch retrasado + Cancelar/Cerrar | Pendiente |
| Doble clic | Dos verificaciones simultáneas | Pendiente |
| Refresco | Pago/importación sin recargar | Hecha para gating: falla P1-1 |
| Días | 0 s, 1 d, 6 d 23 h, 7 d, 8 d, reloj atrás/adelante | Pendiente |
| PWA | Offline real con preview limpio | Pendiente |
| Referidos | Enlace, atribución 90 días, comprobante, compartir | Parcial |
| `.lic` | Token válido real | Bloqueado: falta `.lic` y no se lee la llave |

## 6. Limitaciones de esta auditoría

- No se dispone de un `.lic` válido de prueba; el usuario tiene la llave privada pero no sabe usarla. No se leyó ni se imprimió.
- No hay TXID BEP-20 real; BEP-20 se cubre con mocks/tests.
- El MCP de Playwright no arranca como root; se usó Python Playwright con `--no-sandbox`.
- El fallo offline de PWA no se revalidó en esta pasada.
- No se ejecutaron subagentes por cuota; la revisión fue manual y con evidencia ejecutable.
- No se modificó `src`, `index.html` ni tests. El único archivo temporal fue `/tmp/opencode/license_e2e.py`, fuera del repo.

## 7. Recomendación

1. Aprobar el plan de corrección.
2. Corregir P0-1 con TDD y un fixture con la forma real de TronGrid.
3. Confirmar la dirección de cobro con el dueño antes de tocar `config.ts`.
4. Corregir P1-1 y P1-2 antes de considerar el flujo de pago “terminado”.
5. Cerrar P2 de i18n/a11y y revalidar PWA offline.
6. No usar el TXID real como aceptación hasta resolver la dirección.

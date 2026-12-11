# Suscripción y pagos — documento único vigente

> **Estado: aprobado el 2026-12-10.** Este es el **único** documento vigente de
> pagos/suscripción/licencias. Sustituye y deja eliminados a:
> `docs/plan_pagos_licencias.md`, `docs/aceptacion_licencias.md`,
> `docs/plan_implementacion_licencias.md`,
> `docs/proyectid/monetizacion-saas-atlos.md` y
> `docs/proyectid/opciones-sin-costo-saas.md` (sus datos técnicos vigentes de
> ATLOS/Cloudflare quedaron resumidos en §6–§7 de este documento).
>
> El programa de referidos se documenta en su documento único,
> `docs/plan_referidos.md`: es otro sistema.

Rama de trabajo: `feat/login-handoff`. Pagos vía **ATLOS** (USDT, sin KYC para
el comercio) contra el Worker SaaS en `klinario-saas/`. La app es 100 % local
(IndexedDB); la cuenta y la suscripción se validan contra el servidor con
entitlement firmado Ed25519 y gracia offline de 24 h tras el `exp`. El replay
y el diario siguen funcionando sin conexión.

---

## 1. Planes aprobados

Una sola app, sin separar «app liberada» y «app de pago»: lo que cambia por
plan son los **permisos** que el servidor firma en el entitlement.

| Plan | Precio | Promesa |
|---|---|---|
| **Esencial** | 0 $ (gratis permanente) | Gratis permanente: replay básico de hasta 31 días (dibujo y operativa solo a mercado, sin SL/TP automáticos), descargar 1 solo activo de Binance, agregar 1 archivo CSV de hasta 31 días, diario de hasta 10 operaciones creadas y referidos al 10 % |
| **Pulso** | 9,99 $/mes | «Entrena sin límites» |
| **Precisión** ⭐ popular | 19,99 $/mes | «Deja de repetir errores» |
| **Arsenal** | 29,99 $/mes | «Todo para preparar el reto y dominar el sistema» |

- **Sin trial:** no hay periodo de prueba con fecha de caducidad. El usuario
  nuevo entra directamente como **Esencial gratis permanente**: tiene
  replay básico (rangos de hasta 31 días entre la primera y la última vela,
  con dibujo y operativa solo a mercado, sin SL/TP automáticos ni trailing),
  puede descargar **1 solo activo de Binance** (un símbolo fijo por vez),
  puede agregar **1 solo archivo CSV de hasta 31 días** por importación,
  puede referir usuarios ganando el 10 % (ver `plan_referidos.md` §2) y su
  diario guarda **hasta 10 operaciones creadas** en total (al llegar al tope,
  solo se puede leer, editar o borrar lo ya creado; desde Pulso, completo),
- **Al vencer una suscripción, el usuario vuelve a gratis:** si no renueva,
  la cuenta regresa a **Esencial** (mismo alcance básico: replay de hasta
  31 días con dibujo y operativa solo a mercado, descarga de 1 solo activo
  de Binance, 1 archivo CSV de hasta 31 días por importación, referidos al
  10 % y diario de hasta 10 operaciones creadas).
  No queda bloqueada ni en lectura total muerta.
- Los precios se guardan en **centavos USD** (999 / 1999 / 2999) y la duración
  en días, como ya hace la tabla `plans` del Worker.
- Posicionamiento de mercado (verificado en la investigación previa): FX
  Replay cobra 15–35 $/mes, TradingView 12,95–59,95 $/mes, TradeZella
  35–99 $/mes y TraderSync 29,95–79,95 $/mes. Pulso a 9,99 $ queda por debajo
  de FX Replay Intermediate dando además diario; Precisión a 19,99 $ ataque a
  TradeZella/TraderSync con el coach incluido y local, sin créditos de IA.

## 2. Principios

1. **El servidor decide los permisos.** La app nunca deriva permisos del
   nombre del plan: el Worker firma la lista de `features` en el JWT de
   entitlement y el cliente solo la lee.
2. **Fail-closed.** Sin entitlement válido (o fuera de la gracia de 24 h),
   todo permiso es `false`. Ya es así en `permisosDe`
   (`src/shared/entitlement.ts`).
3. **Refresco periódico.** Mientras la app está abierta, el entitlement se
   refresca cada 6 horas, al volver a primer plano (`visibilitychange`
   visible) y al recuperar conexión (`online`). Implementado en
   `src/features/suscripcion/orchestrator.ts` (`INTERVALO_REFRESCO_MS`,
   commit `8a63847`).
4. **Sin límites numéricos inventados, salvo el cupo decidido.** Hoy el código no tiene cupos (nº de
   sesiones, datasets, temporalidades ni retención): todo es booleano
   on/off por permiso. «Ilimitado» en Pulso significa «permiso activado»,
   no una cuota. **Excepción decidida por el usuario:** Esencial puede
   descargar de Binance **1 solo activo** (un símbolo fijo por vez; §1, §3, §4).
   Si algún día se añaden más cupos, se diseñan entonces.
5. **No anunciar lo que no existe** (ver §5).

## 3. Reparto herramienta × plan (auditado sobre el código)

Leyenda: ✅ existe hoy · ✅\* existe pero **sin gate** hoy (hay que cablear el
permiso al plan) · ❌ no incluido en el plan · ⏳ no existe todavía (no
anunciar).

| Herramienta real en el código | Esencial | Pulso | Precisión | Arsenal |
|---|---|---|---|---|
| Diario (solo lectura de lo ya creado + escritura hasta 10 operaciones creadas en Esencial) | ✅ hasta 10 operaciones | ✅ completo | ✅ | ✅ |
| Replay básico: replays de hasta 31 días, ver velas y avanzar, dibujo y operativa solo a mercado sin SL/TP automáticos (`src/features/chart/`) | ✅ básico (máx. 31 días, solo market manual) | ✅ completo | ✅ | ✅ |
| Replay completo con cuenta papel estilo bróker (market/limit/stop/stopLimit, SL/TP, brackets, trailing, operar durante el replay; `src/features/dock/`, `PaperExecutionAdapter`) | ❌ (Esencial solo tiene market manual sin SL/TP automáticos en rangos de hasta 31 días) | ✅ gate `papel` cableado (Fase 2) | ✅ | ✅ |
| Diario completo escribible: alta/edición, capital único `fijarCapital`, P&L, estadísticas (R, PF, racha, drawdown) | ⚠️ hasta 10 operaciones creadas (ver §1) | ✅ gate `journal` por cablear (el tope de creación de Esencial sí está cableado, Fase 0) | ✅ | ✅ |
| Referidos: compartir código y ganar comisión (10 % en Esencial) | ✅ 10 % | ✅ 20 % | ✅ 25 % | ✅ 30 % |
| Intención capturada en ticket/ficha (setup, nota) | ❌ | ✅ como parte del diario | ✅ | ✅ |
| Importar CSV/CSV.GZ (worker, chequeo de calidad, varios archivos) (`src/features/sources/import.ts`) | ✅ limitado: 1 solo archivo CSV de hasta 31 días por importación | ✅\* gate `import` por cablear (cupos Esencial cableados, Fases 2+0) | ✅ | ✅ |
| Descarga de históricos Binance/FXAbsolute, 30 días M1 (`src/features/sources/download.ts`) | ✅ 1 solo activo de Binance, un símbolo fijo por vez | ✅ gate actual `descargar` | ✅ | ✅ |
| Exportar diario JSON (`journal/exportar`) | ❌ | ✅ gate actual `exportar` | ✅ | ✅ |
| Coach determinista en panel: inferencia de regla desde dibujos, 12 hallazgos (H-1…H-12), veredicto con puertas IS/OOS, confianza bootstrap (`src/coach/hallazgos.ts`, `validar.ts`, `azar.ts`) | ❌ | ❌ | ✅ gate actual `coachVisible` | ✅ |
| Validación de la intención dibujada (`riskReward`/`arrow`): objetivo vs stop (stop primero, peor caso en la vela), MFE medio en ATR (`src/coach/intencion.ts`) | ❌ | ❌ | ✅ parte del coach | ✅ |
| Informe del coach exportable: PNG + PDF imprimible, guardado en IndexedDB, hash reproducible (`src/coach/informe.ts`, `exportar.ts`; `journal/exportarCoach`) | ❌ | ❌ | ✅ existe; falta gate dentro de `exportarCoach` (hoy lo cubre que el panel no se pinta sin `coachVisible`) | ✅ |
| MFE/MAE y excursiones por operación en la ficha del diario | ❌ | ❌ (decisión: detalle completo en Precisión) | ✅ | ✅ |
| Script / backtesting semiautomático (`src/script/simular.ts`: reglas EMA/SMA/ATR con vetos sobre velas cerradas, dibujo de zonas, resumen de aciertos/expectancy/PF) | ❌ | ❌ | ❌ | ✅\* existe sin gate; se gatea en Arsenal |
| Puente MT5: asistente de 3 pasos, credenciales en `secureStorage`, descarga M1 30 días (`src/features/sources/mt5.ts`) | ❌ | ❌ | ❌ | ✅\* existe sin gate; se gatea en Arsenal |
| Ajustes corporativos (`split`/`dividend`/`rollover` en `src/features/library/`) | ❌ | ❌ | ⏳ parcial/pendiente: no vender como completo | ⏳ igual |
| Simulador prop firm / reto (objetivo, drawdown máximo, pérdida diaria, días mínimos, pass/fail) | ❌ | ❌ | ❌ | ⏳ **no existe**: no anunciar |
| Monte Carlo de cuenta / probabilidad de pasar un reto / riesgo de ruina | ❌ | ❌ | ❌ | ⏳ **no existe** como producto (solo el bootstrap del coach, reutilizable) |
| Respaldo cifrado / sincronización entre dispositivos | ❌ | ❌ | ❌ | ⏳ **no existe**: no anunciar |
| Soporte prioritario / acceso anticipado | ❌ | ❌ | ❌ | ⏳ es política comercial futura, no una función |

Correcciones respecto a borradores previos: Precisión **no** tiene «revisión
de sesiones/rutina» ni «replay avanzado» como piezas separadas; lo que tiene
es el coach sobre dibujos + operaciones del diario. Arsenal hoy sí puede
apoyarse en dos cosas reales (script y MT5 gateados), pero prop firm y Monte
Carlo de cuenta son construcción futura.

### Qué debe sentir cada plan

- **Pulso — «ya no tengo freno»:** elimina los frenos. Replay ilimitado,
  biblioteca amplia, import CSV/CSV.GZ, diario completo escribible, cuenta
  papel con SL/TP y brackets, exportar diario, y todo offline/local (ventaja
  real frente a las apps web-only).
- **Precisión — «deja de repetir errores»:** vende corrección, no volumen.
  Todo Pulso más coach completo, validación de intención dibujada, MFE/MAE
  por operación e informe exportable del coach. Es el plan popular.
- **Arsenal — «todo para preparar el reto»:** todo Precisión más script de
  backtesting y puente MT5. Se abre o se destaca de verdad cuando existan el
  simulador prop firm y/o el Monte Carlo de cuenta; hasta entonces no se
  anuncia con esas funciones.

## 4. Permisos: estado real hoy y destino por plan

### Hoy (verificado en código, 2026-12-10)

- El Worker emite **siempre las mismas 5 features**
  (`replay, journal, export, import, coach`) para trial y cualquier
  plan activo: **no hay niveles por plan**
  (`klinario-saas/src/entitlement.ts`). Hoy el Worker sigue emitiendo un
  trial de 7 días con todas las features; en el diseño destino el trial se
  elimina: la cuenta nueva es Esencial gratis permanente (§1, §4).
- La tabla `plans` y `src/shared/pago/plans.ts` tienen los planes antiguos
  `1m/3m/6m/12m` (30/999, 90/2547, 180/4496, 365/7792 centavos).
- El cliente (`src/shared/entitlement.ts`, `Permisos`) solo expone
  `replay`, `descargar`, `exportar`, `coachVisible` y `lectura`. Las
  features `journal` e `import` del JWT **no llegan a ningún gate**.
- Con gate hoy: replay (chart), `coachVisible` (panel del diario, pips del
  coach y captura de dibujos en chart), `exportar` (diario JSON y botón) y
  `descargar` (descarga de datasets en sources/library).
- Sin gate hoy: escribir en el diario, importar CSV, ticket/cuenta papel,
  intención, script, MT5, biblioteca/ajustes y captura de pantalla (la
  captura solo depende de `coachVisible` en chart).

### Destino por plan (a implementar, §8)

| Feature del Worker | Esencial | Pulso | Precisión | Arsenal |
|---|---|---|---|---|
| `replay` básico (replays de hasta 31 días, dibujo y operativa solo a mercado sin SL/TP automáticos) | ✅ | ✅ | ✅ | ✅ |
| `replay` completo (cuenta papel, brackets, trailing) | ❌ (solo market manual sin SL/TP ni trailing) | ✅ | ✅ | ✅ |
| `journal` | ⚠️ hasta 10 operaciones creadas en total | ✅ | ✅ | ✅ |
| `import` | ⚠️ 1 solo archivo CSV de hasta 31 días por importación | ✅ | ✅ | ✅ |
| `download`/`export` (permiso único de descarga/exportación, decisión B2) | ⚠️ Binance: 1 solo activo, un símbolo fijo por vez; exportar según B2 (ver nota) | ✅ | ✅ | ✅ |
| `export` (diario JSON e informe) | ❌ | ✅ | ✅ | ✅ |
| `coach` | ❌ | ❌ | ✅ | ✅ |
| `script` (nueva) | ❌ | ❌ | ❌ | ✅ |
| `mt5` (nueva) | ❌ | ❌ | ❌ | ✅ |

Sin trial: el usuario nuevo es **Esencial gratis permanente** (replay
básico de hasta 31 días con dibujo y operativa solo a mercado sin SL/TP
 automáticos + descargar 1 solo activo de Binance + 1 solo archivo CSV
de hasta 31 días por importación + diario de hasta 10 operaciones
creadas + referidos al 10 %). Esencial es el estado por defecto de
toda cuenta sin pago activo: **al vencer una suscripción, el usuario vuelve
a Esencial gratis**.

## 5. Lo que NO existe (no anunciar hasta construirlo)

- Simulador prop firm/reto con veredicto pass/fail.
- Monte Carlo de cuenta (probabilidad de pase, peor racha, riesgo de ruina)
  como herramienta de usuario. La base reutilizable es
  `bootstrapConfianza` (`src/coach/azar.ts`): remuestrea resultados con
  semilla reproducible, pero no es un simulador de reto.
- Respaldo cifrado entre dispositivos ni sincronización.
- Revisión de sesiones/rutina como pieza separada del coach.
- Ajustes corporativos completos.

## 6. ATLOS: datos técnicos vigentes (conservados)

Fuente original: `docs/proyectid/monetizacion-saas-atlos.md` (eliminado).

| Dato | Valor real |
|---|---|
| Comisión | 1 % por transacción (puede acumularse si no se cobra en ese pago; mirar `Fee`, no calcular `Amount × 0,99`) |
| Custodia | Non-custodial: el pago va a la wallet del comercio |
| KYC | No para el comercio |
| Cabecera de firma del postback | `Signature` (no `X-Signature`) |
| Algoritmo | HMAC-SHA256 del **cuerpo crudo**, en base64 |
| Idempotencia | Sin cabecera: clave `TransactionId`, único en BD |
| Reconciliación | Obligatoria: cron con `Transaction/List` cada 15 min |
| API REST | `https://api.atlos.io/gateway/rest/`, cabecera `ApiSecret` |
| Suscripciones ATLOS | Recurrencia `day`/`week`/`month`/`year` |

- **Flujo:** la app pide `POST /api/checkout {planId, ref?}` con Bearer →
  el Worker crea la orden `pending` → llama a `Invoice/Create` → ATLOS
  devuelve `PaymentLink` → la app lo abre en el navegador
  (`abrirNavegador` de `src/auth/servidor.ts`) → ATLOS envía el postback
  firmado → el Worker verifica firma sobre el body crudo, valida orden,
  monto (`OrderAmount`/`OrderCurrency`) y estado, marca `paid` y extiende
  el entitlement → la app consulta `GET /api/entitlement`.
- **Contrato Worker ya listo:** `GET /api/plans` público
  `{data:[{id,dias,centavos}]}` y `POST /api/checkout` autenticado →
  `201 {data:{order_id, payment_url, amount_centavos, currency:'USD'}}`
  (`klinario-saas/src/checkout.ts`). La app aún no llama a ninguno de los
  dos: ese es el hueco principal de cliente.
- **Webhook:** responder 200 rápido; comparación de firma en tiempo
  constante; si el framework re-serializa el JSON, la firma falla.

## 7. Infraestructura SaaS vigente (conservada)

Fuente original: `docs/proyectid/opciones-sin-costo-saas.md` (eliminado).

Cloudflare Workers + D1 + KV + Cron, plan gratuito, sin tarjeta. Límites a
vigilar: **10 ms de CPU por invocación** (HTTP y cron; HMAC y auth deben
medirse), 100 000 requests/día, D1 500 MB por base, Cron 5 triggers por
cuenta. HTTPS automático. `crypto.subtle` cubre HMAC/SHA-256/Ed25519 sin
dependencias. Desde el 2026-09-01 D1 aplica límites diarios del plan free:
al superar filas leídas las queries fallan hasta las 00:00 UTC (no se
pierden datos). Receta operativa: agrupar consultas (máx. 50 por
invocación) y no usar KV para todo (1 000 escrituras/día en free).

## 8. Implementación pendiente (orden acordado)

1. **Niveles por plan en el Worker.** `entitlement.ts` debe emitir las
   features según el plan (§4), no siempre las mismas 5. Sustituir los planes
   `1m/3m/6m/12m` por `pulso`/`precision`/`arsenal` (999/1999/2999 centavos,
   30 días) en `klinario-saas/schema.sql` + `seed.sql` y en
   `src/shared/pago/plans.ts`. Añadir features `script` y `mt5` cuando se
   gateen.
2. **Gates que faltan en cliente.** Exponer `importar`/`journal` (o
   equivalente) en `Permisos` (`api.ts` ya mapea `puedeImportar` desde el
   JWT) y aplicarlos en: escritura del diario, import CSV, ticket/cuenta
   papel, script, MT5 e informe del coach (dentro de `exportarCoach`).
   Incluir los cupos de Esencial (cableados en Fases 2+0): replay e import
   de hasta 31 días (dibujo y operativa solo a mercado sin SL/TP automáticos),
   descarga de Binance limitada a 1 solo activo (un símbolo fijo por vez),
   import limitado a 1 solo archivo CSV de hasta 31 días por importación
   y diario de hasta 10 operaciones creadas en total.
   Todo entra por los puertos de `src/app/ports.ts` sin romper
   `npm run fronteras`.
3. **Cliente de planes y checkout.** En `src/features/suscripcion/api.ts`,
   reutilizando el patrón BASE + `obtenerAccessToken` + refresh ante 401:
   `GET /api/plans`, `POST /api/checkout` con `planId` y `ref` opcional,
   validación y apertura de `payment_url`. Diálogo de planes estilo
   `src/features/referidos/view.ts`, botón en Ajustes, textos i18n es/en y
   tests.
4. **Eliminar el trial y partir el gate `replay`.** El Worker deja de emitir
   el trial de 7 días: toda cuenta sin pago activo es Esencial gratis
   permanente. El gate `replay` se parte en dos niveles: básico (replays de
   hasta 31 días, dibujo y operativa solo a mercado sin SL/TP automáticos)
   para Esencial y completo (cuenta papel,
   brackets, trailing) desde Pulso. La renovación **suma** los 30 días del
   plan a la fecha de fin actual (`entitlements.expires_at`): los días ya
   pagados no se pierden. Queda fijar un test que lo verifique; no hay
   `trial_ends_at` en el diseño destino porque no hay trial.
5. **Referidos en servidor de punta a punta** (documento único:
   `plan_referidos.md` §8): validar `ref` en checkout, devengar según la
   tabla por plan del referidor (Esencial 10 % · Pulso 20 % · Precisión 25 % ·
   Arsenal 30 %) **solo sobre la primera compra del referido** (las posteriores no devengan) y vesting de 30 días. Solo el referidor Esencial recibe además el bonus de `plan_referidos.md` §2: 2 días gratis en Pulso por cada pago (de cualquier nivel, incluidas renovaciones), acumulables si llega otro pago antes de que venzan, con vuelta a Esencial al agotarlos; por referidos no se sube más allá de Pulso. Hoy el cliente guarda el código pero
   el servidor no lo conecta.
6. **Arsenal de verdad (fase posterior):** simulador prop firm y Monte Carlo
   de cuenta reutilizando `bootstrapConfianza`. Hasta entonces, Arsenal se
   vende solo con script + MT5 gateados.

Verificación por lote (según `AGENTS.md`): tests afectados o `npm test`
(cobertura 85 %), `tsc --noEmit`, `typecheck:tests`, `npm run fronteras`;
si cambia el bundle, `npm run build && npm run presupuesto`. Commits en
español con prefijo de tipo, por rutas explícitas, sin push hasta orden
expresa.

## 9. Decisiones cerradas relacionadas

- **B3 (primer arranque):** con red y registro (Gmail + código de un uso) se
  entra y se guardan sesión y caché firmada; después se trabaja offline. Sin
  red en el primer arranque: modo lectura hasta registrarse.
- **S5-3b (respaldo de sesión):** nativo Android (Keystore) y PC
  (safeStorage) + IndexedDB; en web/PWA por IP sin HTTPS se acepta el
  respaldo en claro de `web-crypto.ts` como último recurso.
- **B2 (descargar datos):** permiso único de descarga/exportación ligado a
  la feature `export` del Worker; no se separa `download`. El cupo de
  Esencial (descargar 1 solo activo de la red) debe aplicarse sobre ese
  permiso único sin separarlo: **1 solo activo de Binance, un símbolo fijo
  por vez** (para descargar otro símbolo distinto, primero hay que borrar el anterior).

## 10. Archivos clave

| Archivo | Rol |
|---|---|
| `src/shared/entitlement.ts` | `Entitlement`, `Permisos`, `permisosDe` fail-closed con gracia 24 h |
| `src/features/suscripcion/api.ts` | Cliente del entitlement; aquí va planes/checkout |
| `src/features/suscripcion/orchestrator.ts` | Refresco 6 h + `visibilitychange` + `online` |
| `src/features/suscripcion/model.ts` | `permisosVigentes`, `refrescarDerecho` |
| `src/app/ports.ts` | Contratos entre features (`ChartApi`, `JournalApi`, `DockApi`, `ScriptApi`, `SourcesApi`, `EntitlementApi`…) |
| `klinario-saas/src/entitlement.ts` | Features firmadas por el Worker (hoy sin niveles) |
| `klinario-saas/src/checkout.ts` | `POST /api/checkout` (orden `pending` + factura ATLOS) |
| `klinario-saas/src/atlos-webhook.ts` | Verificación HMAC/monto/moneda y extensión |
| `klinario-saas/schema.sql`, `seed.sql` | Tabla `plans(id, dias, centavos)` |
| `src/shared/pago/plans.ts` | Planes actuales en cliente (a sustituir) |
| `src/auth/servidor.ts` | `obtenerAccessToken`, `refreshTokens`, `abrirNavegador` |

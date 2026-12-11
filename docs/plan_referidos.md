# Programa de referidos — diseño definitivo en servidor

> Documento único y vigente de referidos (cliente + Worker + ATLOS).
> Fecha: 10 de diciembre de 2026.
> Sustituye por completo al modelo anterior (libro offline con `.lic`, días/USDT mezclados,
> snapshot `.klrsnap` manual y ejemplos de CLI que no existían en el repo).
> Estado: **diseño aprobado, sin implementar**. Se implementa por fases (§8).
> Los pagos, planes y ATLOS se documentan en `plan_suscripcion_pagos.md`.

---

## 1. Idea del programa

Los usuarios gratis buscan referidos para ganar más, y a medida que ganan más quieren subir
de plan. El programa es a la vez captación de usuarios y venta de planes:

- Todo usuario con cuenta puede compartir su código y ganar comisión.
- **Cuanto mayor es el plan del referidor, mayor es su % de comisión.**
- El salto entre planes se justifica solo: «pasa a Arsenal y tus referidos te pagan un 30 % en
  vez de un 20 %».

## 2. Comisión por plan del referidor (aprobado)

El % depende del **plan activo del referidor** el día de la **primera compra** del referido. Se aplica **solo sobre esa primera compra**; las compras posteriores del mismo referido (renovaciones u otras) **no generan comisión**, sobre el monto pagado, en centavos exactos.
Esencial es un plan gratis permanente: no existe trial de 7 días ni nada que venza.

| Plan del referidor | Precio | Comisión sobre la primera compra del referido |
|---|---|---|
| **Esencial** (gratis permanente, sin trial) | 0 $ | **10 %** |
| **Plan 2 — Pulso** | 9,99 $ | **20 %** |
| **Plan 3 — Precisión** | 19,99 $ | **25 %** |
| **Plan 4 — Arsenal** | 29,99 $ | **30 %** |

> Sin trial: el usuario nuevo es Esencial gratis permanente — no hay periodo
> de prueba con fecha de caducidad — y gana al 10 % desde el primer día,
> igual que cualquier usuario Esencial.

### Bonus del referidor gratis: 2 días en el nivel siguiente (aprobado)

Además de su comisión, el referidor **Esencial** recibe un bonus en días
cuando un referido suyo **paga**: aplica **solo a usuarios gratis**
(Esencial); un referidor de pago (Pulso, Precisión o Arsenal) no recibe
estos 2 días.

- Gana el **10 %** de esa primera compra (tabla de arriba); las compras posteriores del mismo referido no generan comisión.
- Y además obtiene **2 días gratis en Pulso**: da igual el nivel de pago del referido (Pulso, Precisión o Arsenal); el bonus es siempre 2 días en Pulso.
- Si dentro de esos 2 días otro referido suyo paga, se mantiene en Pulso y a esos días se le **suman otros 2** (se acumulan), y así sucesivamente con cada pago nuevo.
- Al agotarse los días acumulados sin otro pago nuevo, **vuelve a Esencial (gratis)**, como al vencer una suscripción (`plan_suscripcion_pagos.md` §1). Y no pierde para siempre el rango: si **después**, ya de vuelta en Esencial, refiere de nuevo a un usuario de pago, **vuelve a subir igual** — 2 días en Pulso por ese pago, más el 10 % si es la primera compra de ese referido, acumulables como arriba.
- Por referidos **no sube más allá de Pulso**: ni Precisión ni Arsenal se obtienen por este bonus; esos niveles solo se alcanzan pagándolos.
- Los días en Pulso por este bonus **no suben su comisión**: sigue al **10 %**. La comisión solo sube si el propio referidor **paga** su suscripción (Pulso pagado 20 %, Precisión pagada 25 %, Arsenal pagado 30 %); los días gratis ganados por referidos no cuentan como plan pagado a efectos del %.

Es un ascenso temporal de permisos vía entitlement, no saldo de días del
modelo local viejo (§4), que queda retirado. La acumulación de días, que la comisión no sube con el bonus y que la comisión es solo por la primera compra están decididos (arriba); los **2 días del bonus se mantienen por cada pago**, incluidas las renovaciones, aunque esas renovaciones no devenguen comisión.

### Cuánto gana en la práctica (por la primera compra del referido)

| El referido paga… | 10 % (Esencial) | 20 % (Pulso) | 25 % (Precisión) | 30 % (Arsenal) |
|---|---|---|---|---|
| Pulso 9,99 $ | 1,00 $ | 2,00 $ | 2,50 $ | 3,00 $ |
| Precisión 19,99 $ | 2,00 $ | 4,00 $ | 5,00 $ | 6,00 $ |
| Arsenal 29,99 $ | 3,00 $ | 6,00 $ | 7,50 $ | 9,00 $ |

Ejemplo: un referidor Arsenal con 5 referidos en Precisión gana 5 × 6,00 $ = **30,00 $ una sola vez** (por sus primeras compras), justo lo que cuesta un mes de su plan. «Tu plan se paga solo» con esas 5 primeras compras.

## 3. Reglas del programa

1. **El % se congela el día de la primera compra del referido**, según el plan **pagado** del referidor en ese momento. Solo esa primera compra devenga; las compras posteriores del mismo referido no generan comisión, aunque el referidor haya subido de plan después. Lo pendiente de esa primera compra no cambia. Los días en Pulso ganados por referidos (§2) no cuentan como plan pagado: durante esos días la comisión sigue al 10 % de Esencial.
2. **Centavos exactos**, sin redondeos a enteros: 20 % de 9,99 $ = 2,00 $ (199,8 → 200
   centavos, redondeo bancario simple sobre el monto de la orden en D1). La base es siempre
   `orders.amount_centavos`, nunca un dato del cliente ni del payload.
3. **Vesting de 30 días** desde el pago. El devengo nace `pendiente` y a los 30 días pasa a
   `disponible` (cron horario existente).
4. **Cobro a partir de 10,00 $ disponibles**, manual por Telegram a `@klinario_admin` en v1
   (ATLOS es non-custodial: no hay payout automático). El saldo no caduca.
5. **Sin autorreferidos:** el comprador no puede usar su propio código (el servidor lo rechaza
   en el checkout; la compra sigue, simplemente sin comisión).
6. **Una atribución por comprador:** el primer `ref` válido gana; no se pisa una atribución
   vigente (90 días en el cliente).
7. **Sin bonus al comprado en v1:** se retira la promesa actual de «10 % más de días» del
   mensaje de compartir. Solo gana el referidor.
8. **El código no otorga nada por sí solo:** solo identifica quién trajo la venta. Nada se
   acredita sin un pago verificado por ATLOS.
9. **Bonus de 2 días solo para el referidor Esencial** (§2): por la primera compra de un usuario de pago (de cualquier nivel) con su código, el referidor gratis gana su 10 % **más 2 días gratis en Pulso**. El bonus de 2 días se mantiene **por cada pago**, incluidas renovaciones (que no devengan comisión). Si antes de que venzan llega otro pago, se mantiene en Pulso y los días se acumulan (+2 por pago). Si se agotan sin otro pago nuevo, vuelve a Esencial gratis; y si después refiere de nuevo a un usuario de pago, vuelve a subir igual (+2 días en Pulso, acumulables). Por referidos no sube más allá de Pulso. No es un bonus al comprador (regla 7).

## 4. Estado actual verificado (10/12/2026)

### Cliente (`src/features/referidos/` + `src/referidos/`)

- Código propio `KL-XXXXXX-Y` (checksum módulo 31) generado **en el dispositivo** y guardado
  en IndexedDB; el servidor nunca lo conoce.
- `?ref=` capturado al arrancar (`capturarRefDesdeUrl`) y guardado 90 días como atribución
  pendiente. Nunca se envía: no hay checkout en el cliente.
- Diálogo con mi código, copiar/compartir enlace, y acumulado cargado **a mano** vía archivo
  `.klrsnap` firmado (el CLI que lo emite, `tools/referidos.mjs`, **no existe** en el repo: el
  camino manual está roto).
- Dominio local completo y testeado pero del modelo viejo: libro de eventos con dos economías
  mezcladas (días con topes 45/90 y USDT enteros al 20 % sobre el primer pago).

### Servidor (`klinario-saas/`)

- Esquema D1 con `referrers`, `referral_touches`, `referral_events` y `orders.ref`, **sin uso**.
- `POST /api/checkout` acepta `ref` (≤64 caracteres) y lo guarda **sin validar**.
- El webhook de ATLOS verifica HMAC/monto/moneda y extiende el entitlement; **nunca lee
  `orders.ref` ni devenga nada**.
- El cron trae solo un comentario de vesting; no hay balances ni endpoint de referidos.
- El entitlement no emite `codigoPropio` (que el README de la feature afirme lo contrario es
  un desfase documentado).

## 5. Diseño destino (patrón estándar verificado)

Investigado en fuentes del sector (guía de Creem de sistemas de referidos 2026, patrones de
programas de afiliados con Stripe, diseño anti-fraude de ledgers). El patrón coincide con lo que ya pedían las reglas locales *antes* de la tabla por plan de §2
(vesting 30 días, solo tras pago verificado) y corrige lo que falta. El % aplicable es el de
§2, según el plan del referidor; el antiguo 20 % fijo del modelo local queda sustituido. Principios:

1. **Libro append-only:** nadie edita contadores. Los saldos (pendiente/disponible/pagado) se
   derivan de los eventos. Cada replay de webhook o reintento es un no-op seguro.
2. **Idempotencia en la BD:** unicidad garantizada por índice único, no por memoria del
   proceso. Un devengo por orden pagada, y solo si es la primera compra del pagador; las compras posteriores no devengan.
3. **Devengo solo desde el servidor verificado:** el webhook de ATLOS (ya verifica firma
   HMAC, monto y moneda) y la reconciliación del cron llaman a **una única función**
   «orden pagada», para que ambos caminos no diverjan ni dupliquen.
4. **Atribución única y fijada antes de pagar:** el `ref` viaja en el checkout, se valida
   contra el registro del servidor y queda en la orden. Sin código válido no hay comisión,
   pero la compra nunca se bloquea.
5. **Dinero en enteros:** centavos en D1, sin floats.

### Flujo completo

1. El referidor comparte `https://…/?ref=KL-…`. El comprador abre la app: si el código valida,
   se guarda como atribución pendiente (90 días, first-touch).
2. El comprador crea el checkout: la app envía el `refPendiente`. El servidor valida formato
   + checksum, que el código exista y esté activo, y que no sea el propio comprador.
3. ATLOS cobra y llega el postback (o lo encuentra el cron). En la misma transacción:
   orden → `paid`, entitlement extendido, y devengo creado solo si es la **primera compra** del pagador (`pendiente`, `available_at` =
   `paid_at + 30d`, % según el plan del referidor en ese momento); las compras posteriores no crean devengo. Si el referidor es **Esencial**, esa misma transacción le concede además el bonus de §2: **2 días gratis en Pulso por cada pago** (cualquiera que sea el nivel pagado por el referido, incluidas renovaciones), acumulables si llega otro pago antes de que venzan, y con vuelta a Esencial al agotarlos (§2).
4. A los 30 días el cron pasa el devengo a `disponible`.
5. El referidor consulta su saldo en la app (`GET /api/referrals/me`) y pide el cobro por
   Telegram a partir de 10,00 $ disponibles.
6. Reembolsos/fraude: evento `anulado` manual con motivo; nunca se borran eventos.

## 6. Modelo de datos (D1)

Se reutilizan las tablas existentes con estos ajustes (migración aditiva):

- `referrers`: se añade `user_id` único (FK a `users`), `estado` pasa a ser simplemente el
  registro activo/suspendido del código. La moneda del libro es **centavos USD**: se retiran
  de las reglas los modos `dias`/`usdt` y los topes del modelo viejo.
- `orders.ref`: guarda el código **canónico validado** (o `NULL` si no validó).
- `referral_events`: ledger append-only. Tipos que se usan en v1: `devengo`,
  `vesting`, `pago`, `anulado`. Cada `devengo` guarda: código, pagador (`user_id`), orden,
  monto base en centavos, % aplicado y comisión en centavos. El índice único pasa a ser
  **una fila de devengo por orden** (`ux_devengo_order`), en lugar del antiguo
  `ux_devengo_payer` (que limitaba a una sola comisión por pagador; ese límite vuelve a ser válido en concepto, porque ahora la comisión es solo sobre la primera compra, no en cada pago).
- Saldos: consulta agregada sobre eventos (pendiente/disponible/pagado), nunca contadores
  editables.

> Nota de migración: la BD remota aún no tiene datos de referidos (las tablas están vacías),
> así que la migración es limpia: se recrean los índices sobre tablas sin uso.

## 7. API

| Endpoint | Uso |
|---|---|
| `GET /api/referrals/me` (Bearer) | Mi código propio, saldos (pendiente/disponible/pagado en centavos) y últimos movimientos |
| `POST /api/checkout` `{planId, ref?}` | El `ref` se valida (§5.2); código inválido o propio → la orden se crea con `ref = NULL` |
| Webhook ATLOS + cron de reconciliación | Devengo idempotente en la misma transacción que marca `paid` |
| Cron horario | `pendiente → disponible` a los 30 días |

El código propio lo **emite el servidor** en el primer `GET /api/referrals/me` (único,
inmutable, ligado al `user_id`). Los códigos generados localmente por versiones anteriores
no valen: no están registrados.

## 8. Fases de implementación

1. **Servidor:** migración D1 (§6), módulo `referrals.ts` en el Worker (checksum, alta de
   código, validación, devengo, vesting), endpoints de §7, cableado en checkout/webhook/cron
   con una única función «orden pagada», y casos nuevos en el smoke test del Worker:
   replay de webhook sin doble devengo, autorreferido rechazado sin bloquear la compra,
   código inválido ignorado, % correcto por plan del referidor, vesting a los 30 días.
2. **Cliente:** cliente mínimo de checkout en `src/features/suscripcion/api.ts` enviando el
   `refPendiente`; consulta de referidos contra el servidor; diálogo nuevo (mi código del
   servidor, pendiente/disponible/pagado, pedir cobro); retirada del camino `.klrsnap` y del
   modelo local de días/USDT; último saldo cacheado solo para lectura offline.
3. **Cierre:** tests afectados + `tsc --noEmit` + `typecheck:tests` + `fronteras`; actualizar
   este documento, `docs/plan_suscripcion_pagos.md` (§ referidos) y los README de la feature;
   checklist de despliegue (migración D1 remota + `wrangler deploy`, por orden expresa).

Fuera de alcance en v1: bonus al comprado, payout automático (ATLOS es non-custodial),
panel de administración web, atribución first-touch en servidor anterior al checkout.

## 9. Texto para la app (condiciones v2)

> ### Programa de referidos
>
> Comparte tu código. Cuando alguien compre con él por primera vez, ganas una comisión sobre **esa primera compra**; las compras posteriores de ese mismo usuario no generan comisión:
>
> - Plan Esencial (gratis permanente, sin trial): **10 %**
> - Pulso: **20 %** · Precisión: **25 %** · Arsenal: **30 %**
>
> La comisión queda pendiente 30 días y después pasa a disponible. Puedes pedir el cobro
> desde 10,00 $ disponibles; el saldo no caduca. Si eres Esencial (gratis) y alguien paga con tu código —sea cual sea su nivel—, además del 10 % de su primera compra recibes **2 días gratis en Pulso por cada pago**, incluidas renovaciones. Si otro pago llega antes de que venzan, te mantienes en Pulso y los días se acumulan (+2 por pago); si se agotan, vuelves a Esencial gratis, y si después refiere de nuevo a un usuario de pago, vuelves a subir igual. Por referidos no subes a Precisión ni a Arsenal: esos niveles se pagan. Esos días en Pulso tampoco suben tu comisión: sigues al 10 % hasta que pagues tu propio plan (Pulso pagado 20 %). Subir de plan pagándolo sube tu % en las primeras compras futuras de tus referidos. Recomendarte a ti mismo no cuenta. No hay promesa de ingresos: ganas solo si
> alguien paga por primera vez con tu código.

## 10. Anti-fraude (resumen)

| Ataque | Defensa |
|---|---|
| Inventar un código | No existe en el servidor → sin comisión |
| Autoreferirse | Rechazado en el checkout (comprador = dueño del código) |
| Doble devengo por replay del webhook | Índice único por orden + misma función en webhook y cron |
| Pagar y pedir reembolso para quedarse la comisión | Vesting de 30 días + evento `anulado` |
| Manipular el monto para inflar la comisión | La base es `orders.amount_centavos` de D1, nunca el payload |
| Cuentas gratis nuevas para farmear | Esencial gana solo 10 % y nada se devenga sin pago verificado; el bonus de 2 días en Pulso (§2) también exige un pago verificado de un referido, nunca el solo registro |

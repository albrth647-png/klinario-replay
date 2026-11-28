# Sistema de referidos — arquitectura definitiva

> Estado: **R0–R4 implementadas y en verde** (383 pruebas, `npm run check` exit 0). Queda §18 (inglés),
> publicar la PWA para tener dominio y, con él, los App Links del §17.5.
> Fecha: 25 de noviembre de 2026 (rev. 1.3, 27/11/2026).
> Depende de `plan_pagos_licencias.md` (token `.lic`, modo A/B, precios del §8).
>
> **Decisiones cerradas por el dueño del producto:**
>
> 1. **Prueba de 7 días** para todos los usuarios nuevos.
> 2. Los usuarios **en prueba** ganan beneficios **en días**, nunca en cripto.
> 3. Solo los usuarios **de pago** ganan beneficios en **USDT**.
> 4. La acumulación de comisiones se paga **solo en BEP-20** y con un **mínimo de 10 USDT**.
> 5. Topes aprobados: **45 días pendientes** para el usuario en prueba y **90 días al año** para el
>    referidor de pago en modo `dias`.
> 6. El bonus del **+10% al comprador se queda**: es el único motivo por el que el código llega a tus manos.
> 7. La acumulación de USDT es **indefinida** y se paga **solo al llegar a 10 USDT** BEP-20.
>
> **Revisión 1.1 (27/11/2026).** Tres correcciones que impedían implementar R0 tal como estaba escrito
> (G1, G2, G3), cinco huecos de dinero o de auditoría (G4–G9) y dos promesas sin comando (G10, G11).
> Además, el libro de referidos deja de hablar de centavos: **todos los saldos y comisiones son USDT
> enteros**. Los precios del plan de pagos no cambian (§4.2).
>
> **Revisión 1.2 (27/11/2026).** Se añaden los dos capítulos que faltaban para vender fuera de aquí:
> §17 enlaces de referido (**la PWA es la primera distribución**, así que el enlace tiene que funcionar
> sin APK y sin App Links) y §18 la app en inglés.
>
> **Revisión 1.3 (27/11/2026) — cierre de la implementación.** Lo escrito en §9.2 y §17.2 ya está en el
> código, no solo en el papel:
>
> - **Checksum EIP-55** (`src/license/eip55.ts`, keccak con `@noble/hashes`): `direccion` rechaza una
>   dirección mixta con el checksum roto y `auditar` la marca como `direccion_invalida`. Las direcciones
>   todo en minúsculas se aceptan porque no llevan información de checksum; se guardan en minúsculas.
> - **`@capacitor/share` instalado** (v7, la que empareja con `@capacitor/core` 7): la rama del APK ya
>   usa el paquete oficial en vez de `Capacitor.Plugins.Share`. La PWA no lo carga nunca (import
>   dinámico solo si `isNativePlatform()`), y así el *bundle* web no engorda: se comprobó que la
>   palabra `keccak` no aparece en `dist/assets`.
> - **`cobrar <comprobante>`**: registra la venta y devenga en un solo paso, para no teclear dos veces
>   el mismo TXID. El comprobante lleva `Desde:` (el pagador) porque `registrarVenta` lo necesita.
> - **i18n (§18) sigue pendiente**: es lo único grande que falta del plan.

---

## 1. El principio que ordena todo: el código atribuye, no otorga

En `plan_pagos_licencias.md` §3 hay una regla que no se puede romper: **solo dos cosas dan derecho de
uso**, un TX verificado en la cadena o un `.lic` firmado. Si un código de referido añadiera días por sí
solo, cualquiera inventaría `KL-ABC-123` y tendría licencia gratis.

Consecuencia de diseño:

| El código de referido... | |
|---|---|
| ¿Da días al instante en el cliente? | **No.** |
| ¿Da derecho de uso? | **No.** Nunca. |
| ¿Qué hace? | Identifica quién trajo al comprador, para que el dueño aplique el extra al firmar. |
| ¿Dónde se aplica? | En el modo B (`.lic` firmado). **Nunca en el modo A** (verificación automática por TXID), porque ahí el monto tiene que coincidir exacto con la tabla del §8. |

Y una consecuencia operativa que hay que asumir: **si el comprador compra en modo A y no te cuenta el
código, la comisión no existe.** Nadie se la inventa. Precisamente por eso el comprador recibe un bonus
en días (§4): ese bonus es el motivo por el que reporta el código junto al TXID.

---

## 2. La prueba de 7 días

- Se abre en la **primera ejecución**, sin registro, sin email, con todas las funciones disponibles.
- Al séptimo día **no se bloquea**: pasa a modo lectura (sin exportación ni fuentes premium), igual
  que decía el §10.4 del plan de pagos.
- Sin servidor, la prueba es reiniciable borrando los datos locales. Es un agujero conocido y **no se
  tapa**: se asume, igual que el multi-equipo. Lo que sí importa es que del agujero **no salga valor
  monetizable**, y por eso los usuarios en prueba no ganan USDT (§3).

---

## 3. Las dos monedas: días y USDT

| | **Días** | **USDT** |
|---|---|---|
| Naturaleza | Deuda en especie | Deuda real |
| Coste para el dueño | ≈ 0 (ancho de banda) | Sale de caja |
| Quién puede ganarlos | Cualquiera, incluso en prueba | **Solo clientes de pago** |
| Se puede convertir a dinero | No, jamás | — |
| Dónde se acredita | Campo `dias_extra` del `.lic` | Libro de comisiones (§8) |

### 3.1 Regla de devengo (la que evita la granja de días gratis)

> **Los días ganados por un usuario en prueba quedan en estado `pendiente` y solo se acreditan cuando
> el referido PAGA.**

Sin esa regla, un usuario de prueba crea diez identidades, se autorefiere y tiene prueba infinita. Con
ella, ese usuario tiene un incentivo directo a que su referido compre: sus días están secuestrados
esperando esa compra. El sistema de referidos se convierte en el mejor cerrador de pruebas que puedes
tener.

---

## 4. Beneficios por perfil

| Perfil del referidor | Beneficio por referido **que paga** | Tope |
|---|---|---|
| **En prueba (7 días, no ha pagado)** | **+5 días pendientes** | 45 días pendientes; caducan a los 12 meses |
| **De pago, modo `dias`** | **+30 días** | 90 días al año |
| **De pago, modo `usdt`** | **20% del primer pago**, en USDT enteros (2 / 6 / 9 / 16) | Sin tope; sujeto al mínimo de pago de 10 USDT |
| **Comprador referido** (cualquiera) | **+10% de días del plan** | — |

Días canónicos de cada plan (coinciden con el campo `days` del `.lic`): `1m` = 30, `3m` = 90,
`6m` = 180, `12m` = 365. El bonus del 10% se redondea al alza:

| Plan | Días del plan | Bonus comprador (+10%) | Comisión (USDT enteros) | % real sobre el precio |
|---|---|---|---|---|
| `1m` | 30 | +3 | **2** | 20,0 % |
| `3m` | 90 | +9 | **6** | 23,6 % |
| `6m` | 180 | +18 | **9** | 20,0 % |
| `12m` | 365 | +37 | **16** | 20,5 % |

Cálculo, todo en enteros y redondeando **al alza** (el referidor nunca recibe menos del 20 %):

```
comision_usdt = ceil(centavos_del_plan × 20 / 10000)
              = 2 · 6 · 9 · 16      (999 · 2547 · 4496 · 7792)
```

El redondeo al alza cuesta 1,34 USDT si se venden los cuatro planes (31,66 → 33), unos 0,34 de media por
venta. Se acepta a cambio de que no exista ni un decimal en todo el libro.

**El modo se elige una vez**, al darse de alta como referidor. Cambiarlo requiere 30 días de aviso y
no afecta a comisiones ya devengadas.

**Al llegar al tope no se acumula nada más.** Un referidor en modo `dias` que ya tiene 90 días devengados
en el año no gana comisión en las conversiones siguientes hasta el 1 de enero; no hay conversión
automática a USDT ni días de reserva. Se dice así en las condiciones y en la app, y el referidor puede
cambiar a modo `usdt` con los 30 días de aviso. En la prueba el tope funciona igual: a los 45 días
pendientes, las conversiones siguientes no suman hasta que el usuario compre y libere el saldo.

### 4.1 Lo que **no** cambia: los precios

Los precios del §8 del plan de pagos siguen siendo **9,99 / 25,47 / 44,96 / 77,92 USDT** y `PLANES.centavos`
no se toca. La única diferencia es de representación:

| Capa | Unidad | Por qué |
|---|---|---|
| Cobro (`PLANES`, `montoEsperado`, TXID) | centavos y unidades mínimas de 18 decimales | el monto tiene que coincidir **exacto** con el §8 o el modo A rechaza el pago |
| Libro de referidos (`eventos.jsonl`) | **USDT enteros** | no hay redondeos posteriores, no hay 10¹² de error, no hay coma flotante |

Los centavos existen para cobrar y se quedan ahí. **Nunca entran en `eventos.jsonl`.**

### 4.2 Por qué el bonus del comprador va en días y no en precio

Si el descuento bajara el precio, el monto recibido dejaría de coincidir con la tabla del §8 y **se
rompería el modo A** (la verificación automática rechaza por debajo del precio exacto). Días extra =
el monto sigue siendo exacto, y el extra lo aplicas tú al firmar. Por eso el bonus es un *perk*, no un
requisito de compra.

---

## 5. Comprobación económica

**Coste de adquisición.** La comisión se paga solo sobre el **primer pago**, no sobre renovaciones:

| Plan vendido | Ingreso | Comisión | CAC real |
|---|---|---|---|
| `1m` | 9,99 | 2 | 20,0% |
| `3m` | 25,47 | 6 | 23,6% |
| `6m` | 44,96 | 9 | 20,0% |
| `12m` | 77,92 | 16 | 20,5% |

Un CAC de ~20% del primer pago, y cero en las renovaciones, es barato: es el precio de un cliente que
además llega pre-vendido. El único plan que se desvía es `3m` (23,6%), porque 5,09 redondeado al alza son 6;
son 0,91 USDT en un cliente de 25,47.

**Canibalización.** Con tope de 45 días pendientes, alguien que trae 9 conversiones compra el plan de
1 mes (9,99) y recibe 90 días → 3,33 USDT/mes, mejor que el plan de 12 meses (6,49/mes). Pero trajo 9
clientes de pago: sigue siendo rentable. El perfil que **sí** hay que vigilar es el referidor de pago
en modo `dias`: con techo de 90 días al año, tres conversiones al año y no vuelve a pagar nunca. Por
eso el techo es 90 y no 180.

**Efecto del tope de 45 días en la prueba:** como máximo, un usuario en prueba puede entrar a su
primera compra con 45 días regalados. Si eso preocupa, el mando es el número de días por conversión
(+5), no el tope.

---

## 6. Estados del beneficio

Nada se suma sin pasar por los estados. Cada cuenta de referidor tiene cuatro saldos separados:

```
pendiente_dias  → disponible_dias  → aplicado_dias
pendiente_usdt  → disponible_usdt  → pagado_usdt
```

| Estado | Significado |
|---|---|
| `pendiente` | La venta ocurrió y todavía no se ha cerrado el lote; el dueño la revisa antes de enviar. |
| `disponible` | Se puede aplicar (días) o pagar (USDT). |
| `aplicado` | Días ya metidos en un `.lic` firmado. |
| `pagado` | USDT ya enviado, con TXID de salida como evidencia. |
| `anulado` | Solo por `ajuste` manual y justificado (fraude detectado, devolución voluntaria). |

**Quién produce cada transición** (G4: el evento `vesting` existía en el §7.2 sin nadie que lo emitiera):

| Transición | Comando que la produce |
|---|---|
| `pendiente` → `disponible` (USDT) | `pagar` emite un `vesting` por **cada** devengo que va a consumir, antes del `pago` |
| `pendiente` → `disponible` (días) | `aplicar <codigo> --pid <pid>` emite `vesting` y luego `aplicado` |
| `disponible` → `aplicado` | `aplicar`, dentro del mismo `.lic` que se firma |
| `disponible` → `pagado` | `pagar`, con `txid_salida` en el evento `pago` |
| cualquiera → `anulado` | `anular <id> --motivo "…"`, siempre manual y con motivo escrito |

**No hay ventana fija de días.** El único gate es el humano: nada sale de tu cartera sin que revises el
lote y puedas `anular` un devengo antes de firmar el pago. En cripto no hay *chargeback*, así que una
espera larga no protege de nada que no se vea ya en el momento de atribuir (autoreferido, `payer`
repetido). Lo que sí es indefinido es la **acumulación**: los USDT disponibles no caducan nunca (§9).

---

## 7. Modelo de datos (`licencias/`, ya ignorado en git)

| Fichero | Contenido |
|---|---|
| `referidores.jsonl` | Alta y estado de cada referidor |
| `eventos.jsonl` | **Append-only**: `devengo`, `vesting`, `aplicado`, `pago`, `ajuste`, `expiracion` |
| `saldos.json` | Vista materializada; se **recalcula** desde `eventos.jsonl` |
| `pagos/<AAAA-MM-DD>.jsonl` | Lote de salida, con un TXID por referidor |
| `licencias.jsonl` | Ventas registradas: `txid`, `payer`, `plan`, `ref` (lo comparte con el plan de pagos) |

### 7.1 `referidores.jsonl`

```json
{"codigo":"KL-7F3A2C-Q","alias":"pedro","estado":"prueba","origen":"cli","modo":"dias","red_pago":"bep20","direccion":"0x…","creado":1795651200,"cambio_direccion":0}
```

`estado` ∈ `prueba` | `pago` | `suspendido`. `modo` ∈ `dias` | `usdt`. `red_pago` siempre `bep20` (§9).

`origen` ∈ `cli` | `app` — **de dónde salió el código, no quién es el referidor**. Es un campo aparte a
propósito: `estado` dice el perfil de cobro y `origen` dice si tú lo creaste o si el código nació en el
cliente (§8.2). Mezclarlos en un solo campo fue el origen de la contradicción de la v1.0.

### 7.2 `eventos.jsonl`

```json
{"id":"ev-3f9a1c2b","ts":1795651200,"tipo":"devengo","codigo":"KL-7F3A2C-Q","txid":"0x…","red":"bep20","plan":"3m","moneda":"usdt","usdt":6,"estado":"pendiente"}
{"id":"ev-a71d4e60","ts":1795737600,"tipo":"vesting","ref":"ev-3f9a1c2b"}
{"id":"ev-5c8b0d21","ts":1798790400,"tipo":"aplicado","codigo":"KL-7F3A2C-Q","pid":"klr-00042","dias":9,"ref":"ev-a71d4e60"}
{"id":"ev-0f5e7a91","ts":1798761600,"tipo":"pago","codigo":"KL-7F3A2C-Q","usdt":12,"consume":["ev-3f9a1c2b","ev-0f5e7a91"],"txid_salida":"0x…","lote":"2027-01","red":"bep20"}
```

Tres cosas que hay que leer bien:

1. **No hay campo `base` ni `cantidad`.** El monto de la venta ya está en `licencias.jsonl`, y duplicarlo en
   el evento abría la puerta a que divergieran (G1, G6). El `devengo` guarda `plan` y `usdt`; `auditar`
   recalcula `usdt` desde `PLANES` y compara.
2. **`consume` no se incluye a sí mismo.** El `pago` declara qué devengos cierra; el propio evento de pago
   no es uno de ellos. Si se lista a sí mismo, `auditar` lo rechaza.
3. **Los ids son direccionables por contenido** (G7): `ev-` + los 8 primeros hex de
   `sha256(txid)` para un `devengo` (idempotencia gratis: el mismo TXID da el mismo id), y
   `sha256(prev_id + tipo + ts)` para los demás. Nada de contadores: dos procesos en paralelo no colisionan.

El campo `consume` es el que impide pagar dos veces lo mismo: cada pago declara exactamente qué devengos
cierra.

### 7.3 Invariantes que el código debe imponer

1. **Idempotencia por `txid` entrante**: un solo `devengo` por transacción. Repetirlo no duplica nada.
2. **Una comisión por `(codigo, payer)` y para siempre.** `payer` es la dirección de quien pagó: la
   única identidad on-chain que no se puede falsear.
3. **`saldos.json` siempre reconstruible** desde `eventos.jsonl`. Nunca se edita a mano.
4. **Ningún pago sin `consume`**: si un evento `pago` no lista los devengos que cierra, el `auditar`
   lo marca como error.
5. **Ningún `devengo` sin venta registrada** (G1). El `txid` tiene que existir en `licencias.jsonl` con
   `plan`, `net` y `amount` coherentes con el §8. Si no, `venta_no_registrada`.
6. **Ningún `aplicado` sin `.lic` que lo respalde, y ningún `.lic` con `dias_extra` sin `aplicado`** (G9).
   `auditar --lics` lee los tokens firmados de `licencias/*.lic` y los cruza; es lo que impide reutilizar
   30 días ya gastados en un segundo pedido.
7. **Un `txid` = un `devengo`; un `payer` = un `devengo`.** Ni por código distinto ni en años distintos.
8. **Los ids son únicos por contenido**, no por contador (G7).
9. **El tope de 90 días/año se recalcula desde los eventos**, por **fecha de `devengo` en UTC** (G5).
   Nunca se guarda un contador editable, y devengar en diciembre y aplicar en enero no da dos cupos:
   el cupo es del año en que se devengó.

---

## 8. El código de referido

### 8.1 Formato

```
KL-7F3A2C-Q
```

Prefijo `KL-`, **6 caracteres** del alfabeto Crockford (sin `0 O 1 I L U`, que se confunden al leer por
teléfono) y **1 carácter de checksum**. ~1.000 millones de combinaciones: sobra para miles de
referidores y detecta el 100% de los errores de un solo carácter.

No lleva firma. No hace falta: **no otorga nada**. Solo tiene que ser único en tu libro y fácil de
dictar.

### 8.2 Reglas de emisión

Un código puede nacer de dos sitios, y esto resuelve la contradicción de la v1.0 (G2: se exigía `.lic`
para tener código, pero el usuario en prueba **no tiene `.lic`**):

| Origen | Cuándo | Cómo queda en el libro |
|---|---|---|
| `referidos.mjs crear <alias>` | referidor de pago, con licencia activa | `origen: "cli"`, `estado: pago` |
| La app, en "Mi código" | cualquiera, **incluido el usuario en prueba** | existe solo en el dispositivo; al primer uso entra con `origen: "app"`, `estado: prueba` |

Reglas del código que nace en el cliente:

- **No está en tu libro todavía.** Se da de alta en la **primera atribución**: `atribuir` crea la entrada
  con `estado: prueba`, `origen: app` y alias vacío, y avisa `alta_automatica` para que lo revises. El
  espacio es de ~10⁹ combinaciones, así que una colisión es improbable; si ocurre, dos ventas con el
  mismo código y alias distintos aparecen juntas en `saldos` y se ven a simple vista.
- **No gana nada hasta que alguien pague con él**: no hay nada que farmear.
- **Caduca a los 30 días** sin ninguna atribución; luego se muestra otro al abrir la app.

Reglas comunes a los dos orígenes:

- Un código por persona; no se reasigna.
- El código caduca a los 12 meses sin actividad. Reactivarlo es un alta nueva.
- Los días pendientes caducan también a los 12 meses.

---

## 9. El pago: 10 USDT, solo BEP-20

**Regla cerrada:** la acumulación se paga **únicamente en BEP-20** y **solo al alcanzar 10 USDT**. No
hay pago por TRC-20. Razón concreta: una transferencia USDT TRC-20 consume ~31.900 de energía y 345 de
bandwidth, y con tickets de 2–15 USDT la comisión de red se come una parte importante del pago. En BSC
el mismo envío cuesta céntimos. Pagar en TRC-20 sería regalar margen en cada lote.

| Regla | Valor |
|---|---|
| Moneda de pago | USDT **BEP-20** (`0x55d398326f99059fF775485246999027B3197955`, **18 decimales**) |
| Unidad del libro | **USDT enteros**. No hay centavos ni fracciones en `eventos.jsonl` |
| Umbral mínimo | **10 USDT** = `10n * 10n ** 18n` = `10000000000000000000` unidades mínimas |
| Cuándo se paga | Cuando el saldo disponible del referidor alcanza **10 USDT**; se revisa cada lunes |
| Caducidad de la acumulación | **Ninguna**: el saldo espera el tiempo que haga falta hasta llegar al umbral |
| Ventana de revisión | Sin ventana fija: se revisa el lote antes de enviar, no antes de devengar |
| Gas | Se paga con **BNB** de una cuenta aparte; nunca se descuenta de la comisión |
| Dirección de cobro | `0x` + 40 hex, validada antes de guardarla |
| Cambio de dirección | Congela pagos a esa dirección 30 días (protección ante robo de cuenta) |

### 9.1 Cuántos referidos hacen falta para cobrar

| Plan que compró el referido | Comisión | Referidos para llegar a 10 USDT |
|---|---|---|
| `1m` | 2 | 5 |
| `3m` | 6 | 2 |
| `6m` | 9 | 2 |
| `12m` | 16 | 1 |

### 9.2 Trampas que hay que cerrar en el código

- **18 decimales, no 6.** El saldo se guarda en **USDT enteros** y se multiplica por `10n ** 18n` **una sola
  vez**, al construir la transacción. Reutilizar la aritmética de TRC-20 —o colar centavos por el medio—
  multiplica el envío por 10¹². Prohibido `Number` en todo el módulo.
- **Dirección que no es una wallet.** Además de validar `0x` + 40 hex y el checksum EIP-55, hay que
  **rechazar tres direcciones** que queman el dinero para siempre (G8): el contrato del token
  `0x55d398326f99059fF775485246999027B3197955`, la dirección cero `0x000…0` y el propio contrato de BSC.
  Sin esta lista negra, el error más caro del programa es un copiar y pegar.
- **Dirección de otra red.** Una dirección TRON empieza por `T`; una de BSC por `0x`. Si el referidor
  pega una `T…`, el registro debe rechazarla con un mensaje explícito: *"esta dirección no es de BNB
  Smart Chain; el pago es solo BEP-20"*. Sin ese mensaje, el dinero se pierde y la culpa es tuya.
- **Exchange sin soporte BEP-20.** Muchos exchanges aceptan BSC pero algunos no; el aviso va en la
  misma pantalla. La regla es del dueño, no una preferencia.
- **Direcciones de depósito rotativas.** Si el referidor usa una dirección de depósito de exchange que
  cambia, el pago puede perderse. Se acepta solo dirección **propia** (wallet) y se avisa.

### 9.3 Saldo por debajo del umbral

No se pierde y **no caduca nunca**: se acumula indefinidamente hasta llegar a 10 USDT. Doce meses o
tres años dan igual; el pasivo sigue ahí y se paga cuando toca. Solo hay dos formas de que ese saldo
desaparezca: fraude demostrado (`anulado`) o que el propio referidor pida darse de baja y renuncie a él
por escrito. Un referidor inactivo no genera gasto, así que no hay razón para caducarle nada.

---

## 10. Contabilidad: no gastar el dinero ajeno

El libro debe mostrar siempre estas cuatro cifras:

```
cobrado_total − pagado_total − pasivo = caja_neta        (todo en USDT enteros)
pasivo   = pendiente_usdt + disponible_usdt
```

El `pasivo` es dinero que **ya no es tuyo** aunque esté en tu cartera. Con cinco referidores da igual;
con cincuenta, la diferencia entre un programa sano y uno que revienta es haber gastado el pasivo.
`tools/referidos.mjs saldos` imprime el pasivo en la primera línea, no al final.

---

## 11. Dónde vive cada cosa en el `.lic`

Se añaden tres campos opcionales al payload del §4.1 (retrocompatibles: los `.lic` viejos sin ellos
siguen siendo válidos):

| Campo | Contenido |
|---|---|
| `ref` | Código del referidor que atribuyó la venta |
| `dias_extra` | Días totales añadidos (bonus del comprador + días aplicados del propio comprador) |
| `codigo_propio` | El código del comprador, para que la app lo muestre en "Mi código" |

**Regla de coherencia (G3), que hoy no existe y rompe el token:** `days` y `expiresAt` son dos formas de
decir lo mismo, y `dias_extra` **no se suma a `days`**: es su desglose.

```
expiresAt − notBefore  =  days × 86400                (obligatorio)
dias_extra             =  bonus_comprador + dias_aplicados   (dias_extra ≤ days)
```

Si un `.lic` no cumple la primera línea, `token.ts` lo rechaza con `CONTENIDO`. Sin esa regla, el bonus del
10% puede acabar aplicado dos veces: una en `days` y otra en `expiresAt`, y la app enseña una fecha que no
corresponde a los días que concede.

Ojo al implementar R1: `validarPayload` en `src/license/token.ts` **reconstruye el payload campo a campo**.
Añadir los tres campos solo al tipo hace que el token se emita y **no verifique**. Hay que tocar también
`token-resumen.ts`, `entitlement.ts` y `tools/generar-licencia.mjs`.

El campo `codigo_propio` solo existe en un `.lic` firmado, así que **al usuario en prueba no se le puede
meter ahí**: su código es el `sin_registrar` del §8.2 y vive en el almacén local. Cuando compre, `aplicar`
le estampa su código definitivo en el token.

La pantalla "Días por referidos" de la app lee solo `dias_extra` del `.lic`. **La app nunca calcula
saldos**: no tiene servidor, no sabe qué pasó en otras ventas, y no debe intentarlo.

---

## 12. Anti-fraude

| Ataque | ¿Funciona? | Por qué | Mitigación |
|---|---|---|---|
| Inventar un código | No hace daño | No otorga nada; solo tú decides pagar | — |
| Autoreferirse | Sí, pero pierde dinero | La comisión es 20% de dinero que ya gastó | `payer` repetido + revisión del lote antes de pagar |
| Farmear días con cuentas nuevas | No | Los días solo se devengan cuando el referido **paga** | Devengo condicionado (§3.1) |
| Reiniciar la prueba de 7 días | Sí | No hay servidor | Aceptado; no hay valor monetizable del otro lado |
| Código de otra persona | No reporta daño | El bonus va al comprador, no a quien tiene el código | — |
| Doble comisión por la misma venta | No | Idempotencia por `txid` + `consume` en el pago | `auditar` lo detecta |
| Cambiar la dirección de cobro a la del atacante | Sí, si no se controla | Vector clásico de secuestro de cuenta | Congelación de 30 días al cambiar dirección |
| Reclamar comisión por una venta ajena | No | La atribución la decides tú al firmar, con el `payer` a la vista | Revisión manual |
| Referidor que devuelve su propia licencia | Irrelevante | No hay reembolso on-chain | `ajuste` manual si hiciera falta |

---

## 13. Lo que no se puede hacer sin servidor

Se dice aquí para no prometerlo después:

- **No hay panel en vivo** para el referidor. Consulta su saldo preguntando, o con el snapshot firmado.
- **No hay atribución automática**: alguien tiene que reportar el código junto al TXID.
- **No hay detección global de fraude**: solo lo que entra en tu libro.
- **No hay revocación** de un código abusivo más allá de dejar de pagarlo y marcarlo `suspendido`.
- **El libro vive en tu máquina.** Si se pierde sin respaldo, se pierde. Mitigación, y ahora sí existe
  el comando (G10): `referidos.mjs respaldar --clave <ruta>` empaqueta `licencias/` en un `.tar.gz`
  cifrado con AES-256-GCM y `restaurar` lo reabre. Sin `respaldar`, la promesa del §13 era papel.
- **Un snapshot sin verificador no prueba nada** (G11). `referidos.mjs verificar-snapshot
  <referidos-fecha.json>` recalcula los saldos desde el libro y comprueba la firma P-256 con la clave
  pública del release. Es el comando que convierte "puedo probar mi saldo" en algo cierto.

---

## 14. Plan de implementación

### 14.1 Con qué se construye cada fase

| Fase | Skills | Herramientas | MCP |
|---|---|---|---|
| **R0** libro y CLI | `tdd-workflow`, `security-review`, `typescript-patterns` | `vitest`, `npm run check`, Node 22.18 (ejecuta `.ts` sin compilar) | — |
| **R1** token | `security-review`, `typescript-patterns` | `tools/generar-licencia.mjs`, `tools/claves.mjs`, `tests/licencia-emisor.test.ts`, `crypto.subtle` | — |
| **R2** UI | `frontend-a11y`, `verification-loop` | `tools/verificar.py` (Playwright) sobre `dist/` servido | — |
| **R2a** enlaces | `security-review`, `frontend-a11y` | `fake-indexeddb`, Playwright, `@capacitor/share` | — |
| **R2b** App Links | — | `adb shell am start -a android.intent.action.VIEW -d "…"`, hosting estático | — |
| **R3** auditoría | `security-review`, `tdd-workflow` | CLI + `vitest`; `auditar --lics` lee los `.lic` reales | — |
| **R4** snapshot | `security-review` | P-256 de `tools/claves.mjs`, `verificar-snapshot` | — |
| **§17** enlaces | `security-review`, `frontend-a11y` | ídem R2a | — |
| **§18** inglés | `i18n-sync`, `seo`, `accessibility` | `npm run build` (claves tipadas), `tools/verificar.py` en los dos idiomas, `Intl` | — |

**MCP: ninguno, y es una decisión, no un olvido.** El repositorio solo tiene configurado `longhand`
(historial de sesiones), que no aporta nada aquí. Este trabajo no incorpora **ningún servicio externo**: ni
base de datos, ni API, ni correo, ni procesador de pagos nuevo. Añadir un servidor MCP sería coste sin
beneficio, y añadir una librería de i18n para 65 cadenas rompe la promesa de arrancar sin red.

Única dependencia nueva en todo el plan: **`@capacitor/share`**, en R2a, y solo para el APK (la PWA usa
`navigator.share`, que ya está en el navegador).

### R0 — Libro y CLI (sin red, sin UI)

`tools/referidos.mjs`, sin dependencias y con la lógica pura en `src/referidos/` para poder probarla con
vitest:

| Comando | Qué hace |
|---|---|
| `crear <alias> [--estado prueba\|pago] [--modo dias\|usdt]` | Genera código con checksum y lo añade a `referidores.jsonl` |
| `atribuir <txid> <codigo>` | **Lee `plan`, `payer` y `net` de `licencias.jsonl`** (no se los pide a nadie, G1) y registra el `devengo` con `usdt` recalculado desde `PLANES` |
| `vestir <id\|codigo>` | Mueve `pendiente` → `disponible`; es el único productor del evento `vesting` junto con `pagar` (G4) |
| `aplicar <codigo> --pid <pid> --lic <ruta>` | Emite `vesting` + `aplicado` y comprueba que el `.lic` firmado lleva esos `dias_extra` (G9) |
| `saldos` | Recalcula `saldos.json` y imprime **el pasivo en la primera línea**, luego saldos y caja neta |
| `pagar` | De los que ya tienen **≥ 10 USDT enteros**: emite `vesting`, escribe `pagos/<AAAA-MM-DD>.jsonl` y deja el `pago` pendiente de tu `txid_salida` |
| `respaldar --clave <ruta>` / `restaurar <archivo>` | Copia cifrada del libro (G10) |

`atribuir` falla con `venta_no_registrada` si el TXID no está en `licencias.jsonl`: no se registra una
comisión sobre un pago que el libro no conoce.

Prueba de aceptación: dos `atribuir` con el mismo `txid` no duplican; un `atribuir` con `payer`
repetido se rechaza; un `atribuir` de un TXID inexistente no escribe nada; `saldos` reconstruye desde cero
un `eventos.jsonl` borrado el `saldos.json`; `vestir` dos veces el mismo devengo no suma dos veces.

**Con qué:** skills `tdd-workflow` (los nueve invariantes del §7.3 se escriben como test que falla antes
que como código), `security-review` (idempotencia, `payer`, direcciones) y `typescript-patterns` (enteros
sin `Number`). Herramientas: `vitest` para la lógica pura de `src/referidos/`, `npm run check` como puerta
final y Node 22.18 para el CLI. **MCP: ninguno.**

### R1 — Metadatos en el `.lic`

Añadir `ref`, `dias_extra` y `codigo_propio` al payload de `tools/generar-licencia.mjs` y a
`src/license/types.ts`, **y a la validación de `src/license/token.ts`** (§11: reconstruye campo a campo,
así que un tipo nuevo sin validación emite tokens que no verifican). Añadir además la comprobación
`expiresAt − notBefore = days × 86400` (G3).

Prueba: un `.lic` con los tres campos verifica en `crypto.subtle`; uno viejo sin ellos sigue verificando;
uno con `expiresAt` incoherente con `days` se rechaza con `CONTENIDO`; uno con `dias_extra > days` también.

**Con qué:** skills `security-review` (firma, campos opcionales, retrocompatibilidad) y
`typescript-patterns`. Herramientas: `node tools/generar-licencia.mjs` con la clave de `tools/claves.mjs`,
`tests/licencia-emisor.test.ts` como molde (ya genera claves temporales y emite `.lic` reales) y
`crypto.subtle` en los tests. **MCP: ninguno.** Se ejecuta antes que cualquier UI: un token que se emite y
no verifica es el peor fallo posible del programa.

### R2 — UI mínima

En la app: "Mi código" (lee `codigo_propio` del `.lic`) y "Tengo un código" en la pantalla de compra
(lo copia al mensaje junto al TXID). Sin saldos ni historial: eso no se puede sin servidor.

**Con qué:** skills `frontend-a11y` (botones con `aria-label`, foco, contraste) y `verification-loop`.
Herramientas: `tools/verificar.py`, que ya maneja la app entera en un navegador real, con la app servida
desde `dist/`. **MCP: ninguno.** Ojo: `src/license/ui.ts` está excluido de la cobertura de vitest, así que
esta fase **no** se valida con unitarios: se valida con el E2E o no se valida.

### R2a — Enlaces de referido (§17) · 1–2 días

Compartir desde la PWA y desde el APK, y que el código llegue precargado al que abre el enlace. No
depende de R1: el código que se comparte sale del almacén local si el `.lic` aún no lo tiene.

**Con qué:** skills `security-review` (el parámetro `ref` es entrada de usuario: validar y no inyectar en
el DOM) y `frontend-a11y`. Herramientas: `fake-indexeddb` (ya es devDependency, para probar el first-touch
sin navegador), Playwright para las tres ramas de compartir, y `@capacitor/share` como única dependencia
nueva. **MCP: ninguno.**

### R2b — App Links, solo si hay dominio (§17.5) · 1 día

Que el enlace abra el APK instalado en vez del navegador. **Opcional**: sin esto los enlaces ya
funcionan, solo que abren la PWA.

**Con qué:** ninguna skill (es configuración de plataforma, no lógica). Herramientas: `adb shell am start
-a android.intent.action.VIEW -d "https://…/?ref=…"` para comprobar qué abre, y el hosting estático con
`.well-known/assetlinks.json`. **MCP: ninguno.** Si no hay dominio propio, esta fase **no se hace**: se
documenta el motivo y se sigue.

### R3 — Auditoría

`referidos.mjs auditar`: detecta `payer` repetido, devengos huérfanos, pagos sin `consume`, `consume`
que se incluye a sí mismo, direcciones inválidas o en la lista negra, pasivo negativo, `usdt` que no
coincide con `PLANES`, ids duplicados y cupo anual excedido.

Y el que de verdad importa, `auditar --lics licencias/*.lic`: lee los tokens firmados y comprueba que
cada `dias_extra` tiene su evento `aplicado` y que ningún día ya aplicado se repite en otro `pid` (G9).
Sin esta comprobación se puede reutilizar el mismo saldo en dos licencias y nadie lo ve. Es el comando que
se corre antes de cada lote **y antes de firmar cualquier `.lic` con días de referidos**.

**Con qué:** skills `security-review` y `tdd-workflow` (cada detección del auditor es un test con un libro
de prueba preparado). Herramientas: el propio CLI contra libros de juguete en `tmpdir`, más `vitest` para
las funciones puras. **MCP: ninguno.**

### R4 — Snapshot firmado (opcional, cuando haya volumen)

Exportar un `referidos-<fecha>.json` con saldos y firmarlo con la misma clave P-256 del §5 del plan de
pagos. Se publica con el release; cualquier referidor puede verificarlo con `verificar-snapshot` (G11) y
probar su saldo sin que tú tengas un panel. El snapshot incluye el `hash` del `eventos.jsonl` del que sale,
para que se pueda comprobar que no se firmó una foto distinta del libro.

**Con qué:** skill `security-review` (firma, canonicalización, qué se firma exactamente). Herramientas: la
pareja P-256 de `tools/claves.mjs` y `canonicalJson`, los dos ya probados en el sistema de licencias — no se
escribe criptografía nueva. **MCP: ninguno.**

---

## 15. Pendientes antes de escribir código

1. ~~Confirmar los topes: 45 días pendientes (prueba) y 90 días/año (referidor de pago).~~
   **Cerrado: 45 y 90** (§4).
2. ~~Confirmar +5 días por conversión para el usuario en prueba.~~ **Cerrado: +5** (§4).
3. ~~Modo del referidor de pago.~~ **Cerrado: elegible** — `dias` o `usdt`, a su elección al alta (§4).
4. ~~Qué pasa al pasar del tope en modo `dias`.~~ **Cerrado: no genera nada** hasta el año siguiente (§4).
5. ~~Ventana de revisión de 30 días.~~ **Cerrado: sin ventana fija**; la acumulación es indefinida y el
   pago se dispara al alcanzar 10 USDT, con revisión del lote antes de enviar (§9).
6. ~~Si el +10% al comprador se queda.~~ **Cerrado: se queda** (§4).
7. ~~Definir el texto de condiciones del programa para la app.~~ **Cerrado: §16**, versión 1.1.
8. ~~Unidad de los montos.~~ **Cerrado en la revisión 1.1: USDT enteros**, comisión redondeada al alza
   (2 / 6 / 9 / 16). Los precios no cambian (§4.1).
9. ~~Contradicciones G1–G3 y huecos G4–G11.~~ **Cerrado en la revisión 1.1**: este documento ya se puede
   implementar sin decisiones abiertas.

**Lo único que sigue abierto**, y no es de este documento: si el modo B se ofrece con precios en céntimos,
`generar-licencia.mjs` sigue necesitando el monto exacto del §8. Eso ya está resuelto allí.

---

## 16. Texto de condiciones para la app (`v1.1 — noviembre 2026`)

Es el texto que el usuario lee antes de compartir su código y el que se copia cuando alguien pregunta
cómo funciona. Vive como **constante en el código** (pantalla "Mi código"); esta sección es la copia de
referencia. No es un contrato ni una promesa de ingresos: son las reglas del programa.

> ### Programa de referidos · v1.1 (noviembre 2026)
>
> **Cómo funciona.** Comparte tu código. Cuando un amigo compre su licencia y lo escriba al enviar el
> comprobante (TXID) de su pago, esa venta queda a tu nombre. Sin el código junto al pago no hay forma
> de saber que vino de ti, y no se puede corregir después.
>
> **Lo que gana tu amigo.** 10% más de días en el plan que compre: 33 en vez de 30, 99 en vez de 90,
> 198 en vez de 180, 402 en vez de 365. El precio no cambia.
>
> **Lo que ganas tú.** Eliges al darte de alta, y no se cambia sin 30 días de aviso:
>
> - **Días:** 30 días más de licencia por cada amigo que pague. Máximo **90 días al año**.
> - **USDT:** **20% del primer pago** de tu amigo, en USDT enteros: 2 / 6 / 9 o 16 según el plan. Sin tope.
>
> La comisión se gana **una sola vez por amigo**, sobre su primer pago. Las renovaciones no generan
> comisión.
>
> **Cuándo cobras.** Solo en USDT por **BNB Smart Chain (BEP-20)**, cuando tu acumulado llega a
> **10 USDT**. Si tu amigo compra el plan de 1 mes y ganas 2, esos 2 se guardan hasta que sumes 10.
> Ese saldo **no caduca**: espera lo que haga falta. La comisión de red la pago yo y no se descuenta de
> tu saldo. Necesitas una dirección **BEP-20 propia**: una dirección de otra red, o de un exchange que no
> acepte BSC, puede hacer que el pago se pierda, y eso ya no lo puedo recuperar.
>
> **Lo que esto no es.** No es un trabajo ni una promesa de ingresos: ganas solo si alguien compra. No
> hay panel con saldo en vivo: tu acumulado lo consultas preguntando. No hay cobro automático: los pagos
> los envío yo, revisando antes cada lote.
>
> **Reglas de uso.**
>
> - Una comisión por persona que paga; el pago es la única identidad que no se puede falsear.
> - Recomendarte a ti mismo no sirve: pagas el 100% para recuperar el 20%.
> - Si detecto un abuso **antes** de enviar el pago, ese devengo se anula y te lo digo. Lo ya enviado no
>   se reclama.
> - Un código por persona. Caduca a los 12 meses sin actividad; reactivarlo es un alta nueva.
> - Durante la prueba de 7 días también puedes referir: ganas **5 días** por cada amigo que pague, hasta
>   **45 días**. Esos días se acreditan cuando tu amigo paga y se suman a tu licencia cuando la compres.
> - Si cambian estas reglas, se publica una versión nueva con fecha. No se aplican retroactivas.

---

## 17. Enlaces de referido (la PWA primero)

**Contexto que manda en todo el capítulo:** lo primero que se publica es la **PWA**, y eso es una ventaja,
no una carencia. Un enlace `https://…` abre en el móvil, en la tableta y en el ordenador, en Android y en
iPhone, sin tienda y sin instalar. El APK es una mejora posterior, no el camino principal.

### 17.1 Formato

```
https://klinario.app/?ref=KL-7F3A2C-Q
```

- Parámetro `ref`, con alias corto `r`. Ruta (`/r/KL-…`) es más bonita pero exige un `404.html` que
  reescriba; en la v1 no compensa.
- **Normalización tolerante**: mayúsculas, sin guiones ni espacios, acepta `KL7F3Q`. Lo que la gente
  dicta por teléfono no viene en formato canónico.
- **Checksum obligatorio antes de guardar.** Un enlace con una errata se ignora en silencio: no se
  propaga un código inválido y no se enseña un error a quien solo estaba abriendo un enlace.
- **El enlace no otorga nada** (§1). Como mucho, precarga un campo.

### 17.2 Compartir: tres caminos, no uno

El detalle que rompe casi todas las implementaciones: **`navigator.share` no existe en la WebView de
Android** (MDN: *WebView Android → No*). Y el APK de Capacitor es una WebView. Un `if (navigator.share)`
sin más deja sin compartir justo a quien tiene la app instalada.

| Dónde corre | Qué se usa |
|---|---|
| **PWA** en Chrome/Safari (el camino principal) | `navigator.share` tras `navigator.canShare` |
| **APK** (Capacitor) | `@capacitor/share` (`Share.share`) |
| Escritorio, o WebView sin plugin | `navigator.clipboard.writeText` → `execCommand('copy')` |

```js
async function compartir(texto, url) {
  if (Capacitor.isNativePlatform()) {
    return Share.share({ title: 'Klinario Replay', text: texto, url, dialogTitle: 'Comparte tu código' });
  }
  if (navigator.share && navigator.canShare?.({ text: texto, url })) {
    try { await navigator.share({ title: 'Klinario Replay', text: texto, url }); return; }
    catch (e) { if (e.name === 'AbortError') return; }   // cancelar no es un error
  }
  await navigator.clipboard.writeText(`${texto} ${url}`);
  avisar('Enlace copiado');
}
```

Reglas que la documentación marca y que se rompen siempre:

1. `share()` exige **activación por gesto**: va dentro del `click`, nunca tras un `await` largo.
2. `AbortError` significa que el usuario cerró la hoja. **No** es un fallo y no se avisa.
3. `canShare()` en Chromium no valida tipos de fichero; no se usa como garantía.
4. `clipboard` exige contexto seguro. Capacitor sirve `https://localhost`, así que cumple; la PWA solo
   funciona servida por `https`.

Además, dos botones directos, porque en este mercado el 90 % de los envíos acaban en WhatsApp:
`https://wa.me/?text=…` y `https://t.me/share/url?url=…`. No sustituyen al share nativo: lo aceleran.

### 17.3 El mensaje (decide si cobras)

Sin promesa de ingresos (§16), y con la instrucción que hace posible la comisión:

> *«Estoy usando Klinario Replay: replay de mercado sin cuenta y sin internet. Si lo compras, escribe mi
> código **KL-7F3A2C-Q** junto al comprobante del pago y te dan un 10 % más de días. Sin el código no hay
> forma de saber que vienes de mí.»*

En inglés (§18): *«I use Klinario Replay — market replay with no account and no internet. If you buy it,
write my code **KL-7F3A2C-Q** next to your payment proof and you get 10 % extra days. Without the code there
is no way to know you came from me.»*

**Limitación real de la PWA:** la previsualización del enlace no se puede personalizar por código sin
servidor. `index.html` no tiene etiquetas Open Graph, así que WhatsApp mostrará un hueco. Arreglo barato:
añadir `og:title`, `og:description` y `og:image` **estáticos** en `index.html` (una vez, para todo el
mundo). Lo que no se puede es un `og:` distinto por referidor. Por eso el mensaje va en el `text` y no se
fía a la tarjeta.

### 17.4 Atribución: qué guarda la PWA y qué no

Al arrancar, la PWA parsea `ref`, valida checksum y guarda **first-touch** en IndexedDB:

```json
{ "codigo": "KL-7F3A2C-Q", "ts": 1795651200, "via": "link" }
```

Caducidad **90 días**. Con eso: el campo "Tengo un código" llega precargado, se enseña un aviso discreto
(«Código de Pedro aplicado») y **no se modifica ningún derecho de uso**.

Dos reglas para que no se robe la atribución:

- **El primero gana.** Un segundo enlace con otro código no sobrescribe. Si no, el último que manda el
  enlace se lleva la venta que empezó otro.
- **El campo es editable** y la última palabra es lo que el comprador escribe junto al TXID. Lo guardado
  es una sugerencia, no un hecho.

Detalle de PWA que hay que tener previsto: cuando alguien **instala** la app desde un enlace con `?ref=`,
`start_url` del manifiesto es fijo y el parámetro **no** se conserva en los arranques siguientes. Da igual
precisamente porque se guarda en IndexedDB al primer arranque: leer el parámetro sin guardarlo sería un
bug que solo aparece a la tercera visita.

### 17.5 Que el enlace abra el APK (opcional)

Solo hace falta si algún día hay dominio propio. Requiere tres piezas:

| Pieza | Dónde |
|---|---|
| `intent-filter` con `android:autoVerify="true"` | `android/app/src/main/AndroidManifest.xml` |
| `.well-known/assetlinks.json` con la huella SHA-256 del keystore | en el dominio, servido por HTTPS |
| `App.addListener('appUrlOpen', …)` | `@capacitor/app`, en `src/main.ts` |

Avisos: el JSON es estático (Cloudflare Pages o GitHub Pages lo sirven gratis, pero con **`.nojekyll`**,
porque Jekyll ignora las carpetas que empiezan por punto); reclamar un `usuario.github.io` como App Link es
mala idea porque el dominio no es tuyo; y si cambia el keystore, los enlaces dejan de abrir la app **sin
ningún aviso**.

### 17.6 Lo que no se puede medir

Sin servidor no hay **clics, ni conversión del enlace, ni panel**. Se sabrá que funcionó cuando entre una
venta con el código. Cualquier métrica de clics exigiría un endpoint y rompería la promesa del producto.

### 17.7 Construcción y aceptación

| Archivo | Cambio |
|---|---|
| `src/referidos/codigo.ts` | compartido con R0: normalizar + checksum |
| `src/referidos/enlace.ts` (nuevo) | construir, parsear, `?ref=` y `?r=`, `?lang=` (§18) |
| `src/referidos/atribucion.ts` (nuevo) | first-touch en IndexedDB, TTL 90 días |
| `src/referidos/compartir.ts` (nuevo) | las tres ramas de §17.2 + WhatsApp/Telegram |
| `src/license/ui.ts` | pantalla "Mi código": código, enlace, botones, texto de §17.3 |
| `index.html` | `og:title` / `og:description` / `og:image` estáticos |
| `capacitor.config.ts` + `package.json` | `@capacitor/share` |

Pruebas de aceptación:

1. Ocho variantes del parámetro (minúsculas, sin guiones, con espacios, checksum inválido, vacío, `?r=`,
   dos `ref` a la vez, `ref` con `<script>`) → solo se guarda la válida, y nunca se inyecta en el DOM
   como HTML.
2. Abrir `?ref=A` y después `?ref=B` → gana **A**.
3. Con `ts` de hace 91 días → el código caducado no se precarga.
4. Abrir un enlace **no cambia** `dias_extra`, ni `expiresAt`, ni el estado de licencia.
5. En WebView se llama a `Share.share` (mock); en navegador a `navigator.share`; sin ninguno de los dos,
   se copia y se avisa.
6. `AbortError` no genera aviso de error.

**Con qué:** skill `security-review` (parámetro de URL, XSS, open redirect) y `frontend-a11y`. Herramientas:
Playwright para compartir/copiar y `fake-indexeddb` para la atribución. **MCP: ninguno.**

---

## 18. La app en inglés (i18n)

**Por qué va aquí y no en otro documento:** el sistema de referidos es lo único que **produce texto que
viaja fuera de la app** (el mensaje, el enlace, las condiciones). Si el inglés llega después, hay que
rehacer precisamente lo que más se comparte. Se hace a la vez.

### 18.1 Lo que ya está resuelto y no hay que construir

| Pieza | Estado |
|---|---|
| El gráfico y sus 134 indicadores | `@tradecanvas/chart` **ya trae 30 locales** (`dist/widget/locales/`), incluidos `en`, `es` y `pt` |
| `index.html` | `lang="es"` fijo (hay que hacerlo dinámico) |
| Precios y montos | enteros, sin coma flotante que dependa del idioma |
| Fechas | hay que pasarlas por `Intl`, hoy se formatean en español |

Es decir: **la parte difícil (el gráfico) ya está en inglés**. Lo que falta son las cadenas de la app:
unas 65 asignaciones de texto entre `src/main.ts` y `src/license/ui.ts`.

### 18.2 Arquitectura, sin dependencias

```
src/i18n/
  claves.ts     type Clave = keyof typeof es      // una sola fuente de verdad
  es.ts         export const es = { … } as const
  en.ts         export const en: Record<Clave, string> = { … }   // falta una clave = error de tipos
  t.ts          t(clave, params?) · idioma() · cambiarIdioma()
```

- Nada de librerías: dos objetos y una función. Un `i18next` para 65 cadenas es peso muerto en una PWA
  que presume de funcionar sin conexión.
- **`en.ts` se tipa contra `Clave`**: si se añade una cadena y falta la traducción, **falla el build**, no
  el usuario.
- Detección de idioma, en este orden: `?lang=` → preferencia guardada → `navigator.language` → `es`.
- Persistencia en el mismo almacén local que el resto (sin cuenta, sin cookies).
- El `locale` del gráfico se cambia con el idioma, **importando solo el locale elegido** para no cargar
  los 30 y no romper el arranque sin red.
- El inglés no cuesta trabajo extra en el gráfico, y como trae `pt` regalado, el día que se quiera
  Brasil es añadir un `pt.ts` de cadenas y ya está.

### 18.3 Qué se traduce y qué no

| Se traduce | **No** se traduce nunca |
|---|---|
| Etiquetas, botones, avisos, condiciones (§16) | Códigos de error internos (`CONTENIDO`, `VERSION`, `venta_no_registrada`) |
| Mensaje de compartir (§17.3) | Cabeceras de CSV, ids de plan (`1m`, `3m`…), `.lic`, `.klr` |
| Textos de la pantalla "Mi código" | Números de la cadena, TXID, direcciones |
| Fechas y números (vía `Intl`) | Nombres de fichero y rutas |

Regla de oro: **el código de error se queda en español/ascii para siempre**; lo que se traduce es el
mensaje que ve el usuario. Si se traduce el código, los tests y los logs dejan de ser comparables.

### 18.4 Números, fechas y dinero

- `Intl.NumberFormat('es-ES')` → `1.234,56`; `Intl.NumberFormat('en-US')` → `1,234.56`.
- **El dinero no se formatea para calcular**: se calcula en enteros y se formatea solo al pintar. El
  libro de referidos (§4.1) ya está en USDT enteros justo por esto.
- **Trampa concreta:** si algún día se acepta un importe escrito por el usuario, `parseFloat("1,5")` da
  1 en inglés y 1,5 en español. Prohibido `parseFloat` sobre texto libre: se parsea con `Intl` o no se
  parsea.
- Fechas siempre con `Intl.DateTimeFormat`, nunca `toLocaleString()` sin locale explícito.

### 18.5 La PWA en inglés también es SEO

Como la PWA se sirve por `https` y es la primera distribución, la versión inglesa **se indexa** y trae
tráfico gratis, cosa que el APK no hace:

- `<html lang>` dinámico y `hreflang` (`es`, `en`, `x-default`) en el `<head>`.
- `title` y `description` distintos por idioma (no una traducción literal del español).
- El enlace de referido arrastra el idioma: `?ref=KL-7F3A2C-Q&lang=en`, y la atribución **no** depende del
  idioma (son dos parámetros independientes).

### 18.6 Construcción y aceptación

| Fase | Qué | Días |
|---|---|---|
| **I0** | `src/i18n/` (claves, es, en, `t`), `lang` dinámico | 1 |
| **I1** | Extraer las ~65 cadenas de `main.ts` y `license/ui.ts` a `es.ts` | 2 |
| **I2** | Traducción a `en.ts` + locales del gráfico + `Intl` en fechas | 1–2 |
| **I3** | `hreflang`, `og:` por idioma, ensayo E2E en los dos idiomas | 1 |

**Total: 5–6 días.**

Aceptación:

1. Añadir una clave a `es.ts` sin ponerla en `en.ts` **rompe `npm run build`** (tipos), no la app.
2. Con `?lang=en`, `document.documentElement.lang === 'en'`, el gráfico está en inglés y las fechas salen
   en `en-US`.
3. Un test de paridad comprueba que `Object.keys(es).length === Object.keys(en).length` y que ninguna
   cadena de `en.ts` está vacía ni es idéntica al español salvo en una lista blanca explícita (marcas,
   unidades, «Replay»).
4. La suite `tools/verificar.py` pasa en los dos idiomas con las mismas invariantes (conteo de velas,
   P&L, importación).
5. El mensaje compartido en inglés no contiene ni una palabra en español.

**Con qué:** skills `i18n-sync` (es exactamente su caso: claves de origen, terminología y validación
focalizada), `seo` (para el §18.5: `hreflang`, indexación de la PWA) y `accessibility` (el cambio de idioma
no puede dejar etiquetas sin traducir en controles accesibles). Herramientas: `npm run build` como puerta de
tipos, `Intl` para fechas y números, y `tools/verificar.py` ejecutado en los dos idiomas. **MCP: ninguno.**

### 18.7 Riesgos

| Riesgo | Mitigación |
|---|---|
| Traducción a medias: media app en inglés | Puerta de tipos: falta una clave y no compila |
| El inglés cambia el significado de una condición (§16) | La versión inglesa se redacta como texto propio y se revisa aparte; si discrepan, manda la española |
| Textos que crecen y rompen el diseño móvil | Se prueba con las cadenas más largas, no con el español (el inglés suele ser más corto, el alemán no: aquí solo hay dos idiomas) |
| Se traducen códigos de error y se rompen los tests | Lista explícita de §18.3 y test que lo verifica |

---

### 18.8 Estado real de la implementación (noviembre 2026)

El §18 se redactó para dos idiomas (español + inglés). La implementación final publica **ocho**:
`es en pt zh ja ko de fr`, con locales `es-ES en-US pt-BR zh-CN ja-JP ko-KR de-DE fr-FR` y códigos de
gráfico `es en pt zh ja ko de fr` de `@tradecanvas/chart/widget/locales`.

Código real (no el del plan original):

- `src/i18n/es.ts` — fuente de verdad, ~270 claves, `as const`.
- `src/i18n/claves.ts` — `Clave`, `IDIOMAS`, `Idioma`, `NOMBRE_IDIOMA`, `LOCALE`, `CHART_CODIGO`,
  `esIdioma()`.
- `src/i18n/en.ts` — `Record<Clave, string>` completo; el compilador detectó `mt5.descargarSel`
  ausente y se añadió.
- `src/i18n/parciales/{pt,zh,ja,ko,de,fr}.ts` — `Partial<Record<Clave, string>>`, ~50 claves visibles
  cada uno (shell, licencia, tarjetas, descarga, compartir). Caen a inglés, nunca a español.
- `src/i18n/t.ts` — motor: `t`, `tn` (singular/plural), `idioma`, `locale`, `fecha`, `fechaCorta`,
  `num`, `aplicarAlDocumento` (title/meta/og + hreflang + canonical), `traducirDocumento`
  (`data-i18n`, `-html`, `-aria`, `-title`, `-placeholder`), `cambiarIdioma` (evento `idioma`),
  `idiomaDeNavegador`, `iniciarIdioma`, `cobertura`. Cadena de respaldo: idioma elegido → inglés →
  español. Detección: `?lang=` → `localStorage` (`klinario.idioma`) → `navigator.language` → `es`.
- `src/app/journal.ts` — `formatPrice/formatMoney/formatDate` con `Intl` y `locale()`; guarda
  `if (!Number.isFinite(ms)) return '—'`. `parseFloat` sobre texto libre prohibido.
- `src/license/ui.ts` — modal con 23 `data-i18n*` + `traducirDocumento(d)`; ~35 textos dinámicos por
  `t()`. Bug de reemplazo: 0 sin encontrar.
- `src/main.ts` — `iniciarIdioma(location.href)` antes de todo; `LOCALES_GRAFICO`;
  `createChart` con `CHART_CODIGO[idioma()]`/`LOCALES_GRAFICO[idioma()]`; selector
  `#selectorIdioma` con repintado al evento `idioma`. Cero `toLocaleString('es-ES')` y cero
  `PLACEHOLDER`.
- `index.html` — `data-i18n*` en cabecera, hero, vistas, modales, cmdk y nav; `<label><select
  id="selectorIdioma">` + `#idiomaAyuda` en Ajustes; `canonical` y `hreflang` se generan en runtime
  con `location.origin` (no hay dominio cerrado).

Bug real encontrado y corregido durante la verificación del navegador: `traducirDocumento(document)` no
actualizaba `<html lang>`, meta ni hreflang porque `document.ownerDocument` es `null`; se corrigió para
usar el propio documento cuando `raiz instanceof Document`.

Verificación:
- `npx tsc --noEmit`: limpio en todos los archivos i18n (los errores actuales de `src/coach/*` y
  `src/data/db.ts` son de otra línea de trabajo en paralelo, no de i18n).
- `npx vite build`: verde.
- `tests/i18n.test.ts`: 27/27 verdes (paridad es/en, cobertura ≥ 25 % en los parciales, interpolación,
  `tn`, detección, `?lang=`, respaldo en cadena, `Intl` por idioma, traducción del documento con un
  DOM falso).
- Cobertura del módulo i18n: 97,2 % sentencias / 85 % ramas / 100 % funciones y líneas.
- Playwright sobre `dist`: 8 idiomas, `html.lang` y título traducidos, cambio en vivo actualiza
  `html.lang`, 0 errores de consola.

Lo que NO se hizo (fuera de alcance de esta línea): implementar los idiomas restantes al 100 % (basta
con añadir claves a los parciales, sin tocar código), `npx cap sync` (sin carpeta `android/` todavía) y
la publicación PWA (sin cuenta/dominio). Los 6 idiomas nuevos son parciales a propósito.

# Sistema de referidos — arquitectura definitiva

> Estado: **especificación redactada, nada implementado todavía.**
> Fecha: 25 de noviembre de 2026.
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
| **De pago, modo `usdt`** | **20% del primer pago** (2,00 / 5,09 / 8,99 / 15,58 USDT) | Sin tope; sujeto al mínimo de pago de 10 USDT |
| **Comprador referido** (cualquiera) | **+10% de días del plan** | — |

Días canónicos de cada plan (coinciden con el campo `days` del `.lic`): `1m` = 30, `3m` = 90,
`6m` = 180, `12m` = 365. El bonus del 10% se redondea al alza:

| Plan | Días del plan | Bonus comprador (+10%) | Comisión 20% (centavos) | Comisión USDT |
|---|---|---|---|---|
| `1m` | 30 | +3 | 200 | 2,00 |
| `3m` | 90 | +9 | 509 | 5,09 |
| `6m` | 180 | +18 | 899 | 8,99 |
| `12m` | 365 | +37 | 1558 | 15,58 |

Cálculo: `comision = round(base_centavos * 20 / 100)`, con `base` = 999 / 2547 / 4496 / 7792 centavos
del §8. Todo en enteros; nada de coma flotante.

**El modo se elige una vez**, al darse de alta como referidor. Cambiarlo requiere 30 días de aviso y
no afecta a comisiones ya devengadas.

**Al llegar al tope no se acumula nada más.** Un referidor en modo `dias` que ya tiene 90 días devengados
en el año no gana comisión en las conversiones siguientes hasta el 1 de enero; no hay conversión
automática a USDT ni días de reserva. Se dice así en las condiciones y en la app, y el referidor puede
cambiar a modo `usdt` con los 30 días de aviso. En la prueba el tope funciona igual: a los 45 días
pendientes, las conversiones siguientes no suman hasta que el usuario compre y libere el saldo.

### 4.1 Por qué el bonus del comprador va en días y no en precio

Si el descuento bajara el precio, el monto recibido dejaría de coincidir con la tabla del §8 y **se
rompería el modo A** (la verificación automática rechaza por debajo del precio exacto). Días extra =
el monto sigue siendo exacto, y el extra lo aplicas tú al firmar. Por eso el bonus es un *perk*, no un
requisito de compra.

---

## 5. Comprobación económica

**Coste de adquisición.** La comisión se paga solo sobre el **primer pago**, no sobre renovaciones:

| Plan vendido | Ingreso | Comisión | CAC real |
|---|---|---|---|
| `1m` | 9,99 | 2,00 | 20,0% |
| `3m` | 25,47 | 5,09 | 20,0% |
| `6m` | 44,96 | 8,99 | 20,0% |
| `12m` | 77,92 | 15,58 | 20,0% |

Un CAC del 20% del primer pago, y cero en las renovaciones, es barato: es el precio de un cliente que
además llega pre-vendido.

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

**No hay ventana fija de días.** El único gate es el humano: nada sale de tu cartera sin que revises el
lote y puedas `anular` un devengo antes de firmar el pago. En cripto no hay *chargeback*, así que una
espera larga no protege de nada que no se vea ya en el momento de atribuir (autoreferido, `payer`
repetido). Lo que sí es indefinido es la **acumulación**: los USDT disponibles no caducan nunca (§9).

---

## 7. Modelo de datos (`licencias/`, ya ignorado en git)

| Fichero | Contenido |
|---|---|
| `referidores.jsonl` | Alta y estado de cada referidor |
| `eventos.jsonl` | **Append-only**: `devengo`, `vesting`, `pago`, `ajuste`, `expiracion` |
| `saldos.json` | Vista materializada; se **recalcula** desde `eventos.jsonl` |
| `pagos/<AAAA-MM-DD>.jsonl` | Lote de salida, con un TXID por referidor |
| `licencias.jsonl` | Ventas registradas: `txid`, `payer`, `plan`, `ref` (lo comparte con el plan de pagos) |

### 7.1 `referidores.jsonl`

```json
{"codigo":"KL-7F3A-Q","alias":"pedro","estado":"prueba","modo":"dias","red_pago":"bep20","direccion":"0x…","creado":1795651200,"cambio_direccion":0}
```

`estado` ∈ `prueba` | `pago` | `suspendido`. `modo` ∈ `dias` | `usdt`. `red_pago` siempre `bep20` (§9).

### 7.2 `eventos.jsonl`

```json
{"id":"ev-000123","ts":1795651200,"tipo":"devengo","codigo":"KL-7F3A-Q","txid":"0x…","red":"bep20","plan":"3m","base":2547,"moneda":"usdt","cantidad":509,"estado":"pendiente"}
{"id":"ev-000124","ts":1795737600,"tipo":"vesting","ref":"ev-000123"}
{"id":"ev-000130","ts":1798761600,"tipo":"pago","codigo":"KL-7F3A-Q","usdt":1000,"consume":["ev-000110","ev-000123"],"txid_salida":"0x…","lote":"2027-01","red":"bep20"}
```

El campo `consume` del evento `pago` es el que impide pagar dos veces lo mismo: cada pago declara
exactamente qué devengos cierra.

### 7.3 Invariantes que el código debe imponer

1. **Idempotencia por `txid` entrante**: un solo `devengo` por transacción. Repetirlo no duplica nada.
2. **Una comisión por `(codigo, payer)` y para siempre.** `payer` es la dirección de quien pagó: la
   única identidad on-chain que no se puede falsear.
3. **`saldos.json` siempre reconstruible** desde `eventos.jsonl`. Nunca se edita a mano.
4. **Ningún pago sin `consume`**: si un evento `pago` no lista los devengos que cierra, el `auditar`
   lo marca como error.

---

## 8. El código de referido

### 8.1 Formato

```
KL-7F3A-Q
```

Prefijo `KL-`, **6 caracteres** del alfabeto Crockford (sin `0 O 1 I L U`, que se confunden al leer por
teléfono) y **1 carácter de checksum**. ~1.000 millones de combinaciones: sobra para miles de
referidores y detecta el 100% de los errores de un solo carácter.

No lleva firma. No hace falta: **no otorga nada**. Solo tiene que ser único en tu libro y fácil de
dictar.

### 8.2 Reglas de emisión

- Solo se emite a **clientes con licencia activa**. Un usuario en prueba participa con un código
  **temporal** (`estado: prueba`) que caduca a los 30 días si no compra.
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
| Umbral mínimo | **10,00 USDT** = `10000000000000000000` unidades mínimas |
| Cuándo se paga | Cuando el saldo disponible del referidor alcanza **10,00 USDT**; se revisa cada lunes |
| Caducidad de la acumulación | **Ninguna**: el saldo espera el tiempo que haga falta hasta llegar al umbral |
| Ventana de revisión | Sin ventana fija: se revisa el lote antes de enviar, no antes de devengar |
| Gas | Se paga con **BNB** de una cuenta aparte; nunca se descuenta de la comisión |
| Dirección de cobro | `0x` + 40 hex, validada antes de guardarla |
| Cambio de dirección | Congela pagos a esa dirección 30 días (protección ante robo de cuenta) |

### 9.1 Cuántos referidos hacen falta para cobrar

| Plan que compró el referido | Comisión | Referidos para llegar a 10 USDT |
|---|---|---|
| `1m` | 2,00 | 5 |
| `3m` | 5,09 | 2 |
| `6m` | 8,99 | 2 |
| `12m` | 15,58 | 1 |

### 9.2 Trampas que hay que cerrar en el código

- **18 decimales, no 6.** El saldo en USDT se guarda en **centavos enteros** (`base`), y solo se
  multiplica por `10n**18n` en el momento de enviar. Reutilizar la aritmética de TRC-20 multiplica por
  10¹². Prohibido `Number`.
- **Dirección de otra red.** Una dirección TRON empieza por `T`; una de BSC por `0x`. Si el referidor
  pega una `T…`, el registro debe rechazarla con un mensaje explícito: *"esta dirección no es de BNB
  Smart Chain; el pago es solo BEP-20"*. Sin ese mensaje, el dinero se pierde y la culpa es tuya.
- **Exchange sin soporte BEP-20.** Muchos exchanges aceptan BSC pero algunos no; el aviso va en la
  misma pantalla. La regla es del dueño, no una preferencia.
- **Direcciones de depósito rotativas.** Si el referidor usa una dirección de depósito de exchange que
  cambia, el pago puede perderse. Se acepta solo dirección **propia** (wallet) y se avisa.

### 9.3 Saldo por debajo del umbral

No se pierde y **no caduca nunca**: se acumula indefinidamente hasta llegar a 10,00 USDT. Doce meses o
tres años dan igual; el pasivo sigue ahí y se paga cuando toca. Solo hay dos formas de que ese saldo
desaparezca: fraude demostrado (`anulado`) o que el propio referidor pida darse de baja y renuncie a él
por escrito. Un referidor inactivo no genera gasto, así que no hay razón para caducarle nada.

---

## 10. Contabilidad: no gastar el dinero ajeno

El libro debe mostrar siempre estas cuatro cifras:

```
cobrado_total − pagado_total − pasivo = caja_neta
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
- **El libro vive en tu máquina.** Si se pierde sin respaldo, se pierde. Mitigación: respaldo cifrado
  y un snapshot firmado con cada release, para que un referidor pueda probar su saldo.

---

## 14. Plan de implementación

### R0 — Libro y CLI (sin red, sin UI)

`tools/referidos.mjs` con cinco subcomandos:

| Comando | Qué hace |
|---|---|
| `crear <alias>` | Genera código con checksum y lo añade a `referidores.jsonl` |
| `atribuir <txid> <codigo>` | Registra el `devengo` (valida código, `payer`, tope y duplicados) |
| `saldos` | Recalcula `saldos.json` e imprime saldos, pasivo y caja neta |
| `pagar` | De los que ya tienen **≥ 10 USDT**: pasa sus devengos a `disponible` y escribe `pagos/<AAAA-MM-DD>.jsonl` |

Prueba de aceptación: dos `atribuir` con el mismo `txid` no duplican; un `atribuir` con `payer`
repetido se rechaza; `saldos` reconstruye desde cero un `eventos.jsonl` borrado el `saldos.json`.

### R1 — Metadatos en el `.lic`

Añadir `ref`, `dias_extra` y `codigo_propio` al payload de `tools/generar-licencia.mjs` y a
`src/license/types.ts`. Prueba: un `.lic` con los tres campos verifica en `crypto.subtle` y uno viejo
sin ellos sigue verificando.

### R2 — UI mínima

En la app: "Mi código" (lee `codigo_propio` del `.lic`) y "Tengo un código" en la pantalla de compra
(lo copia al mensaje junto al TXID). Sin saldos ni historial: eso no se puede sin servidor.

### R3 — Auditoría

`referidos.mjs auditar`: detecta `payer` repetido, devengos huérfanos, pagos sin `consume`, direcciones
inválidas y pasivo negativo. Es el comando que se corre antes de cada lote.

### R4 — Snapshot firmado (opcional, cuando haya volumen)

Exportar un `referidos-<fecha>.json` con saldos y firmarlo con la misma clave P-256 del §5 del plan de
pagos. Se publica con el release; cualquier referidor puede verificarlo y probar su saldo sin que tú
tengas un panel.

---

## 15. Pendientes antes de escribir código

1. ~~Confirmar los topes: 45 días pendientes (prueba) y 90 días/año (referidor de pago).~~
   **Cerrado: 45 y 90** (§4).
2. ~~Confirmar +5 días por conversión para el usuario en prueba.~~ **Cerrado: +5** (§4).
3. ~~Modo del referidor de pago.~~ **Cerrado: elegible** — `dias` o `usdt`, a su elección al alta (§4).
4. ~~Qué pasa al pasar del tope en modo `dias`.~~ **Cerrado: no genera nada** hasta el año siguiente (§4).
5. ~~Ventana de revisión de 30 días.~~ **Cerrado: sin ventana fija**; la acumulación es indefinida y el
   pago se dispara al alcanzar 10,00 USDT, con revisión del lote antes de enviar (§9).
6. ~~Si el +10% al comprador se queda.~~ **Cerrado: se queda** (§4).
7. ~~Definir el texto de condiciones del programa para la app.~~ **Cerrado: §16**, versión 1.0.

---

## 16. Texto de condiciones para la app (`v1.0 — noviembre 2026`)

Es el texto que el usuario lee antes de compartir su código y el que se copia cuando alguien pregunta
cómo funciona. Vive como **constante en el código** (pantalla "Mi código"); esta sección es la copia de
referencia. No es un contrato ni una promesa de ingresos: son las reglas del programa.

> ### Programa de referidos · v1.0 (noviembre 2026)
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
> - **USDT:** **20% del primer pago** de tu amigo: 2,00 / 5,09 / 8,99 o 15,58 USDT según el plan. Sin tope.
>
> La comisión se gana **una sola vez por amigo**, sobre su primer pago. Las renovaciones no generan
> comisión.
>
> **Cuándo cobras.** Solo en USDT por **BNB Smart Chain (BEP-20)**, cuando tu acumulado llega a
> **10 USDT**. Si tu amigo compra el plan de 1 mes y ganas 2,00, esos 2,00 se guardan hasta que sumes 10.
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

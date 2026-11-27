# La escuela que emite un título verificable — seis ideas de categoría

> Estado: **investigación cerrada, nada implementado todavía.**
> Fecha: 27 de noviembre de 2026.
> Complementa `plan_diferenciacion_mercado.md` (D-1…D-8, mejoras incrementales sobre lo que ya hay).
> Este documento es otra capa: no mejora el producto, **cambia de qué va el producto**.
> Depende de `plan_coach_determinista.md` (motor geométrico, `src/coach/geometria.ts`),
> `plan_pagos_licencias.md` (P-256 y `canonicalJson`) y `plan_backtesting_global.md` (fills y costes).
>
> **Regla de honestidad de este documento.** Cada idea trae su fuente histórica citada y su **límite**:
> lo que no se puede prometer. Ninguna se apoya en «único en el mercado» como claim, sino en mecanismos
> comprobables.
>
> **Restricciones vigentes:** presupuesto 0 €, sin tiendas, sin servidor, sin cuentas, sin LLM.

---

## 1. La tesis

> **Klinario no es una app de replay con funciones nuevas. Es una escuela que examina, cobra la
> desventaja estructural y emite un título que se puede verificar sin confiar en nadie.**

Las tres partes del título no son tres funciones: son un embudo.

```
El Carnet te examina  ──►  La Casa te cobra  ──►  el historial firmado lo demuestra
   (¿sabes leer?)          (¿tienes ventaja?)        (¿y quién te cree?)
```

Ninguno de los competidores del `plan_diferenciacion_mercado.md` §2 puede responder a esto con una
actualización de producto: tendrían que cambiar de negocio (los SaaS viven de suscripción y de los
brókeres; las apps de batallas viven del servidor).

---

## 2. De dónde salen estas ideas

Seis fuentes primarias consultadas. No son decoración: cada idea es una práctica real que existió y se
perdió.

### 2.1 Wyckoff y el gráfico del revés (1930)

> *«If you will now turn the vertical charts upside down and hold them against the light so you can see
> the picture in reverse, you will appreciate the reason for this more readily… You will find this plan of
> looking at your charts in reverse, so that a down move takes on the appearance of an upswing, and vice
> versa, frequently is very helpful in judging turning points.»*
> — *Method of Tape Reading*, R. D. Wyckoff.

En 1930 ya se auditaba el sesgo direccional invirtiendo el gráfico. Nadie lo ha convertido en una medida.

### 2.2 El Wave Chart de 1916

> *«THE WAVE CHART OF TAPE READINGS was designed and originated by me, in 1916… It is made to provide a
> condensed picture of every vital development in every stock market session. It gives a graphic
> representation of the day's tape action which enables us to study the market's behavior at leisure.»*
> — *Method of Tape Reading*, R. D. Wyckoff.

Un gráfico que representa **actividad**, no tiempo. No existe en ninguna app de retail actual.

### 2.3 El curso que corregía deberes por correo

> *«…send us samples of the charts you have made in accordance with your understanding of the
> instructions and we shall be glad to check your work.»*
> — Curso por correspondencia de Wyckoff.

Hace 90 años había un profesor que puntuaba tus trazos. Hoy la industria vende vídeos y no corrige nada.

### 2.4 La casa de apuestas de 1900

> *«…if you bought a stock at 20 the ticket would read 20¼. You thus had only ¾ of a point's run for your
> money.»*
> — *Reminiscences of a Stock Operator* (Lefèvre, sobre las bucket shops).

Mecánica documentada:

| Pieza | Cómo funcionaba |
|---|---|
| Margen | 1–10 % del nominal; en algunos locales ½ % |
| Liquidación | automática al consumirse el margen; el ticket «se convertía en un trozo de papel» |
| Comisión | por los dos lados; el cliente empezaba en pérdida |
| Cinta | **con retraso**; las órdenes se ejecutaban al siguiente precio que salía |
| Relación | la casa era **contraparte**, no intermediario: tu ganancia era su pérdida |
| Represalia | al cliente consistentemente ganador se le subía el margen, se le cobraba «killing premium» o se le prohibía la entrada (Livermore) |

Nada de esto existe en un simulador moderno. Todos son neutrales y gratuitos en su ejecución.

### 2.5 El problema de confianza de 2026

| Fuente | Qué certifica de verdad |
|---|---|
| Pantallazo de PnL | nada: se recorta y se elige el día bueno |
| Extracto del bróker | nada: pasa por manos del trader antes de llegarte |
| **MyFxBook «Verified»** | que el historial coincide con el del bróker **y** que quien lo añadió tiene la contraseña maestra |
| **FX Blue «Verified»** | lo mismo, y su propia nota legal dice: *«We cannot guarantee that the results come from a real-money account»* |

Consecuencias documentadas por las propias plataformas:

- una **cuenta demo pasa los dos sellos** (solo se etiqueta «Demo»);
- se pueden **ocultar rangos de fechas** y operaciones individuales;
- se puede **empezar a contar justo después** de un mes perdedor;
- el sello no dice nada de las cuentas que no te enseñan.

Ese es el hueco. No es técnico: es de confianza, y lleva veinte años abierto.

---

## 3. Las seis piezas

Cada una: qué es · fuente · por qué es inigualable · cómo se construye · coste · aceptación · límite.

---

### I-1 · La Casa — el único replay con contraparte

**Qué es.** Un modo adversarial, no un simulador. No hay stop loss: hay **margen**. Si el precio lo
consume, la app liquida sola. Se paga comisión por los dos lados (compras ¼ por encima del último precio,
vendes ¼ por debajo). Y la orden se ejecuta al **precio de la vela siguiente**, porque la cinta llega
tarde — igual que en 1900.

Al cerrar la sesión, la cifra que ningún bróker va a dar nunca:

```
Ventaja necesaria para superar a la casa:   1,7 pips/op
Ventaja que tuviste:                        0,4 pips/op
Coste estructural que pagaste:              43 € de 100
```

**Por qué es inigualable.** Todos los simuladores son neutrales: ejecutan a tu precio, sin coste
estructural. Ninguno pone una contraparte con incentivo en tu contra. Y ningún producto financiado por un
bróker va a enseñar el margen de la casa.

**Cómo se construye.**

| Archivo | Cambio |
|---|---|
| `src/app/casa.ts` (nuevo) | margen, comisión doble, latencia de ejecución, liquidación |
| `src/app/ejecucion.ts` | el motor de fills gana un modo `contraparte` |
| `src/app/journal.ts` | separar *PnL bruto*, *coste estructural* y *PnL neto* |
| `src/main.ts` | pantalla de apertura de sesión: margen y comisión visibles antes de empezar |

Reglas exactas:

```
comision_lado      = 0,25 × spread_medio
entrada_efectiva   = precio_vela_siguiente + comision_lado (compra) / − (venta)
liquidacion        ⇔ patrimonio ≤ 0, donde patrimonio = margen + PnL_no_realizado
ventaja_necesaria  = 2 × comision_lado + coste_latencia_medio
```

`coste_latencia_medio` se mide, no se estima: media de `|apertura_{t+1} − cierre_t|` sobre la ventana.

**Coste:** 4–5 días. **Riesgo:** medio (toca el motor de fills; hay que no romper el modo normal).

**Aceptación.** Con margen del 1 % y comisión de 0,25 puntos, una operación que en modo normal gana 1,0
punto muestra +0,5 neto y la etiqueta «la casa se llevó 0,5». Una operación perdedora de 1,5 puntos
liquida la cuenta y la sesión se cierra con el mensaje histórico correcto, no con «has perdido».

**Límite.** No reproduce el *«wash sale»* (la casa empujando el precio): eso exigiría datos que no
controlas. Se documenta como «la casa de este modo no manipula el precio; solo cobra».

---

### I-2 · El Carnet — el curso de 1931, corregido automáticamente

**Qué es.** Cuarenta ejercicios graduados tomados del curso original, sobre datos reales que el usuario
está viendo:

| Bloque | Ejercicios | Qué se corrige |
|---|---|---|
| Lector | 10 | marcar el punto de giro en la ventana; identificar la tendencia |
| Figura | 10 | elegir el tamaño de caja que filtra el ruido; contar columnas |
| Resistencia | 10 | situar el nivel que el precio respetó; contar toques |
| Cinta | 10 | decidir si el volumen confirma el movimiento |

El usuario no ve una nota: ve un **carnet** que sube de nivel — *Aprendiz → Lector → Operador* — y que
solo avanza si acierta sobre datos reales.

**Por qué es inigualable.** Wyckoff corregía esto por correo, uno a uno. Hoy nadie corrige: se venden
vídeos. Tú tienes el motor geométrico para puntuar un trazo objetivamente y toda la app es local. **Es un
curso con profesor, gratis, y el profesor es el dato.**

**Cómo se construye.**

| Archivo | Cambio |
|---|---|
| `src/coach/geometria.ts` | **dependencia**: toques, pivotes, desvío, pendiente en ATR |
| `src/escuela/ejercicios.ts` (nuevo) | definición declarativa de los 40 ejercicios |
| `src/escuela/corregir.ts` (nuevo) | rúbrica determinista: respuesta del usuario vs. hecho del dato |
| `src/escuela/carnet.ts` (nuevo) | niveles, progreso, persistencia |
| `src/data/db.ts` | store `carnet` (intentos, aciertos, fecha) |

Ejemplo de ejercicio, en forma declarativa:

```ts
{
  id: 'LEC-04',
  bloque: 'lector',
  enunciado: 'Marca el mínimo que inició el último tramo alcista',
  correccion: { tipo: 'pivote', lado: 'bajo', tolerancia_barras: 2, tolerancia_atr: 0.3 },
  ventana: { barras: 120 }
}
```

La corrección no compara píxeles: compara que el pivote elegido sea el pivote real, dentro de tolerancia.
Determinista y repetible.

**Coste:** 6–8 días (el motor geométrico es la dependencia dura).

**Aceptación.** Dos usuarios distintos, sobre la misma ventana, que marcan el mismo pivote real obtienen el
mismo veredicto `correcto`; marcar la barra contigua dentro de tolerancia también es correcto; dos barras
fuera, no. El carnet persiste entre sesiones y no se puede alterar sin borrar la store.

**Límite.** Los 40 ejercicios son una **interpretación** del curso, no una transcripción: el material
original es de 1931 y su edición actual es de pago. Se reescriben con enunciados propios.

---

### I-3 · El historial que se puede verificar sin confiar en ti

**Qué es.** Cada decisión entra en una **cadena de hashes**: cada registro incluye el hash del anterior.
El historial se exporta firmado. Cualquiera —una prop firm, un grupo, un empleador— lo abre en una página
estática, pega el archivo y en dos segundos ve: firma válida, cadena intacta, 214 operaciones, desde la
primera sesión.

```
registro_0.hash = sha256( canonicalJson({ version, clave_publica, inicio }) )
registro_n.hash = sha256( registro_{n-1}.hash || canonicalJson(evento_n) )
```

Eventos encadenados: `sesion_inicio`, `decision` (tesis, tamaño, precio visto), `fill`, `cierre`,
`sesion_fin`. **No** se encadena cada vela: hincharía el archivo sin aportar prueba.

**Por qué es inigualable.** El mercado entero vive de este problema y nadie lo ha resuelto:

| Hoy | Con I-3 |
|---|---|
| Pantallazo: se edita | Cadena: cualquier edición rompe el hash |
| Extracto: se recorta el rango | Cadena: empieza en la sesión 1 y no se puede reescribir |
| «Verified» de MyFxBook: lo pasa una demo | La firma no dice nada del dinero; dice **qué hiciste y en qué orden** |
| Requiere subir datos a un servidor | Verificación 100 % local en una página estática |

**Cómo se construye.**

| Archivo | Cambio |
|---|---|
| `src/certificado/cadena.ts` (nuevo) | añadir evento, calcular hash, verificar cadena |
| `src/certificado/clave.ts` (nuevo) | par P-256 generado en el dispositivo (`crypto.subtle`), guardado en IndexedDB |
| `src/certificado/exportar.ts` (nuevo) | `.krec` (JSON canónico + firma + clave pública) |
| `verificador/index.html` (nuevo, estático) | arrastrar archivo → verificar en el navegador, sin red |
| `src/license/token.ts` | reutilizar `canonicalJson` |

Detalle de diseño obligatorio: la clave del **usuario** no puede ser la del `.lic`. El `.lic` lo firma el
vendedor; el historial lo firma el propio trader, con una pareja generada en su dispositivo. El `.krec`
viaja con la clave pública dentro, y la página verificadora la usa para comprobar la firma.

**Coste:** 5–7 días.

**Aceptación.** Exportar, editar a mano una cifra del `.krec` y verificar → `cadena_rota` en el registro
exacto. Borrar una operación intermedia → `cadena_rota` en la siguiente. Archivo intacto → `valido` con el
recuento y el rango de fechas.

**Límite — y hay que ponerlo en la propia página, no en la letra pequeña.** La cadena prueba que **no se
editó después**, no que no se fabricara desde cero. Un programa puede generar una cadena válida con
resultados inventados. Eso ya es más difícil que un pantallazo y más de lo que existe hoy, pero no es magia.
Se refuerza con:

1. el marcador de honestidad (`plan_diferenciacion_mercado.md` D-1) dentro del registro;
2. la **firma cruzada** del reto `.klr` (D-4): un tercero firma tu resultado tras repetir la misma ventana.

---

### I-4 · El Brier de tus tesis — medir el juicio, no la suerte

**Qué es.** Antes de entrar, una línea obligatoria y una probabilidad:

> *«Rompe el 1,0850 → 65 %»*

Al cerrar la sesión, la app dibuja la **curva de calibración** y da el número:

```
Dijiste 65 % en 38 ocasiones. Acertaste el 47 %.
Estás 18 puntos sobreconfiado.
Brier: 0,31 (mejor que el azar, peor que decir siempre 50 %).
```

**Por qué es inigualable.** Ninguna app de trading mide calibración. Todas miden resultado, que con
muestra pequeña es ruido. Esto mide **juicio**, que es lo único que se transfiere entre mercados. Viene de
la ciencia de pronóstico (Tetlock), no del trading, y ahí está el hueco: nadie lo ha cruzado.

**Cómo se construye.**

| Archivo | Cambio |
|---|---|
| `src/app/journal.ts` | campos `tesis` (texto) y `probabilidad` (50–95) en el registro |
| `src/app/calibracion.ts` (nuevo) | Brier, cubos de calibración, sobreconfianza |
| `src/app/ui.ts` | curva de calibración en el resumen |

Fórmulas, cerradas:

```
brier        = media( (p_i/100 − resultado_i)² ),  resultado ∈ {0,1}
sobreconf    = media(p_i) − tasa_de_acierto
cubo_k       = [50+10k, 60+10k)  → acierto observado vs. probabilidad declarada
```

Con menos de 20 tesis no se muestra el número, solo la curva con la etiqueta `orientativa`.

**Coste:** 2–3 días. **Riesgo:** bajo.

**Aceptación.** 10 tesis al 70 % con 7 aciertos → `brier = 0,21`, `sobreconfianza = 0`. 10 tesis al 70 %
con 3 aciertos → `brier = 0,58`, `sobreconfianza = +40`.

**Límite.** Una tesis es autodeclarada: la app no sabe si el usuario «realmente» creía el 65 %. Mide lo
declarado, que es lo que se puede medir.

---

### I-5 · La auditoría del espejo

**Qué es.** Un botón invierte el gráfico (`precio' = 2·ref − precio`, con `ref` = primer cierre de la
ventana). Pero el producto no es el espejo: es que la app **reejecuta tu regla sobre la serie invertida**:

```
Tu sistema comprando:          +0,31 R/op
El mismo sistema invertido:    −0,02 R/op
→ No tienes ventaja: tienes sesgo alcista.
```

O lo contrario, igual de informativo: *«funciona en las dos direcciones: la ventaja es real»*.

**Por qué es inigualable.** El espejo existe como truco de análisis (Wyckoff 1930; Kimble 2014; Guppy
2018), pero **nadie lo usa para auditar la ventaja del usuario con sus propios datos**.

**Cómo se construye.**

| Archivo | Cambio |
|---|---|
| `src/app/espejo.ts` (nuevo) | inversión OHLC correcta: `high'=2ref−low`, `low'=2ref−high`, `open'=2ref−open`, `close'=2ref−close` |
| `src/main.ts` | conmutador de vista; la regla se reevalúa sobre la serie invertida |
| `src/coach/validar.ts` | **dependencia**: el validador se ejecuta dos veces con la misma semilla |

**Coste:** 3–4 días. **Riesgo:** bajo (transformación pura y testeable).

**Aceptación.** Una serie y su invertida producen el mismo número de operaciones y el R con signo
contrario, salvo costes (tolerancia = 2 × comisión × n). Una regla simétrica (cruce de medias) da
`|R_normal − R_espejo| < 0,02 R`.

**Límite.** En instrumentos con spread asimétrico o con sesgo de sesión (oro en Asia), el espejo no es
perfectamente equivalente. Se avisa con la etiqueta `asimetria_estructural`.

---

### I-6 · Las dos artes perdidas: Wave Chart y modo cinta

**Qué es.** Dos reliquias, ambas sobre datos que ya se descargan.

**(a) Wave Chart (Wyckoff, 1916).** Un gráfico donde el eje X es **actividad acumulada** (volumen), no
tiempo, y el eje Y es precio. Cada vela se convierte en un segmento horizontal cuya longitud es su volumen
y cuya altura es su rango. Lo que aparece es lo que la vela esconde: dónde el precio se mueve sin volumen
(frágil) y dónde hay absorción (fuerte).

**(b) Modo cinta.** Sin gráfico. Solo los últimos N prints (precio, tamaño, dirección). Wyckoff mandaba a
sus alumnos *«veintisiete horas a la semana al ticker»*. Nadie de esta generación ha leído una cinta.

**Por qué es inigualable.** Son dos artes perdidas y las dos se construyen con datos locales. El Wave
Chart no existe en ninguna app de retail; el modo cinta no existe en ninguna app de replay.

**Cómo se construye.**

| Archivo | Cambio |
|---|---|
| `src/vista/wave.ts` (nuevo) | transformación vela → segmento (volumen × rango); capa de dibujo propia |
| `src/vista/cinta.ts` (nuevo) | lista de prints con desplazamiento, sin gráfico |
| `src/data/sources/binance.ts` | **requisito**: descarga de `aggTrades` para la ventana (no de velas) |

**Coste:** 4–6 días el Wave Chart, 3 el modo cinta.

**Aceptación.** El Wave Chart de una ventana conocida conserva el orden temporal de los segmentos y su
volumen suma exactamente el volumen de las velas. El modo cinta reproduce la secuencia de prints y su
recuento coincide con el de `aggTrades`.

**Límites.**

1. El Wave Chart original es un dibujo a mano; **no hay especificación pública exacta**. Se define una
   interpretación reproducible y se documenta como tal en la propia vista («interpretación moderna del
   Wave Chart de 1916»). No se presenta como «el gráfico de Wyckoff».
2. El modo cinta necesita **operaciones individuales** (`aggTrades`). FXAbsolute no las tiene. Alcance v1:
   **solo Binance**, ventana limitada. Con velas de 1 minuto no se fabrica una cinta: sería mentira.

---

## 4. Orden, dependencias y coste

| Fase | Pieza | Días | Depende de | Por qué en este orden |
|---|---|---|---|---|
| **I1** | I-1 La Casa | 4–5 | motor de fills | Es la que más se siente en la primera sesión |
| **I2** | I-4 Brier de tesis | 2–3 | — | Barata, independiente, métrica nueva |
| **I3** | I-5 Espejo | 3–4 | validador | Barata, y audita el edge |
| **I4** | I-3 Historial verificable | 5–7 | P-256 (hecho) | Cambia la categoría del producto |
| **I5** | I-2 El Carnet | 6–8 | `coach/geometria.ts` | Necesita el motor geométrico |
| **I6** | I-6 Wave + cinta | 7–9 | `aggTrades` | La más cara y la más prescindible |

**Total: 27–36 días efectivos.** I1–I3 son 9–12 días y ya cambian el producto.

### 4.1 La combinación que se lleva al mercado

```
I-2 El Carnet te examina  ──►  I-1 La Casa te cobra  ──►  I-3 el historial lo demuestra
```

Eso no es una app de replay con funciones nuevas. Es **una escuela que emite un título verificable**, y
funciona sin servidor, sin cuenta y sin tiendas.

---

## 5. Lo que este documento NO promete

| No se promete | Por qué |
|---|---|
| Que el título sea imposible de falsificar | La cadena prueba no-edición, no no-fabricación (§I-3) |
| Que «La Casa» reproduzca las bucket shops | No hay manipulación del precio, solo coste estructural (§I-1) |
| Que el Wave Chart sea el de Wyckoff | Es una interpretación declarada (§I-6) |
| Que el modo cinta funcione fuera de Binance en v1 | Requiere operaciones individuales (§I-6) |
| Que el Brier mida tus creencias reales | Mide lo que declaras (§I-4) |
| «Único en el mundo» | El claim es el mecanismo, no la exclusividad |

---

## 6. Riesgos

| Riesgo | Mitigación |
|---|---|
| I-1 frustra al usuario y abandona | Se ofrece después del modo normal, nunca como puerta de entrada; el resumen explica el coste, no humilla |
| I-2 se convierte en gamificación vacía | Los 40 ejercicios se corrigen contra el dato; no hay puntos por abrir la app |
| I-3 da falsa sensación de seguridad | El límite va **en la página del verificador**, visible, no en un pie legal |
| I-4 se percibe como juicio moral | Lenguaje neutro: «sobreconfianza», no «engaño»; sin compartir por defecto |
| I-5 rompe indicadores | Solo se invierte la serie de precio; los indicadores se recalculan sobre la invertida |
| I-6 se vuelve un juguete | Se mide: si menos del 10 % de las sesiones usan Wave/cinta en 30 días, no se promociona |

---

## 7. Decisiones pendientes

1. ¿La Casa es un modo de pago o la demo gratuita más fuerte? (recomendado: **gratuita**, es la que
   convence).
2. ¿El carnet y el título requieren plan de pago? (recomendado: carnet gratis hasta *Lector*, título solo
   con pago: el título es la prueba, y la prueba es el producto).
3. ¿El `.krec` se firma también con la clave del vendedor cuando hay `.lic` activo? (doble firma: usuario +
   vendedor = más difícil de fabricar; requiere decidir si el vendedor firma sin conexión).
4. ¿Se publica un verificador estático en la web del producto? (coste 0, refuerza el claim).
5. Aprobar los textos de La Casa antes de maquetar: es la pantalla donde el producto puede ofender.

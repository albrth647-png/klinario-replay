# Auditoría destructiva del sistema de referidos

> Fecha: 29-11-2026
> Proyecto: `klinario-replay`
> Alcance: frontend de referidos → libro append-only → CLI → snapshot → respaldo/restauración.
> Modo: **auditoría destructiva controlada**. No se modificó código funcional ni se tocó `licencias/` real.
> Regla de este informe: **solo entra lo reproducido**. Los falsos positivos descartados van en §7.

## 1. Veredicto

El flujo de atribución del frontend está bien: enlace válido, `?r=`, `lang`, primer toque, XSS y checksum roto se comportan como se espera en un navegador real. El libro también resiste bien la corrupción básica: 7 de 7 manipulaciones inyectadas fueron detectadas por `auditar`.

Pero el sistema **no está listo para operar con dinero real sin corregir cinco cosas**: `auditar --lics` no hace el cruce que el propio plan llama "el que de verdad importa"; `confirmar-pago` se salta el congelamiento de 30 días; `restaurar` acepta nombres de pieza arbitrarios y escribe fuera del `--dir`; el respaldo no incluye `pagos/`; y un usuario en prueba **no recibe código**, así que no puede referir. Además hay dos falsos positivos y dos puntos ciegos en `auditar` que hacen que el comando no sea fiable como puerta antes de firmar.

> **Actualización (29-11-2026).** P1-2, P1-3, P2-4 y P2-5 están corregidos y verificados. El detalle de los cambios, los tests y lo que queda pendiente está en el §11.

## 2. Método y fuentes

La auditoría siguió cuatro prácticas estándar, no una lista inventada:

| Práctica | Fuente consultada | Cómo se aplicó aquí |
|---|---|---|
| Pruebas destructivas / inyección de fallos | TestLodge, "Destructive Testing"; Azure, "Advancing resilience through chaos engineering and fault injection"; PyCon DE 2026, "Destructive Testing: 10 Practical Ways" | Entradas inválidas, JSONL corrupto, eventos duplicados/fuera de orden, carreras de concurrencia, backup manipulado. |
| Auditoría de un event store append-only | EventSourcingDB, "Auditing the Event Store"; Formance, "Verifying integrity"; SQL Server Ledger; OWASP APTS-AR-012 | Replay de saldos, detección de eventos duplicados/huérfanos, comparación evento vs saldo reconstruido. |
| Validación de backup y restore | AWS Well-Architected REL09-BP04; Google Cloud, "Perform testing for recovery from data loss"; OneUptime, "Prove Backups with Automated Restore Tests"; NIST SP 1339 | Restore en directorio limpio, clave incorrecta, ciphertext alterado, piezas faltantes, invariancia de negocio tras restaurar. |
| Fraude de referidos | Unit21, "Referral Abuse"; Voucherify, "Referral fraud"; LeadDyno, "Affiliate Program Audit Checklist" | Payer repetido, auto-referido, devengo sin venta, consumo duplicado, reutilización de días en dos `.lic`. |

## 3. Entorno y seguridad

- Baseline: `npx vitest run` → **70 archivos, 774 tests, todos en verde**. `npm run build` → correcto.
- Todos los libros de prueba se crearon en `/tmp/klr-audit/` con `--dir`. **No se escribió en `klinario-replay/licencias/`** (que solo contiene `privada.jwk`).
- La llave privada se usó únicamente para firmar snapshots y un `.lic` de prueba en `/tmp`; **no se imprimió ni se copió**.
- Frontend real: preview de Vite en `127.0.0.1:4173`, Chromium headless con `--no-sandbox` vía Playwright (Python).

## 4. Ejecución

### 4.1 Libro sano y corrupción inyectada

Se construyó un libro con dos referidores, dos ventas, dos devengos y un vesting. Sobre copias se inyectó una manipulación por copia y se corrió `auditar`:

| Manipulación | Resultado |
|---|---|
| `id` de evento duplicado | detectado (`id_repetido`) |
| `aplicado` con más días que el devengo | detectado (`aplicado_excede`) |
| `pago` con `usdt` que no cuadra | detectado (`pago_mal_cuadrado`) |
| `pago` sobre devengo no disponible | detectado (`pago_no_disponible`) |
| comisión distinta del 20 % | detectado (`comision_incorrecta`) |
| `payer` repetido | detectado (`payer_repetido`) |
| tope de prueba excedido | detectado (`tope_prueba`) |

Conclusión parcial: la red de seguridad básica funciona.

### 4.2 Frontend real

| Escenario | Resultado |
|---|---|
| `?ref=<válido>` | guarda `{codigo, ts, via:'enlace'}` en IndexedDB |
| `?r=<válido>` | guarda igual |
| `?ref=KL-AAAAAA-7` (checksum roto) | no guarda nada |
| segundo `?ref=` en la misma sesión | no pisa el primero |
| `?ref=A&r=B` | gana `ref` (A) |
| `?ref=A&lang=en` | guarda A; el idioma no condiciona |
| `?ref=<script>alert(1)</script>` | no guarda y no ejecuta diálogo |
| dos pestañas a la vez con A y B | **carrera: 10/20 gana A, 10/20 gana B** |

### 4.3 Snapshot y respaldo

| Prueba | Resultado |
|---|---|
| snapshot firmado verifica | correcto |
| snapshot alterado en el payload | rechazado por firma |
| verificación con clave pública exportada | correcta |
| backup con clave incorrecta | rechazado |
| backup con ciphertext alterado | rechazado (GCM) |
| restaurar sobre archivos existentes sin `--forzar` | rechazado |
| backup con `pagos/` presente | **no se respalda** |
| backup con pieza `../escaped.txt` | **escribe fuera del `--dir`** |

## 5. Hallazgos

### P1-1 — `auditar --lics` no cruza los `.lic` con los eventos `aplicado`

**Qué dice el plan.** `docs/plan_referidos.md` §R3: "Y el que de verdad importa, `auditar --lics licencias/*.lic`: lee los tokens firmados y comprueba que cada `dias_extra` tiene su evento `aplicado` y que ningún día ya aplicado se repite en otro `pid` (G9). Sin esta comprobación se puede reutilizar el mismo saldo en dos licencias y nadie lo ve."

**Qué hace el código.** `tools/referidos.mjs:539-560` solo llama a `verifyToken(...)`. Ignora `VENCIDO`, `NO_VIGENTE` y `EQUIPO`; nunca lee `ref`, `dias_extra` ni `codigo_propio`, y nunca consulta `eventos.jsonl`.

**Evidencia.** Se generó un `.lic` real de prueba con `--ref` y `--codigo-propio` (`dias_extra > 0`) en un libro **sin ningún evento `aplicado`**:

```
$ node tools/referidos.mjs --dir /tmp/klr-audit/D3b auditar --lics
libro limpio (5 eventos)
exit=0
```

**Impacto.** Se pueden emitir dos `.lic` con los mismos días ya aplicados y `auditar` dirá que el libro está limpio. Es exactamente el riesgo G9 que el plan quería cerrar.

**Corrección.** En `auditar --lics`, por cada `.lic`: leer `plan`, `ref`, `dias_extra`, `pid`/`pays`; exigir un evento `aplicado` con ese `pid` y esos días; mantener un `Set` de `pid` ya vistos y fallar si se repite. Añadir tests con un `.lic` sin `aplicado` y con dos `.lic` que comparten `pid`.

**Criterio de aceptación.** Un `.lic` con `dias_extra` y sin `aplicado` produce un hallazgo y exit ≠ 0. Dos `.lic` con el mismo `pid` producen un hallazgo.

---

### P1-2 — `restaurar` acepta nombres de pieza arbitrarios y escribe fuera del `--dir`

**Ubicación.** `tools/referidos.mjs:679-686`:

```js
const escribir = (nombre) => {
  const destino = join(DIR, nombre);
  if (existsSync(destino) && !forzar) fallar('ya_existe', ...);
  writeFileSync(destino, contenido.piezas[nombre] ?? '');
};
...
for (const nombre of Object.keys(contenido.piezas)) escribir(nombre);
```

No hay lista blanca: cualquier clave del JSON descifrado se usa como ruta.

**Evidencia.** Se fabricó un `KLRB1` con la misma clave y la pieza `../escaped.txt`:

```
$ node tools/referidos.mjs --dir /tmp/klr-audit/R3/sub restaurar /tmp/klr-audit/evil.klr --clave ...
restaurado: ../escaped.txt, eventos.jsonl
$ find /tmp/klr-audit/R3 -type f
/tmp/klr-audit/R3/sub/eventos.jsonl
/tmp/klr-audit/R3/escaped.txt        ← fuera del --dir
```

**Impacto.** Un `.klr` manipulado que llegue al dueño con la clave correcta puede escribir/sobrescribir archivos fuera de `licencias/` (por ejemplo `../tools/referidos.mjs`) y, con `--forzar`, reemplazar código. Requiere conocer la clave, pero la clave es compartida y se teclea en el comando.

**Corrección.** Lista blanca exacta `['referidores.jsonl','eventos.jsonl','licencias.jsonl','saldos.json']` (más `pagos/*.jsonl` si se añade). Resolver el destino y comprobar que empieza por `DIR + sep`. Rechazar cualquier otra clave.

**Criterio de aceptación.** Un backup con `../escaped.txt` falla con `pieza_desconocida` y no crea nada fuera de `DIR`.

---

### P1-3 — `confirmar-pago` se salta el congelamiento de 30 días

**Ubicación.** `pagar` comprueba `cambio_direccion` (`tools/referidos.mjs:411-419`). `confirmarPago` (`tools/referidos.mjs:459-490`) filtra solo por código, moneda, estado y umbral; no mira dirección ni congelamiento.

**Evidencia.**

```
$ node tools/referidos.mjs --dir ... pagar --lote TEST
aviso: direccion_congelada — KL-1P28Y6-N: espera 30 días desde el cambio de dirección
nada que pagar...
exit=0

$ node tools/referidos.mjs --dir ... confirmar-pago KL-1P28Y6-N --txid 0xout999
pago: 12 USDT → KL-1P28Y6-N
exit=0
```

**Impacto.** El congelamiento por cambio de dirección es una protección contra una dirección comprometida. El camino "manual" la evita.

**Corrección.** Extraer `puedePagar(referidor, ahora)` (dirección no vacía + no congelada) y usarlo en `pagar` y en `confirmar-pago`. Añadir test de regresión.

**Criterio de aceptación.** Con `cambio_direccion` reciente, `confirmar-pago` falla con `direccion_congelada`.

---

### P1-4 — El usuario en prueba no tiene código y no puede referir

**Qué dice el plan.** `docs/plan_referidos.md` §8.2: "La app, en 'Mi código' | cualquiera, **incluido el usuario en prueba** | existe solo en el dispositivo; al primer uso entra con `origen: "app"`, `estado: prueba`".

**Qué hace el código.** `generar` solo se importa en `tools/referidos.mjs` y en sus tests. `src` únicamente importa `validar`. `codigoPropio` llega solo del payload del `.lic` (`license/token.ts`, `entitlement.ts`, `store.ts`). `view.ts:304` pinta `registro.codigoPropio ?? '—'`.

**Evidencia E2E** (perfil limpio, `?lang=en`):

```
codigo propio: '—'
boton compartir disabled: False
aviso al compartir sin codigo: 'Todavía no tienes código: se asigna al comprar con un referido.'
estado licencia: 'Trial active: 7 days left.'
```

**Impacto.** El bucle de adquisición que el propio plan describe ("el sistema de referidos se convierte en el mejor cerrador de pruebas") no existe para el usuario en prueba: no hay código que compartir. Solo refiere quien ya compró y recibió un `.lic` con `codigo_propio`.

**Corrección.** Al arrancar, si no hay `codigoPropio` en el registro, generar uno con `generar()`, persistirlo y exponerlo en "Mi código"; aplicar la caducidad de 30 días sin atribución / 12 meses sin actividad del §8.2. Conectar `atribuirManual` al campo "Tengo un código" (hoy solo valida y arma el comprobante).

**Criterio de aceptación.** Perfil limpio → "Mi código" muestra un `KL-…` válido, el botón Compartir produce un enlace, y la atribución manual persiste con first-touch.

---

### P2-1 — El respaldo no incluye `pagos/` (ni la llave de firma)

**Ubicación.** `tools/referidos.mjs:630-631` respalda exactamente cuatro piezas:

```js
for (const nombre of ['referidores.jsonl', 'eventos.jsonl', 'licencias.jsonl', 'saldos.json'])
```

**Evidencia.**

```
$ respaldar ...
  4 piezas ...
$ ls /tmp/klr-audit/R4
referidores.jsonl  eventos.jsonl  licencias.jsonl  saldos.json
# pagos/ no existe tras restaurar
```

El plan §7 incluye `pagos/<AAAA-MM-DD>.jsonl` como parte de `licencias/`, y §R4 dice que el respaldo empaqueta `licencias/`.

**Impacto.** Tras un desastre se pierden los lotes de pago (evidencia operativa de qué se envió y a qué dirección). Los eventos `pago` sobreviven en `eventos.jsonl`, así que el saldo no se corrompe, pero la trazabilidad del lote sí. La llave privada tampoco se respalda: en una máquina nueva no se pueden firmar snapshots ni `.lic`.

**Corrección.** Incluir `pagos/*.jsonl` en el respaldo y restaurarlos. Decidir explícitamente si `privada.jwk` entra (cifrada con la misma clave) o si se respalda aparte; documentarlo.

**Criterio de aceptación.** Backup → restore en directorio limpio reproduce `pagos/` y `auditar` sigue limpio.

---

### P2-2 — `tope_prueba` da falso positivo: cuenta días que ya no están pendientes

**Ubicación.** `src/referidos/auditoria.ts:169-176` suma **todos** los `devengo` de días del código. El runtime (`src/referidos/libro.ts:340-342`) usa `TOPE_PRUEBA - saldo.pendiente_dias`.

**Evidencia.** Libro construido **solo con el CLI**: 11 ventas de 1 mes atribuidas a un referidor en prueba, con `vestir` + `aplicar 5` en cada ciclo. Resultado: `0 pendientes`, `55 aplicados`. `auditar`:

```
  tope_prueba: KL-AD5J2Q-Q: 55 > 45
error: auditoria_con_problemas — 1 hallazgo(s)
```

Según el plan §5, el tope son "45 días **pendientes**"; el libro es legítimo, pero la auditoría lo marca.

**Corrección.** Calcular el tope como máximo de `pendiente_dias` a lo largo del libro (o reutilizar la misma función del runtime), no como suma histórica. Alternativa: si el producto decide que el tope es de por vida, cambiar el runtime y documentarlo.

**Criterio de aceptación.** El libro de 11 ciclos deja de dar `tope_prueba`; un libro que en algún momento tenga más de 45 pendientes sí lo da.

---

### P2-3 — `cupo_anual` y `tope_prueba` cuentan devengos anulados o expirados

**Ubicación.** `auditoria.ts:169-186` no excluye `anulado`/`expiracion`. `libro.ts:291-305` (`diasDevengadosEnAnio`) sí los excluye, y el runtime usa esa función para el cupo.

**Evidencia.** 10 devengos de 30 días, todos con `anulado` (operación que el plan §6 permite por fraude/devolución):

```
hallazgos con 300 días todos anulados: [ { codigo: 'cupo_anual', detalle: '...: 300 días en 2023' } ]
```

**Impacto.** Un ajuste manual justificado pone la auditoría en rojo; se pierde la confianza en el comando y se corre el riesgo de "arreglar" el libro para que pase.

**Corrección.** Reutilizar `diasDevengadosEnAnio` (que ya excluye anulados) y filtrar `anulado`/`expiracion` en el cálculo de prueba.

**Criterio de aceptación.** Un libro con 300 días todos anulados queda limpio; con 100 días vigentes en un año, falla.

---

### P2-4 — Un `pago` que repite el mismo devengo en `consume` pasa la auditoría

**Ubicación.** `auditoria.ts:136-143` suma `evento.consume` con repetición y compara con `usdt`; `auditoria.ts:151-160` comprueba disponibilidad con el estado **antes** del evento, así que las dos repeticiones ven `disponible`.

**Evidencia.** Libro nuevo: devengo de 16 USDT, `vestir`, y luego un `pago` manual `{usdt: 32, consume: [id, id]}`:

```
$ node tools/referidos.mjs --dir ... auditar
libro limpio (3 eventos)
exit=0

$ node tools/referidos.mjs --dir ... saldos
pagado: 16 USDT
```

El evento dice 32; el saldo reconstruido dice 16. La auditoría no lo ve.

**Impacto.** El `pago` es la evidencia de lo enviado. Un evento que declara el doble de lo que consume descuadra cualquier conciliación externa y no lo detecta la puerta que debería detectarlo.

**Corrección.** Exigir `new Set(consume).size === consume.length`, `consume.length > 0` y `usdt > 0`. Añadir tests.

**Criterio de aceptación.** El `pago` con `consume` duplicado produce `pago_consume_duplicado` y exit ≠ 0.

---

### P2-5 — `auditar` se cae con un `pago` sin `consume`

**Ubicación.** `auditoria.ts:137`: `evento.consume.reduce(...)` sin comprobar que exista.

**Evidencia.** Se añadió a un libro un `pago` sin `consume`:

```
TypeError: Cannot read properties of undefined (reading 'reduce')
    at file:///.../src/referidos/auditoria.ts:137
exit=1
```

**Impacto.** Una línea malformada —el escenario exacto para el que existe `auditar`— tumba el comando con un stack trace en vez de reportar un hallazgo.

**Corrección.** `if (!Array.isArray(evento.consume)) { anotar('pago_sin_consume', evento.id); continue; }`. Validar la forma de todos los eventos antes de usarlos.

**Criterio de aceptación.** El libro malformado produce un hallazgo legible y no un `TypeError`.

---

### P2-6 — La atribución first-touch no es atómica entre pestañas

**Ubicación.** `src/referidos/atribucion.ts:41-49`: `leerAtribucion` y luego `setMeta`, sin transacción.

**Evidencia.** 20 carreras con dos pestañas abiertas a la vez, una con A y otra con B, en el mismo contexto:

```
resultados de 20 carreras: {'KL-SC2DPK-N': 10, 'KL-A8TJZ1-V': 10}
```

**Impacto.** "Gana el primero" no se cumple si dos pestañas cargan a la vez; gana el último que escribe. En el caso normal (una pestaña) no se reproduce.

**Corrección.** Hacer el read-modify-write en una sola transacción `readwrite` de IndexedDB, o aceptar explícitamente la regla "último gana" y documentarla.

**Criterio de aceptación.** 20 carreras → siempre gana A (el primero en el tiempo).

---

### P3-1 — El checksum no detecta el cambio `Z` ↔ `0`

**Ubicación.** `src/referidos/codigo.ts:26-56`. El comentario promete "detecta todas las sustituciones de un carácter y todas las transposiciones adyacentes". Con módulo 31 y valores 0..31, `Z` (31) y `0` (0) difieren en 31, que es ≡ 0 mod 31.

**Evidencia.**

```
suma '0ZAAAA' = S ; suma 'Z0AAAA' = S ; equal? true
sustitución Z→0 en posición 1: E E true
transposiciones adyacentes con colisión: 1 / 496  (0, Z)
```

**Impacto.** Un código con `Z` puede validar con `0` en su lugar (y una transposición `0Z`/`Z0` no se detecta). Como el código no otorga nada por sí solo, el impacto es bajo, pero el comentario y el test que afirman detección total son incorrectos, y una colisión puede atribuir una venta a un código distinto del que el comprador quiso escribir.

**Corrección.** Usar módulo 32 con un primo de peso, o excluir `Z` del alfabeto, o cambiar a un checksum Damm/ISO 7064. Ajustar el test para cubrir `Z`/`0`.

**Criterio de aceptación.** Ninguna sustitución ni transposición adyacente entre dos caracteres del alfabeto produce el mismo control.

---

### P3-2 — Texto en español con la UI en inglés en "Compartir"

**Ubicación.** `src/features/license/view.ts:258` texto duro.

**Evidencia E2E** (`?lang=en`, perfil limpio):

```
estado: 'Trial active: 7 days left.'
aviso compartir sin codigo: 'Todavía no tienes código: se asigna al comprar con un referido.'
```

**Corrección.** Usar `t('lp.sinCodigo')`, que ya existe y lo usa el botón de copiar.

---

### P3-3 — `atribuirManual` no está conectado a la UI

`src/referidos/atribucion.ts:61` exporta `atribuirManual`, pero solo se usa en tests. El campo "Tengo un código" (`view.ts`) valida y arma el comprobante, pero no persiste la atribución. No rompe el flujo actual (el comprobante lleva el código), pero deja una intención del plan sin conectar y código muerto.

**Corrección.** Llamar a `atribuirManual` al validar el campo, respetando first-touch; o eliminar la función y documentar que el código solo viaja en el comprobante.

---

## 6. Lo que sí funciona (verificado)

- Atribución por `?ref=` y `?r=`, `lang` separado, primer toque en una pestaña, checksum roto ignorado y XSS sin ejecución.
- `armarEnlace`/`leerEnlace` con `ref`/`r`, y validación canónica del código.
- `compartir` con las tres ramas (Capacitor, `navigator.share`, portapapeles) cubierto por tests; el fallback no miente.
- Libro: devengo, vesting, aplicado parcial, pago, anulado y expiración; reconstrucción determinista.
- 7/7 corrupciones básicas detectadas por `auditar`.
- Snapshot: firma P-256, verificación con clave pública, rechazo de payload alterado.
- Respaldo: AES-256-GCM, clave incorrecta rechazada, ciphertext alterado rechazado, protección contra sobrescritura.
- Dinero: comisión 20 % con `ceil` entero, umbral 10 USDT, unidades BEP-20 con `BigInt`.
- Direcciones: red equivocada, contrato USDT y dirección cero rechazadas; EIP-55 mixto validado y guardado en minúsculas.

## 7. Falsos positivos descartados (para que no se repitan)

Estos se sospecharon y se comprobaron; **no son hallazgos**:

1. **EIP-55 con direcciones en minúsculas.** `esChecksumValido` acepta todo-minúsculas como "sin checksum". `direccion` guarda minúsculas; `auditar` no las marca. Correcto.
2. **Verificar snapshot sin la llave privada.** El default `--publica` apunta a `privada.jwk`, pero `--publica <pub.jwk>` funciona; se exportó la pública y el snapshot verificó. Es una mejora de usabilidad (no hay comando de exportación), no un fallo de integridad.
3. **Backup manipulado.** Cambiar un byte del ciphertext → `clave_incorrecta`/fallo de GCM. Correcto.
4. **Restaurar sobre archivos existentes.** Sin `--forzar` rechaza. Correcto.
5. **`tope_prueba` como bypass del runtime.** El runtime usa "45 pendientes", que es lo que dice el plan §5; el fallo es la auditoría (P2-2), no el runtime.
6. **`pagar` por debajo de 10 USDT.** No genera lote. Correcto.
7. **`aplicar` parcial y `pid` repetido.** Cubierto y correcto.
8. **`auditar` con un libro construido por el CLI.** Limpio (salvo el falso positivo P2-2 cuando se superan 45 días no pendientes).

## 8. Pruebas que quedan pendientes

| Área | Prueba | Estado |
|---|---|---|
| `.lic` real de producción | Cruzar `dias_extra` con `aplicado` | Bloqueada: no hay `.lic` real; se usó uno firmado en `/tmp` |
| Libro real | Formas reales de `eventos.jsonl` y `referidores.jsonl` | Bloqueada: no se tocó `licencias/` |
| Cadena | TXID BEP-20/TRC-20 reales | Fuera de alcance de referidos |
| Concurrencia CLI | Dos procesos `atribuir` a la vez sobre el mismo TXID | No ejecutada (el CLI no bloquea el archivo) |
| Restore | Restaurar y luego `auditar` automáticamente | No implementado; se probó manualmente |

## 9. Recomendación

1. **Antes de pagar un lote:** corregir P1-1 (cruce `.lic` ↔ `aplicado`), P1-3 (congelamiento en `confirmar-pago`) y P2-4/P2-5 (auditoría de `pago`). Sin eso, la puerta que el plan exige antes de firmar no existe.
2. **Antes de publicar el programa:** corregir P1-4 (código para el usuario en prueba) y P3-2 (i18n). Sin código en prueba, el referido no capta al usuario que todavía no paga.
3. **Antes de un desastre:** corregir P1-2 (path traversal), P2-1 (`pagos/` en el backup) y decidir el respaldo de la llave.
4. **Calidad del auditor:** corregir P2-2/P2-3 (falsos positivos) para que `auditar` sea una puerta fiable y no se aprenda a ignorarla.
5. **P3:** checksum `Z`/`0` y `atribuirManual`; no bloquean, pero conviene cerrarlos.

## 10. Anexo: reproducción

Los libros y scripts de esta auditoría viven en `/tmp/klr-audit/` (fuera del repo). Comandos clave:

```bash
# baseline
npx vitest run          # 70 archivos / 774 tests
npm run build

# corrupción + auditoría
node tools/referidos.mjs --dir <tmp> auditar
node tools/referidos.mjs --dir <tmp> auditar --lics

# frontend
npx vite preview --host 127.0.0.1 --port 4173
python3 /tmp/klr-audit/frontend.py
python3 /tmp/klr-audit/race.py
python3 /tmp/klr-audit/modaltest_en.py

# backup
node tools/referidos.mjs --dir <tmp> respaldar --clave <clave> --salida <archivo.klr>
node tools/referidos.mjs --dir <tmp> restaurar <archivo.klr> --clave <clave>
```

Durante la auditoría original no se modificó `src/`, `tools/`, `tests/` ni `licencias/`. Las correcciones posteriores se documentan en el §11.

---

## 11. Registro de correcciones aplicadas (29-11-2026)

> Este anexo documenta el trabajo posterior al informe. El informe original se conserva como evidencia; aquí se registra qué se corrigió, con qué pruebas y qué queda pendiente. No se ha hecho commit.

### 11.1 Alcance corregido

| Hallazgo | Estado | Verificación |
|---|---|---|
| P1-3 — `confirmar-pago` se saltaba la congelación de 30 días | Corregido | Tests + repro + `npm run check` |
| P2-4 — `pago` con `consume` duplicado pasaba la auditoría | Corregido | Tests + `npm run check` |
| P2-5 — `auditar` se caía con un `pago` sin `consume` | Corregido | Tests + `npm run check` |
| P1-2 — `restaurar` aceptaba rutas arbitrarias | Corregido | Tests + `npm run check` |
| P2-1 — el respaldo no incluía `pagos/` | Corregido | Tests de respaldo/restore + traversal |
| P2-2 — `tope_prueba` contaba días ya aplicados | Corregido | 28/28 tests de auditoría |
| P2-3 — los topes contaban devengos anulados/expirados | Corregido | 28/28 tests de auditoría |
| P2-6 — first-touch no atómico entre pestañas | Corregido | Test de dos pestañas |
| P3-2 — texto español con UI inglesa en Compartir | Corregido | `t('lp.sinCodigo')` + E2E |
| P3-3 — `atribuirManual` no conectado a la UI | Corregido | Vista + tests de atribución + E2E |
| Resiliencia — reintentos y outbox local | Añadido | 11 tests nuevos (6 motor + 5 atribución) |

P1-1 no se ha tocado todavía: el contrato actual de `dias_extra` limita el campo al 10 % del plan y no permite representar días aplicados, así que el cruce `.lic` ↔ `aplicado` necesita una decisión de producto antes de implementarlo. P1-4 y P3-1 también siguen bloqueados por decisiones de producto (código para usuario en prueba y compatibilidad de códigos ya emitidos).

### 11.2 P1-3 — congelación en `confirmar-pago`

**Causa.** `pagar` comprobaba `cambio_direccion`, pero `confirmarPago` solo filtraba por código, moneda, estado y umbral. El camino manual evitaba la protección.

**Cambio.** Se centralizó la regla en `puedePagar(referidor, instante)` (`tools/referidos.mjs`) y la usan los dos caminos:

- `direccion` ausente, `null`, no-string o en blanco → `sin_direccion`.
- `cambio_direccion` no entero o negativo → `datos_invalidos`.
- Cambio de dirección dentro de la ventana → `direccion_congelada`.
- Los mensajes usan `DIAS_CONGELACION / 86400` en vez de un `30` hardcodeado.

**Tests nuevos (`tests/referidos-cli.test.ts`).**

- `confirmar-pago no paga mientras la dirección está congelada`
- `confirmar-pago no paga sin dirección de cobro`
- `confirmar-pago rechaza un referidor sin dirección`
- `confirmar-pago rechaza una dirección en blanco`
- `confirmar-pago rechaza un cambio_direccion inválido` (`null` y `-1`)

**Evidencia.** Antes del cambio, `confirmar-pago` pagaba con la dirección congelada o sin dirección. Después, los cinco casos fallan con el código esperado y no escriben ningún evento `pago`.

### 11.3 P2-4 y P2-5 — auditoría de pagos corruptos

**Causa.** `auditoria.ts` hacía `evento.consume.reduce(...)` sin comprobar la forma. Además, un `consume` con el mismo devengo repetido sumaba dos veces y la comprobación de disponibilidad veía el devengo dos veces como `disponible`.

**Cambio en `src/referidos/auditoria.ts`.**

- Nuevos códigos: `pago_sin_consume`, `pago_consume_duplicado`, `pago_usdt_invalido`.
- Validación de `pago`: primero `usdt` entero positivo, luego `consume` no vacío y array, luego duplicados.
- `eventosReconstruibles`: copia saneada con `consume: []` solo para el segundo bucle y la reconstrucción final. El hallazgo se anota en el primer bucle; `estadosDevengos` sigue siendo estricto.
- Guard para `referidor.direccion` no-string, que antes lanzaba `toLowerCase` sobre `undefined`.

**Cambio en `tools/referidos.mjs`.**

- `leerEventos()` valida que todo `pago` tenga `consume` array no vacío y falla con:
  - `libro_invalido — <id>: pago sin consume; ejecuta auditar para ver el detalle`
- Se usa en `recalcular`, `atribuir`, `vestir`, `pagar`, `confirmar-pago`, `aplicar` y `snapshot`.
- `auditar` sigue leyendo crudo para poder reportar el problema.
- Se eliminó el guard de `src/referidos/libro.ts` que ocultaba pagos corruptos: `estadosDevengos` vuelve a ser fail-closed.

**Tests nuevos.**

`tests/referidos-cli.test.ts`:

- `un pago con consume corrupto no permite un segundo pago`

`tests/referidos-auditoria.test.ts`:

- `un pago sin consume se reporta y no rompe la auditoría`
- `un consume que no es lista se reporta y no rompe la auditoría`
- `detecta un pago que consume el mismo devengo dos veces`
- `detecta un pago con consume vacío y usdt cero`
- `detecta un pago con usdt fraccionario`
- `un referidor sin dirección se reporta sin romper la auditoría`

**Evidencia.** Antes del cambio, el libro con un `pago` sin `consume` producía `TypeError: Cannot read properties of undefined (reading 'reduce')` y el segundo pago quedaba permitido. Después, `saldos`, `pagar` y `confirmar-pago` fallan cerrado con `libro_invalido`, y el número de eventos `pago` sigue siendo 1.

### 11.4 P1-2 — path traversal en `restaurar`

**Causa.** `restaurar` usaba cada clave de `contenido.piezas` como nombre de archivo, sin lista blanca ni comprobación de contención.

**Cambio.**

- Lista blanca exacta `PIEZAS_RESPALDO`:
  - `referidores.jsonl`
  - `eventos.jsonl`
  - `licencias.jsonl`
  - `saldos.json`
- Cualquier otra clave falla con `pieza_desconocida`.
- Valores que no sean texto fallan con `pieza_invalida`.
- Se rechazan arrays como `piezas`.
- Además de la lista blanca, se resuelve el destino y se comprueba con `relative`/`isAbsolute` que no quede fuera de `--dir`.

**Tests nuevos (`tests/referidos-cli.test.ts`).**

- `restaurar rechaza una pieza fuera de la lista blanca` (`../escaped.txt`).
- `restaurar rechaza una pieza que no es texto`.

**Evidencia.** Antes, un `KLRB1` con `../escaped.txt` escribía fuera de `--dir`. Después, el comando falla con `pieza_desconocida` y no crea el archivo fuera del directorio.

### 11.5 Verificación ejecutada

| Comando | Resultado |
|---|---|
| `npx vitest run tests/referidos-cli.test.ts tests/referidos-auditoria.test.ts` | 47/47 (22 CLI + 25 auditoría), antes de P1-2 |
| `npx vitest run tests/referidos` | 118/118, antes de P1-2 |
| `npx vitest run tests/referidos-cli.test.ts` | 24/24, después de P1-2 |
| `npm run typecheck:tests` | Verde |
| `npm run build` | Verde |
| `npm run check` | 79 archivos, **875 tests**, cobertura **92.05 % statements / 85.39 % branches / 92.36 % functions / 94.47 % lines** |
| `npm run fronteras` | 115 módulos, 199 dependencias, sin violaciones |
| `/tmp/opencode/verify-referidos-regressions.mjs` | A: segundo pago bloqueado, `libro_invalido`, `pagos=1`; B: `sin_direccion`, `pagos=0`; C: `datos_invalidos`, `pagos=0` |

En total se añadieron **14 tests de regresión**: 8 en `tests/referidos-cli.test.ts` y 6 en `tests/referidos-auditoria.test.ts`.

### 11.6 Revisión

- `code-reviewer` encontró dos problemas reales y ambos están corregidos:
  1. Crítico: el guard de `estadosDevengos` omitía pagos corruptos y permitía un segundo pago.
  2. Alto: `puedePagar` aceptaba `direccion` ausente y `cambio_direccion` no finito.
- `security-reviewer` falló por un error interno de la base de datos de OpenCode, no por el código. No se reintentó porque se indicó no usar más subagentes; la revisión manual del diff queda pendiente.
- No se ha hecho commit.

### 11.7 Archivos tocados

| Archivo | Cambio |
|---|---|
| `tools/referidos.mjs` | `puedePagar`, `leerEventos`, `PIEZAS_RESPALDO`, validación de `restaurar` |
| `src/referidos/auditoria.ts` | Códigos de pago, validación de `consume`/`usdt`, copia saneada, guard de dirección |
| `tests/referidos-cli.test.ts` | 8 tests nuevos de congelación, dirección, doble pago y restauración |
| `tests/referidos-auditoria.test.ts` | 6 tests nuevos de pagos corruptos y dirección ausente |
| `src/referidos/libro.ts` | Sin diff final: se revirtió el guard que ocultaba pagos corruptos |

### 11.8 Pendiente

1. P1-1: decidir si `dias_extra` debe seguir limitado al 10 % o pasar a representar `bonus + días aplicados`; después implementar el cruce `.lic` ↔ `aplicado`.
2. P1-4: decidir el contrato del código para el usuario en prueba (generación local, caducidad y origen `app`).
3. P3-1: decidir si se cambia el checksum y cómo se mantiene compatibilidad con códigos ya emitidos.
4. Respaldo de `licencias/privada.jwk`: decidir si se incluye en el `.klr` o se documenta como secreto fuera del respaldo.

### 11.9 P2-1 — respaldo de `pagos/`

**Causa.** El respaldo solo serializaba las cuatro piezas históricas; los lotes de pago quedaban fuera y un restore no los devolvía.

**Cambio.** `PIEZAS_RESPALDO` incluye los lotes de `pagos/` con nombre simple. `restaurar` rechaza `/`, `\`, `.` y `..` en el nombre, crea la subcarpeta `pagos/` y, además de la lista blanca, comprueba con `resolve`/`relative` que el destino no salga de `--dir`.

**Tests.** `respaldar y restaurar devuelven las piezas intactas` compara el lote byte a byte; `restaurar rechaza un lote de pago con traversal` intenta `pagos/../escaped.jsonl` y exige `pieza_desconocida` sin crear nada fuera.

### 11.10 P2-2 y P2-3 — topes de la auditoría

**Causa.** `tope_prueba` sumaba todos los devengos históricos, incluidos los que ya se habían aplicado. `cupo_anual` no excluía devengos anulados o expirados.

**Cambio.** `tope_prueba` mide el máximo de días pendientes en cualquier prefijo del libro, no la suma histórica. `cupo_anual` reutiliza `diasDevengadosEnAnio` y excluye `anulado` y `expiracion`. `estadosDevengos` sigue siendo estricto: no oculta pagos corruptos.

**Tests.** `el tope de prueba no cuenta días ya aplicados`, `el cupo anual no cuenta devengos anulados` y `el tope de prueba no cuenta devengos anulados ni expirados`. La suite de auditoría queda en 28/28.

### 11.11 P2-6 — first-touch atómico

**Causa.** `leerAtribucion` y `setMeta` eran dos transacciones separadas. Dos pestañas podían leer “vacío” a la vez y la última en escribir pisaba a la primera.

**Cambio.** `src/data/db.ts` expone `actualizarMeta`, que hace lectura y escritura dentro de una sola transacción `readwrite`. La atribución decide y escribe ahí, comparando `ts` para conservar el first-touch real. La intención pendiente se reconcilia con la misma regla.

**Test.** `dos pestañas que llegan a la vez no se pisan` fallaba antes con `KL-BXV1YM-N` y ahora conserva `KL-7F3A2C-D`.

### 11.12 P3-2 y P3-3 — i18n y alta manual

**P3-2.** El aviso de “Compartir” sin código usa `t('lp.sinCodigo')`; ya no queda texto español duro en la UI inglesa.

**P3-3.** `atribuirManual` se conecta al campo “Tengo un código” en tres puntos: al cambiar el campo, al copiar el comprobante y al verificar el pago. La precarga se separó del `try` de `cargarYAsegurar`: si IndexedDB falla, todavía se rellena desde `location.href` con `leerEnlace`. El alta manual respeta el first-touch del enlace, tal como exige el test existente; el comprobante sigue usando el código escrito por el comprador.

### 11.13 Resiliencia — retry, idempotencia y outbox local

**Qué se aplicó.** El patrón correcto para este caso es **Retry + idempotencia + intención persistida (outbox local) + recuperación**. No se aplicó Saga: aquí no hay una transacción distribuida entre servicios, sino una escritura local que puede fallar; una saga añadiría compensaciones y estados que no resuelven el problema real.

**Motor (`src/referidos/reintentos.ts`).**

- Solo reintenta fallos transitorios. `DataCloneError`, `DataError`, `ConstraintError`, `VersionError`, `NotAllowedError`, `SecurityError` y `QuotaExceededError` fallan cerrado.
- Backoff exponencial con **full jitter** y tope: 4 intentos por defecto, base 100 ms, máximo 2 s.
- Opciones inyectables (`intentos`, `baseMs`, `maxMs`, `dormir`, `aleatorio`, `esReintentable`) para tests deterministas.

**Atribución (`src/referidos/atribucion.ts`).**

- Antes de IndexedDB escribe una intención en `localStorage` (`klinario.referidoPendiente`).
- Cada reintento relee dentro de `actualizarMeta`; si el primer intento ya había confirmado, el segundo ve el valor y no duplica.
- Si se agotan los intentos, la intención queda y se recupera en la siguiente lectura o arranque. Si IndexedDB sigue caído, `leerAtribucion` devuelve la intención para que la UI no pierda el código.
- Si una intención anterior tiene menos `ts` que una escritura posterior, gana la anterior: conserva el first-touch aunque el primer intento haya fallado.
- Sin `localStorage` la app sigue funcionando; el comprobante y el campo editable son el respaldo final.

**Tests.** 6 del motor (`tests/referidos-reintentos.test.ts`) y 5 de atribución (`tests/referidos-atribucion-reintentos.test.ts`): éxito al primer intento, reintento transitorio, error permanente sin reintento, agotamiento, tope del backoff, recuperación desde outbox, first-touch anterior y ausencia de `localStorage`.

**Fuentes consultadas.** Azure Architecture Center *Retry pattern*; AWS Builders’ Library *Timeouts, retries, and backoff with jitter*; microservices.io *Transactional outbox*; Azure Architecture Center *Saga pattern*.

### 11.14 Verificación final

| Comando | Resultado |
|---|---|
| `npm run build` | Verde |
| `npm run typecheck:tests` | Verde |
| `npm run test:coverage` | **81 archivos, 891 tests**, todos en verde |
| Cobertura | **92,03 % statements / 85,75 % branches / 91,91 % functions / 94,42 % lines** |
| `npm run fronteras` | **116 módulos, 200 dependencias**, sin violaciones |
| `npx vitest run tests/referidos-reintentos.test.ts` | 6/6 |
| `npx vitest run tests/referidos-atribucion-reintentos.test.ts` | 5/5 |
| `npx vitest run tests/referidos-enlace.test.ts` | 24/24 |
| `npx vitest run tests/referidos-auditoria.test.ts` | 28/28 |
| `npx vitest run tests/referidos-cli.test.ts` | 25/25 |

El árbol sigue sin commit. Los cambios ajenos de coach/i18n/chart/journal no se tocaron.

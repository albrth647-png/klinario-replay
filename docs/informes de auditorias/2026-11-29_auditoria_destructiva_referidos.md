# Auditoría destructiva del sistema de referidos

> Fecha: 29-11-2026
> Proyecto: `klinario-replay`
> Alcance: frontend de referidos → libro append-only → CLI → snapshot → respaldo/restauración.
> Modo: **auditoría destructiva controlada**. No se modificó código funcional ni se tocó `licencias/` real.
> Regla de este informe: **solo entra lo reproducido**. Los falsos positivos descartados van en §7.

## 1. Veredicto

El flujo de atribución del frontend está bien: enlace válido, `?r=`, `lang`, primer toque, XSS y checksum roto se comportan como se espera en un navegador real. El libro también resiste bien la corrupción básica: 7 de 7 manipulaciones inyectadas fueron detectadas por `auditar`.

Pero el sistema **no está listo para operar con dinero real sin corregir cinco cosas**: `auditar --lics` no hace el cruce que el propio plan llama "el que de verdad importa"; `confirmar-pago` se salta el congelamiento de 30 días; `restaurar` acepta nombres de pieza arbitrarios y escribe fuera del `--dir`; el respaldo no incluye `pagos/`; y un usuario en prueba **no recibe código**, así que no puede referir. Además hay dos falsos positivos y dos puntos ciegos en `auditar` que hacen que el comando no sea fiable como puerta antes de firmar.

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

No se modificó `src/`, `tools/`, `tests/` ni `licencias/`.

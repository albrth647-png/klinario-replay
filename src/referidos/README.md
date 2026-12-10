# Módulo Referidos (Códigos, Devengo y Vesting)

## Descripción General

El **módulo referidos** implementa el sistema de códigos de referido, devengo de comisiones y vesting de días/USDT. Gestiona la generación y validación de códigos (`KL` + 6 caracteres + checksum), el libro de eventos (devengo, vesting, aplicación, pago, anulación, expiración), el saldo por referidor, los totales y la auditoría de consistencia. También incluye envío de avisos (Telegram/WhatsApp) y snapshots firmados para compartir.

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `codigo.ts` | Generación y validación de códigos (`generar`, `validar`, `normalizar`, `checksumDe`, `formatear`, `esValido`) |
| `dinero.ts` | Conversión USDT/unidades mínimas, comisión, umbral (`comisionUsdt`, `aUnidadesMinimas`, `alcanzaUmbral`, `formatearUsdt`) |
| `libro.ts` | Libro de eventos: tipos `Evento`, `Saldo`, `Totales`, `reconstruir`, `totales`, `calcularDevengo`, `estadosDevengos` |
| `enlace.ts` | Construcción y lectura de enlaces de referido (`construirEnlace`, `leerEnlace`, `mensajeCompartir`) |
| `compartir.ts` | Enlaces de WhatsApp/Telegram (`enlaceWhatsApp`, `enlaceTelegram`) y `ResultadoCompartir` |
| `auditoria.ts` | Auditoría de consistencia del libro (`auditarLibro`, `Problema`, `ProblemaCodigo`) |
| `aviso.ts` | Textos de aviso y enlaces (`textoAviso`, `recortar`, `enlaceAviso`, `USUARIO_COBRO`, `LIMITE_TEXTO`) |
| `reintentos.ts` | Reintentos con backoff (`OpcionesReintento`, `esErrorTransitorio`) |
| `snapshot.ts` | Snapshot firmado de un referido (`snapshotDe`, `verificarSnapshot`, `RevisionSnapshot`) |
| `snapshot-archivo.ts` | Serialización de snapshots a texto (`PREFIJO_SNAPSHOT`, `acumuladoDe`, `leerAcumulado`) |

## Constantes y Tipos Clave

### `codigo.ts`

- `ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'` (sin I, O, L, U)
- `PREFIJO = 'KL'`, `LARGO_CUERPO = 6`
- `generar(azar)`: genera un código `KL` + 6 chars + checksum (Luhn mod 32)
- `validar(entrada)`: retorna `{ ok: true, codigo }` o `{ ok: false, motivo }`
- `esValido(entrada)`: boolean

### `dinero.ts`

- `PORCENTAJE_COMISION = 20`, `UMBRAL_USDT = 10`
- `comisionUsdt(plan)`: comisión en USDT del plan
- `aUnidadesMinimas(usdt)`: convierte USDT a unidades mínimas (BigInt)
- `alcanzaUmbral(usdt)`: si supera el umbral de pago
- `formatearUsdt(usdt)`: formato legible

### `libro.ts`

Tipos principales: `Referidor`, `Venta`, `Evento` (unión de `EventoDevengo`, `EventoVesting`, `EventoAplicado`, `EventoPago`, `EventoAnulado`, `EventoExpiracion`), `Saldo`, `Totales`, `DevengoEnLibro`.

Funciones: `saldoVacio`, `estadosDevengos`, `reconstruir`, `totales`, `anioUtc`, `diasDevengadosEnAnio`, `calcularDevengo`.

### `auditoria.ts`

- `auditarLibro({ eventos, saldos, ts })`: retorna `{ problemas: Problema[] }`
- `ProblemaCodigo`: códigos de problema detectables

### `snapshot.ts` / `snapshot-archivo.ts`

- `snapshotDe(codigo, eventos, ts)`: crea un snapshot firmado
- `verificarSnapshot(snapshot)`: verifica integridad
- `acumuladoDe(snapshot)`: acumulado de días/USDT
- `leerAcumulado(valor)`: parsea acumulado desde texto

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/shared/pago/plans.ts` | `PlanId` y `montoEsperado` para auditoría de pagos |
| `src/i18n/t.ts` | Traducciones i18n (`referidos.*`) |
| `crypto` (Web Crypto) | Firma de snapshots |

## Puntos de Integración

- **Con Auth/Entitlement**: los códigos de referido se generan para usuarios registrados; el código propio viene del entitlement (`codigoPropio`).
- **Con Pagos**: los planes (`PlanId`) determinan comisiones y montos esperados para auditoría.
- **Con Referidos UI**: `referidos.abrir()` monta el modal; `textoAviso` genera mensajes para Telegram/WhatsApp.
- **Snapshots**: se serializan con `PREFIJO_SNAPSHOT` y se verifican con `verificarSnapshot` para compartir de forma segura.
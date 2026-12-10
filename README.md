# Klinario Replay

Replay manual de mercados y diario de operaciones para Android. El replay y el
diario funcionan sin conexión y tus históricos se quedan en el móvil. La cuenta
y el estado de la suscripción se validan en el servidor; el replay y el diario
siguen funcionando sin conexión.

La app no opera sola. Tú colocas la entrada, el stop loss y el take profit, avanzas
vela a vela y el diario registra el resultado.

## Qué incluye

- **Replay barra a barra** con velocidad, avance, retroceso y salto a una barra.
- **17 temporalidades** (`1m, 3m, 5m, 10m, 15m, 30m, 45m, 1h, 2h, 3h, 4h, 6h, 8h, 12h, 1d, 1w, 1M`)
  construidas desde el archivo base, con semanas que empiezan en lunes y meses de 28 a 31 días.
- **Cualquier mercado**: forex, índices, cripto, acciones, futuros, materias primas e índices sintéticos.
  La app infiere la ficha del activo (clase, tick, multiplicador, lote mínimo, sesión y divisa).
- **Importación de CSV y `.csv.gz`**: detecta separador, formato (MT5, TradingView, Binance o genérico) y zona horaria, y avisa de huecos, duplicados y velas inválidas. Se admiten fechas epoch, ISO y `dd.mm.aaaa`.
  No se incluye ningún histórico: los datos son tuyos y se quedan en tu móvil.
- **Diario de operaciones**: operaciones abiertas con P&L en vivo, cerradas con resultado,
  capital inicial seleccionable (50 a 10.000 USD), equity, rentabilidad, aciertos, profit factor,
  R medio y mejor racha.
- **Exportación del diario a JSON**.
- **Cuenta y suscripción**: el acceso se gestiona desde el servidor; la app solo
  obedece el derecho de uso que recibe y lo cachea para funcionar sin red.

## Instalación

El APK se publica en **Releases**. En el móvil se instala desde el archivo
descargado (Android pedirá permitir la instalación desde esa fuente). **No se
distribuye por Google Play** y no usa Google Play Billing.

## Cuenta y suscripción

El modelo SaaS funciona así: la app no vende licencias offline ni guarda
archivos `.lic`. El servidor confirma el pago y emite un **entitlement**
firmado; la app lo verifica y lo cachea. No hay direcciones de wallet en el APK
ni que pegar un TXID a mano.

### Planes

| Plan | Duración | Precio |
|---|---|---|
| 1 mes | 30 días | 9,99 USDT |
| 3 meses | 90 días | 25,47 USDT |
| 6 meses | 180 días | 44,96 USDT |
| 12 meses | 365 días | 77,92 USDT |

Los precios están en USDT y se cobran a través del checkout de **ATLOS**, que no
exige KYC y cobra un 1 % de comisión al comercio. El pago se completa en el
checkout; la app no verifica pagos on-chain ni guarda direcciones de cobro.

### Sin conexión

El servidor emite un entitlement firmado con su vencimiento. La app lo guarda y
lo verifica en el dispositivo:

- Si está vigente, mantienes el acceso aunque no haya red.
- Pasado el vencimiento hay una **gracia de 24 h**: el derecho se sigue
  respetando hasta 24 horas después del `exp` firmado (decisión de
  `desdeToken` en `src/features/suscripcion/api.ts` y reevaluada en cada
  llamada a `permisosDe` en `src/shared/entitlement.ts`).
- Si vence y no hay conexión, la app pasa a **modo lectura** hasta que se renueve.
- Al recuperar conexión, refresca el estado con el servidor.

En el modelo SaaS, el acceso sin red se limita al entitlement firmado vigente:
la app no se abre por defecto ni inventa permisos.

## Privacidad

- Los históricos, el diario y los ajustes se guardan en el dispositivo.
- La app no sube tus operaciones ni tus históricos.
- Las descargas de datos de mercado (Binance, FX Absolute) y el puente MT5 son
  conexiones que tú inicias; el puente MT5 corre en `localhost`.
- La cuenta y la suscripción solo se consultan cuando el backend está
  configurado.
- No hay analítica de terceros ni publicidad.

## Desarrollo

```bash
npm install
npm run dev      # desarrollo
npm run build    # dist/
```

El APK se genera con el workflow **APK Android** (`.github/workflows/apk.yml`), que se
lanza a mano desde la pestaña Actions.

## Verificación

La suite comprueba las 17 temporalidades, los precios, el P&L y la detección de
formatos sobre datos generados (no necesita tus históricos):

```bash
npm run build
python3 -m http.server 4187 --directory dist &
python3 tools/verificar.py --url http://127.0.0.1:4187
```

Para los tests unitarios:

```bash
npm test
```

## Módulos (documentación técnica)

Cada módulo tiene su propio `README.md` con entradas, salidas, funciones principales,
dependencias e integraciones. La fuente de verdad es el código; los READMEs se
mantienen alineados con los exports reales.

| Módulo | Ruta | Descripción |
|---|---|---|
| app | `src/app/` | Contratos (`ports.ts`), bus de eventos (`bus.ts`, `events.ts`), estado y orquestador raíz |
| chart | `src/features/chart/` | Gráfico (Lightweight Charts), velas, órdenes, replay, captura |
| journal | `src/features/journal/` | Diario de operaciones, P&L, estadísticas, coach de journal |
| dock | `src/features/dock/` | Panel de operaciones (entrada/stop/TP, riesgo, lote, captura) |
| script | `src/features/script/` + `src/script/` | Simulador de reglas sobre velas, parser, indicadores |
| shell | `src/features/shell/` | Shell de la app, vistas, toasts, progreso |
| library | `src/features/library/` | Biblioteca de datasets guardados |
| sources | `src/features/sources/` | Importación de CSV, descargas, puente MT5 |
| auth | `src/auth/` | Argon2, biometría, login, registro, sesión, servidor, recuperación, almacenamiento |
| auth (feature) | `src/features/auth/` | Registro/login, contraseña, sesión (UI y gates) |
| entitlement | `src/shared/entitlement.ts` + `src/features/suscripcion/` | Derecho de uso, permisos, refresco con el servidor |
| suscripcion | `src/features/suscripcion/` | Entitlement SaaS, permisos vigentes, refresco de derecho |
| i18n | `src/i18n/` | 8 idiomas (es, en, pt, zh, ja, ko, de, fr), claves, traducciones |
| referidos | `src/referidos/` | Códigos de referido, devengo, vesting, snapshots |
| brand | `src/brand/` | Identidad visual, hero 3D, escena de marca |
| identidad | `src/identidad/` | Atestación de dispositivo (strongbox/TEE), panel |
| platform | `src/platform/` | Adaptador de plataforma (storage seguro, biometría) |
| pwa | `src/pwa/` | Service worker, actualización, recuperación de chunks |
| coach | `src/coach/` | Coach de operaciones (análisis, estado, captura) |
| shared | `src/shared/` | P&L, temporalidades, calidad CSV, entitlements, escape HTML, pago (legacy) |
| data | `src/data/` | CSV, IndexedDB, instrumentos, agregación, acciones corporativas |

## Estado del proyecto

El replay, el diario y la importación están completos. El backend vive en
`klinario-saas/` y está en **fase 3**: Worker con salud, planes, cuenta de
dispositivo, sesiones rotativas, entitlement firmado con Ed25519, checkout de
ATLOS y webhook idempotente. Passkeys y el cron de reconciliación todavía no
están desplegados. Hasta que se configure
`VITE_KLINARIO_API`, el APK funciona con el almacenamiento local y no consulta
un servidor. La arquitectura completa está en `docs/proyectid/`.

## Aviso

Los resultados son **simulados** y se calculan con datos históricos aportados por el
usuario. No son asesoramiento financiero ni garantizan resultados futuros. Operar en
mercados reales implica riesgo de pérdida.

© Todos los derechos reservados.

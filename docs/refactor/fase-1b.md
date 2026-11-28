# Fase 1b — XSS y CSP

> Cerrada el **28 de noviembre de 2026** sobre `refactor/orchestrators`
> (base `41aad5e`). Gate del plan: payload inerte en los cuatro sitios, CSP
> aplicada y E2E verde.

## Qué se hizo

| Cambio | Archivo |
|---|---|
| Helper puro `escapeHtml` / `escapeAttr` | `src/shared/html.ts` |
| Escape de cada sumidero con dato externo | `src/main.ts` |
| CSP en `meta` con el inventario de orígenes | `index.html` |
| Guarda estática de los sumideros | `tests/xss-guard.test.ts` |
| Payload real en biblioteca, cabecera, diario, licencia y cmdk | `tools/verificar.py` (§8) |
| Comprobación de `securitypolicyviolation` | `tools/verificar.py` |

## Qué se escapa y qué no

Se escapa **todo valor que no controla el código**: símbolo derivado del nombre del
archivo, etiqueta y símbolo que devuelve una fuente remota (Binance, FXAbsolute), campos
del puente MT5 (URL, servidor, login, contraseña), moneda, fuente, zona horaria, licencia
del dataset y motivo de cierre.

Las cadenas de `t()` se consideran de confianza, pero lo que se interpola **dentro** de
ellas (un símbolo, por ejemplo) sí se escapa. `license/ui.ts` no necesita cambios: todos
sus datos dinámicos van por `textContent`. `i18n/t.ts` solo inyecta HTML propio en
`[data-i18n-html]` (títulos con `<br />`).

`tests/xss-guard.test.ts` fija cada sumidero por su fragmento crudo y su fragmento
escapado: si una plantilla vuelve a interpolar un dato sin escapar, el test falla sin
depender del E2E.

## Inventario de orígenes (CSP)

| Directiva | Valor | Motivo |
|---|---|---|
| `default-src` | `'self'` | Todo lo demás es local |
| `script-src` | `'self'` | Sin `unsafe-inline` ni `unsafe-eval` |
| `style-src` | `'self' 'unsafe-inline'` | Atributos `style` del diario y estilos de Vite en dev |
| `img-src` | `'self' data: blob:` | Iconos, póster del hero y canvas exportado |
| `font-src` | `'self' data:` | Fuentes del gráfico |
| `media-src` | `'self' blob:` | Audio/vídeo de widgets del gráfico |
| `worker-src` | `'self' blob:` | Worker de parseo y workers del gráfico |
| `connect-src` | `'self'`, `localhost`/`127.0.0.1` (http y ws), `api.trongrid.io`, `bsc-dataseed.bnbchain.org`, `data-api.binance.vision`, `data.binance.vision`, `fxabsolute.com` | Datos, licencias y puente MT5 local |
| `base-uri`, `object-src`, `form-action`, `manifest-src` | `'self'` / `'none'` | Cierre de vectores de inyección |

`frame-ancestors` no se puede declarar en `meta`; cuando se sirva con cabeceras propias
hay que añadirla allí.

## Verificación

| Comprobación | Resultado |
|---|---|
| `npm run check` | EXIT 0 · 615 tests (53 archivos) |
| Cobertura | 93,84 % líneas · 86,39 % ramas · 93,83 % funciones · 96,74 % sentencias |
| Build | 15,57 s |
| `tools/verificar.py` | EXIT 0 · 0 fallos · 0 errores de consola |
| Violaciones CSP | 0 |
| Payload `<IMG SRC=X ONERROR=ALERT(1)>` | Texto literal en biblioteca, cabecera, diario y buscador; 0 elementos `img` inyectados |

## Hallazgo al cerrar los huecos de 1a

Un registro de licencia corrupto **no** se interpreta como licencia: `cargarRegistro`
descarta el derecho ilegible y la app vuelve a la prueba de 7 días, igual que si se
borrara el almacenamiento local. Se documenta en `tests/license-store.test.ts` como
comportamiento esperado, no como fail-closed: el registro es la única fuente local del
inicio de prueba y no hay servidor que lo contradiga. El fail-closed real es el de
`permisosDe(null)` cuando la lectura falla.

## Pendiente

- Fase 2: núcleo de orquestación (`state`, `bus`, `dom`, `events`, `ports`,
  `orchestrator`, `main.ts` → `createApp()`).
- Al mover slices, mantener `escapeHtml` en cada sumidero que cambie de archivo; la
  guarda estática tendrá que apuntar al nuevo dueño del HTML.

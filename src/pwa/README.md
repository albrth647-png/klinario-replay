# Módulo PWA (Progressive Web App)

## Descripción General

El **módulo PWA** gestiona la actualización de la aplicación, la recuperación de chunks fallidos y el registro del service worker. Coordina la experiencia de "instalar la app" y maneja las transiciones entre vista web y actualizada.

## Funciones Principales

### `puedeRecargarPorVersion(versionActual: string, versionGuardada: string): boolean`

Decide si se debe recargar la página por cambio de versión. Compara la versión actual con la guardada y retorna `true` si son distintas.

### `crearManejadorPreloadError(onError: () => void): (event: Event) => void`

Crea un manejador de errores de preload (cuando un chunk falla al cargar). Útil para detectar chunks obsoletos tras una actualización.

### `registrarRecuperacionDeChunks(): void`

Registra la recuperación automática de chunks fallidos. Se llama al arrancar la app (desde `shell.iniciar()`).

### `registrarServiceWorker(ui: UiActualizacion): (() => void) | undefined`

Registra el service worker en producción. Recibe un objeto `UiActualizacion` con callbacks `mostrar` y `ocupado` para mostrar el banner de actualización. Retorna una función para solicitar la actualización, o `undefined` si no hay SW disponible.

```typescript
export type UiActualizacion = {
  mostrar: () => void;
  ocupado: () => void;
};
```

## Integración con el Arranque

El módulo PWA interactúa con:

- **`src/shell/index.ts`** — `shell.iniciar()` llama a `registrarRecuperacionDeChunks()` y, en producción, a `registrarServiceWorker({ mostrar, ocupado })`
- **`src/app/ports.ts`** — `ShellApi` para `toast`, `progreso`
- **`src/i18n/t.ts`** — traducciones i18n (`pwa.*`, `update.*`)
- **`localStorage / IndexedDB`** — persistencia de versión y estado

## Flujo de Arranque Típico

1. **App carga** → `shell.iniciar()` se ejecuta
2. **PWA check** → `registrarRecuperacionDeChunks()` registra recuperación de chunks
3. **Si es producción** → `registrarServiceWorker({ mostrar, ocupado })` registra el SW
4. **Si hay actualización** → el callback `mostrar` muestra el banner
5. **Usuario acepta** → se llama a la función retornada por `registrarServiceWorker` para solicitar la actualización
6. **App se reinicia** con la nueva versión

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/shell/` | Punto de entrada `iniciar()`, que llama a las funciones PWA |
| `src/app/ports.ts` | `ShellApi` type |
| `src/i18n/t.ts` | Traducciones i18n (`pwa.*`, `update.*`) |
| `serviceWorker` APIs | APIs nativas del navegador |

## Límites y Conoces

- **Solo en producción**: `registrarServiceWorker` solo se llama si `import.meta.env.PROD`
- **Sin datos sintéticos**: si no hay SW disponible, se retorna `undefined` y no se muestra banner
- **La recuperación de chunks es automática**: `registrarRecuperacionDeChunks` se llama siempre al arrancar
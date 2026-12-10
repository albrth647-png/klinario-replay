# Módulo Auth (Autenticación y Gates)

## Descripción General

El **módulo auth** maneja la autenticación de usuarios, los gates de permisos y la gestión de sesiones. Opera bajo un modelo **fail-closed**: cuando el `derecho` es `null` (lectura), las features pagas se ocultan. El auth emite eventos `entitlement:changed` que todas las features suscriben para mostrar/ocultar sus UIs. Además, maneja login, registro y cierre de sesión.

## Entradas (Inputs)

| Tipo | Descripción |
|------|-------------|
| `password: string` | Contraseña para login o registro |
| `jwt | null` | Token JWT después de login exitoso |
| `Entitlement` | Derecho de uso vigente (permisos, código propio) |
| ` Entitlement | null` | Significa modo lectura (fail-closed) |

## Salidas (Outputs)

| Tipo | Descripción |
|------|-------------|
| `Entitlement` | `{ derecho: boolean, codigoPropio: string, ... }` |
| `Permisos` | `{ replay: boolean, descargar: boolean, exportar: boolean, coachVisible: boolean, lectura: boolean }` |
| `EntitlementApi` | Superficie: `montar`, `permisos`, `derecho`, `estado`, `refrescar` |
| `AuthApi` | Superficie: `montar`, `estaRegistrado`, `login`, `registrar`, `cerrarSesion`, `usuarioActual` |

## Funciones/Clases Principales

### `Permisos` type (ports.ts)

```typescript
export type Permisos = {
  replay: boolean;
  descargar: boolean;
  exportar: boolean;
  coachVisible: boolean;
  lectura: boolean;
};
```

### `Entitlement` type (ports.ts)

```typescript
export type Entitlement = {
  estado: EstadoDerecho;  // 'prueba' | 'licencia' | 'lectura'
  expiresAt: number;      // Vencimiento en segundos Unix
  diasRestantes: number;
  puedeReplay: boolean;
  puedeDescargar: boolean;
  puedeExportar: boolean;
  puedeImportar: boolean;
  coachVisible: boolean;
  codigoPropio?: string;  // Código propio del usuario (opcional)
};
```

### `entitlement.permisos(): Permisos` (EntitlementApi)

Obtiene los permisos vigentes:

```typescript
// Ejemplo de retorno:
// { replay: true, descargar: true, exportar: true, coachVisible: true, lectura: false }
```

### `entitlement.derecho(): Entitlement | null` (EntitlementApi)

Obtiene el derecho completo. Retorna `null` modo lectura (fail-closed).

### `entitlement.estado(): Promise<Entitlement>` (EntitlementApi)

Obtiene el derecho de forma asíncrona (puede hacer request remoto).

### `entitlement.refrescar(): Promise<void>` (EntitlementApi)

**Refuerza el derecho:** vuelve a leer el derecho, repinta los gates y emite `entitlement:changed`.

**Flujo:**
1. Vuelve a leer el derecho (puede ser remoto HTTP a `https://klinario-saas.yurislay9.workers.dev`)
2. Actualiza `EstadoApp.derecho` en el store
3. Emite `bus.emit('entitlement:changed', ...)` 
4. Todas las features que escuchan este evento actualizan su UI:
   - `dock`: muestra/oculta botones
   - `journal`: habilita/deshabilita exportar
   - `coach`: muestra/oculta panel
   - `chart`: reconfigura pips y licencias

### `auth.estaRegistrado(): Promise<boolean>` (AuthApi)

Verifica si hay usuario registrado (tiene credenciales guardadas).

### `auth.login(pwd: string): Promise<boolean>` (AuthApi)

Intenta iniciar sesión con la contraseña:

```typescript
// Intenta leer credenciales guardadas,
// validar contra endpoint remoto,
// y guardar el estado si es exitoso.
```

### `auth.registrar(pwd: string): Promise<{ exito: boolean; frase: string }>` (AuthApi)

Intenta registrar un nuevo usuario:

```typescript
// Retorna { exito: boolean, frase: 'mensaje al usuario' }
// Si el usuario ya existe, exito=false y frase indica el error
```

### `auth.cerrarSesion(): void` (AuthApi)

Cierra sesión: borra credenciales, sets `derecho = null` y emite `entitlement:changed`.

### `auth.usuarioActual(): string | null` (AuthApi)

Retorna el nombre de usuario actual o `null` si no hay sesión activa.

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/app/ports.ts` | `EntitlementApi`, `AuthApi` types y `Entitlement`, `Permisos` types |
| `src/app/bus.ts` | Emisión de `entitlement:changed` y `active:changed` events |
| `src/shared/entitlement.ts` | Lógica de cálculo de permisos desde el derecho crudo |
| `src/i18n/t.ts` | Traducciones i18n (`auth.*`, `lectura.*`) |
| `https://klinario-saas.yurislay9.workers.dev` | Endpoint remoto de entitlement (puede devolver 429 en pruebas repetidas) |
| `localStorage` | Persistencia de credenciales de sesión |

## Puntos de Integración

- **Event `entitlement:changed`**: Es el evento principal. Todas las features lo escuchan:
  - `dock/montar()` → muestra/oculta botones de Replay/Coach/Script
  - `journal/montar()` → habilita/deshabilita botón de exportar
  - `coach/renderCoach()` → muestra/oculta panel
  - `chart/conectarCaptura()` → instala/quita pips y etiquetas (C4a)
  - `script/montar()` → muestra/oculta panel
- **Event `active:changed`**: Cuando cambia el símbolo activo:
  - `dock/sincronizar()` → actualiza visibilidad
  - `journal/` → recalcula coach y estadísticas
- **Persistencia en localStorage**: Token, username y configuraciones de sesión se guardan aquí
- **Fail-closed**: Si `derecho === null`, todas las features pagas se ocultan automáticamente
- **Refresco automático**: El `entitlement.refrescar()` puede ser llamado por timeout o manualmente para actualizar permisos

## Ejemplos de Uso

### Suscribirse a cambios de permisos:

```typescript
// En cualquier feature, dentro de montar():
ctx.bus.on('entitlement:changed', () => {
  const permisos = ctx.entitlement.permisos();
  
  // Mostrar/ocultar Replay button
  if (permisos.replay) {
    // Mostrar botón Replay en la barra
  } else {
    // Ocultar botón Replay
  }
  
  // Habilitar/deshabilitar panel Coach
  if (permisos.coachVisible) {
    // Mostrar panel Coach
  } else {
    // Ocultar panel Coach
  }
  
  // Habilitar/deshabilitar Exportar
  if (permisos.exportar) {
    // Habilitar botón Exportar en journal
  }
});
```

### Manejo de login/logout:

```typescript
// En el composition root o login screen:
import { authApi } from './app/ports'; // o el contexto correcto

// Login:
const loggedIn = await authApi.login('miContraseña123');
if (loggedIn) {
  // Sesión iniciada, features pagas ahora están disponibles
} else {
  // Login fallido - mostrar error al usuario
}

// Verificar estado:
const registrado = await authApi.estaRegistrado();
if (registrado) {
  // Usuario tiene sesión activa
} else {
  // Mostrar pantalla de login
}

// Logout:
authApi.cerrarSesion();
// Todos los gates se cierran, modo lectura activado
```

### Refrescar permisos manualmente:

```typescript
// Después de un tiempo o cuando el usuario recarga la página:
await entitlementApi.refrescar();
// Esto disparará entitlement:changed y todas las features se actualizarán
```

### Flujo completo: Login → Features activas → Logout → Features ocultas

1. **Usuario entra credenciales** → `auth.login(pwd)`
2. **Endpoint remoto valida** → si es correcto, guarda `derecho` y `permisos` en store
3. **Emite `entitlement:changed`** → todas las features reaccionan
4. **Features pagas se hacen visibles** (dock, journal coach, etc.)
5. **Usuario hace logout** → `auth.cerrarSesion()`
6. **Borra credenciales** → `derecho = null`
7. **Emite `entitlement:changed`** → features pagas se ocultan automáticamente (fail-closed)

## Límites y Conoces

- **Modelo fail-closed**: `derecho === null` significa modo lectura. Todas las features pagas se ocultan. Es intencional: si falla la conexión al servicio de licencias, es mejor ocultar features que mostrarlas sin permiso.
- **Endpoint remoto puede devolver 429**: El servicio `https://klinario-saas.yurislay9.workers.dev` puede saturar con pruebas automatizadas repetidas. En ese caso, el sistema cae back a modo lectura (derecho = null).
- **La sesión persiste en localStorage**: Si el usuario cierra la pestaña y vuelve, la sesión puede recuperarse si las credenciales están guardadas.
- **`refrescar()` es asíncrono y puede tardar**: Si el endpoint remoto es lento, el `refrescar` puede bloquear brevemente. El UI debe manejar estados de carga.
- **Los permisos son extensibles**: El tipo `Permisos` tiene `[key: string]: boolean`, lo que permite añadir nuevos permisos en el futuro sin romper el schema.
- **El auth no maneja contraseñas complejas**: Solo valida contra el endpoint remoto o credenciales guardadas localmente. No tiene políticas de fuerza de contraseña.
- **No hay flujo de "remember me" explícito**: La persistencia es implícita mediante localStorage. No hay checkbox UI específico para esto.
- **`usuarioActual()` puede ser llamado antes de que el auth esté montado**: Como `Dep = () => AppCtx`, el auth se lee en tiempo de ejecución, no se fotografía al montar.

## Relación con otros módulos

```
auth/Entitlement ───┬─────► dashboard/gates (dock, journal, coach, chart, script)
                    │
                    ├───► Emite 'entitlement:changed'
                    │
                    └──► Persiste en store + localStorage
```

Cada feature suscribe `bus.on('entitlement:changed')` y reacciona mostrando u ocultando su UI basándose en `permisos.replay`, `permisos.coachVisible`, `permisos.exportar`, etc.

## Convenios

- **Siempre emitir `entitlement:changed`** después de cualquier cambio en el derecho o permisos
- **Nunca asumir que los permisos permanecen estáticos**: Siempre leer en tiempo de ejecución via `ctx.entitlement.permisos()`
- **Modo lectura por defecto**: Si no se puede verificar el derecho (error, 429, sin red), operar en modo conservativo (ocultar features pagas)
- **El auth es la fuente única de verdad** sobre quién tiene permiso para qué, pero sus lecturas son asíncronas y pueden ser `null`
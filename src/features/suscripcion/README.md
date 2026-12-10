# Módulo Suscripcion (Entitlement SaaS)

## Descripción General

El módulo **suscripcion** implementa el derecho de uso (entitlement) en el modelo SaaS. Gestiona la lectura del entitlement desde el servidor, los permisos efectivos, el refresco de derecho y la API de entitlement que consume el resto de la app. Opera bajo modelo **fail-closed**: sin derecho legible, todo lo premium queda cerrado.

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `api.ts` | Lectura del entitlement desde el servidor (`leerEntitlement`) |
| `model.ts` | Permisos vigentes (`permisosVigentes`), derecho vigente (`derechoVigente`), lectura de estado (`leerEstado`), refresco (`refrescarDerecho`) |
| `orchestrator.ts` | Factory del módulo (`crearSuscripcion`) que retorna `EntitlementApi`; su `montar()` instala el refresco periódico (6 h, primer plano y `online`) |
| `index.ts` | Re-exports de la superficie pública |

## Exports Principales

```typescript
// index.ts
export { crearSuscripcion } from './orchestrator';
export { permisosVigentes, refrescarDerecho } from './model';

// orchestrator.ts
export function crearSuscripcion(ctx: Dep): EntitlementApi;

// model.ts
export function permisosVigentes(ctx: Dep): Permisos;
export function derechoVigente(ctx: Dep): Entitlement | null;
export async function leerEstado(): Promise<Entitlement>;
export async function refrescarDerecho(ctx: Dep): Promise<void>;

// api.ts
export async function leerEntitlement(): Promise<Entitlement>;
```

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/shared/entitlement.ts` | Tipos `Entitlement`, `Permisos`, `permisosDe`, `entitlementActivo` |
| `src/app/ports.ts` | Tipo `EntitlementApi`, `Dep`, `AppCtx` |
| `src/features/auth/` | Auth flow y sesión |

## Puntos de Integración

- **Con Auth**: el entitlement depende del estado de auth (login/registro)
- **Con Shell**: emite `entitlement:changed` que la shell y otras features consumen
- **Con Dock/Journal/Chart/Coach/Script**: estas features consultan `permisos()` para mostrar/ocultar UI

## Límites y Conoces

- **Fail-closed**: `derecho === null` significa modo lectura (ocultar features pagas)
- **El servidor puede devolver 429**: en ese caso, cae a modo lectura
- **Los permisos se leen en tiempo de ejecución**: nunca se fotografían al montar
- **El refresco es asíncrono**: puede tardar si el endpoint es lento
- **B2 (decidido)**: «descargar datos» es el permiso único, ligado a la feature `export` del Worker; no se separa `download`
- **B3 (decidido)**: primer arranque con red (Gmail + código); sin red inicial, lectura hasta registrarse
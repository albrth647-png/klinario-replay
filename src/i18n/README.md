# Módulo i18n (Internacionalización)

## Descripción General

El módulo **i18n** provee el sistema de traducciones de la aplicación. Soporta 8 idiomas (español, inglés, portugués, chino, japonés, coreano, alemán, francés) con claves tipadas y funciones de traducción. Las cadenas traducidas se consideran de confianza (no se escapan en HTML).

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `claves.ts` | Definición de claves i18n tipadas (`Clave`, `Idioma`, `IDIOMAS`) |
| `es.ts` | Traducciones en español (idioma base, define las claves) |
| `en.ts` | Traducciones en inglés |
| `t.ts` | Función de traducción `t(clave, params?)`, re-exports de `IDIOMAS`, `LOCALE`, etc. |
| `parciales/` | Traducciones parciales para idiomas secundarios (de, fr, ja, ko, pt, zh) |

## Exports Principales

```typescript
// claves.ts
export type Clave = keyof typeof es;
export const IDIOMAS = ['es', 'en', 'pt', 'zh', 'ja', 'ko', 'de', 'fr'] as const;
export type Idioma = (typeof IDIOMAS)[number];

// t.ts
export function t(clave: Clave, params?: Params): string;
export { IDIOMAS, LOCALE, NOMBRE_IDIOMA, esIdioma, type Clave, type Idioma } from './claves.ts';
```

## Idiomas Soportados

| Código | Idioma | Estado |
|--------|--------|--------|
| `es` | Español | Completo (base) |
| `en` | Inglés | Completo |
| `pt` | Portugués | Parcial (`parciales/pt.ts`) |
| `zh` | Chino | Parcial (`parciales/zh.ts`) |
| `ja` | Japonés | Parcial (`parciales/ja.ts`) |
| `ko` | Coreano | Parcial (`parciales/ko.ts`) |
| `de` | Alemán | Parcial (`parciales/de.ts`) |
| `fr` | Francés | Parcial (`parciales/fr.ts`) |

## Dependencias Clave

| Módulo | ¿Por qué se usa? |
|--------|------------------|
| `src/shared/html.ts` | Las cadenas traducidas con `t()` se consideran de confianza y no se escapan |

## Puntos de Integración

- **Usado por todos los módulos**: cualquier módulo puede importar `t` para traducir cadenas
- **Las claves se definen en `es.ts`** y se tipan automáticamente vía `keyof typeof es`
- **Los idiomas parciales** en `parciales/` extienden el español con traducciones parciales

## Límites y Conoces

- **Las claves son tipadas**: `t()` solo acepta claves válidas definidas en `es.ts`
- **Las cadenas traducidas no se escapan**: se consideran de confianza (no datos de usuario)
- **Los idiomas parciales** pueden tener claves faltantes (fallback a español)
- **No hay carga dinámica de idiomas**: todos se incluyen en el bundle
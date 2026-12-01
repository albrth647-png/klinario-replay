---
name: klinario-i18n
description: Sistema de idiomas de Klinario Replay (8 idiomas, español como fuente de claves). Úsala al añadir texto de interfaz, una clave nueva, un idioma parcial o al tocar t()/tn() y los tests de i18n.
license: Propietario (Klinario Replay)
metadata:
  proyecto: klinario-replay
  idiomas: es, en, pt, zh, ja, ko, de, fr
---

# Idiomas de Klinario Replay

## Estructura

- `src/i18n/es.ts` es la **fuente de claves**. `Clave = keyof typeof es` en `src/i18n/claves.ts`, así que añadir una clave ahí la añade al tipo automáticamente.
- `src/i18n/en.ts` está completo (segundo idioma de referencia).
- `src/i18n/parciales/` contiene `pt, zh, ja, ko, de, fr`, que pueden estar incompletos y caen al español.
- `src/i18n/t.ts` expone `t()`, `tn()`, `fecha()`, `fechaCorta()`, `num()`, `cambiarIdioma()`, `idiomaDeNavegador()`, `cobertura()`, `traducirDocumento()`, `aplicarAlDocumento()`.
- `IDIOMAS = ['es','en','pt','zh','ja','ko','de','fr']` y su orden es el del selector. `NOMBRE_IDIOMA` va **en su propio idioma** y no se traduce nunca.

## Reglas

- Texto de interfaz nuevo → clave en `es.ts` y traducción en `en.ts`. Los parciales se actualizan si se puede, sin inventar terminología.
- Nunca dejes una clave vacía ni dos claves con el mismo texto en español: `tests/i18n.test.ts` falla con claves vacías o valores duplicados.
- No traduzcas nombres de producto, símbolos de mercado ni unidades (`USD`, `M5`, `USDT`).
- El idioma es **estado de módulo**: cualquier test que lo cambie debe restaurarlo (el `afterEach` de `tests/i18n.test.ts` vuelve a `es`).
- `?lang=` en la URL y el idioma del navegador se respetan vía `idiomaDeNavegador()`/`iniciarIdioma()`.

## Verificación

```bash
npx vitest run tests/i18n.test.ts
npx tsc --noEmit
```

Si añades una clave y el tipo no se actualiza, el problema está en `claves.ts` (debe derivar de `es.ts`), no en el diccionario.

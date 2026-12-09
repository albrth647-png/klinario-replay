# Módulo Brand (Identidad Visual)

## Descripción General

El **módulo brand** maneja los activos de identidad visual y elementos de marca utilizados en la aplicación. Actualmente incluye la generación de héroes 3D y la escena de marca. Estos componentes son parte de la presentación visual y no contienen lógica de negocio central.

## Estructura

### `hero3d.ts`

- `iniciarHero3D(): void` — inicializa el hero 3D en el arranque de la app (llamado desde `shell.iniciar()`).

### `scene.ts`

Escena 3D de marca (velas, partículas, proyección). Exports:
- `Vela`, `Proyeccion`, `Particula` — interfaces
- `proyectar(...)`, `crearVelas(cantidad, semilla)`, `crearParticulas(cantidad, semilla)`, `suavizar(t)`

## Integración

- Ambos módulos se importan y usan en la configuración visual de la aplicación
- No tienen dependencias funcionales críticas con el resto del código
- Forman parte de la capa de presentación/UI

## Puntos de Integración

- Importados en la configuración principal de la aplicación
- Pueden ser reemplazados o personalizados sin afectar la lógica central
- Usados en rutas o vistas donde se requiere display de marca
# Módulo Identidad (Autenticación y Perfil)

## Descripción General

El **módulo identidad** gestiona la autenticación de usuarios a nivel básico y la gestión de perfil. Contiene funcionalidades para la estación (atestación) y el panel de perfil de usuario. Estos módulos son la base sobre la cual se construye el sistema de auth más completo en `src/features/auth/`.

## Sub-módulos

### `atestacion.ts`

Atestación de dispositivo (strongbox/TEE):
- `NivelAtestacion = 'strongbox' | 'tee'`
- `hayAtestacion(): boolean`
- `atestiguar(challenge): Promise<ResultadoAtestacion | null>`
- `firmar(datos): Promise<ResultadoFirma | null>`
- `datosDelDispositivo(): Promise<DatosDispositivo | null>`

### `panel.ts`

Panel de verificación de identidad:
- `URL_PANEL_POR_DEFECTO = 'http://127.0.0.1:8790'`
- `CLAVE_IDENTIDAD = 'identidadAtestada'`, `DIAS_REATESTIGUACION = 30`
- `leerIdentidad(): Promise<IdentidadLocal | null>`
- `necesitaReatestiguar(ssaidActual?): Promise<boolean>`
- `verificarConPanel(...)`

## Integración

- Estos módulos son consumidos por `src/features/auth/` para el flujo de autenticación completo
- `atestacion.ts` provee la lógica base de verificación
- `panel.ts` provee la UI para que el usuario vea y gestione su perfil
- Ambos son capa inferior a la API completa en `auth/`

## Dependencias

- Usan tipos y interfaces de `src/app/ports.ts` para el contexto
- Se integran con `src/shared/entitlement.ts` para permisos
- Emiten eventos al bus global cuando hay cambios de estado

## Casos de Uso Típicos

1. **Onboarding:** El usuario completa su estación de verificación
2. **Perfil:** El usuario consulta o edita sus datos de cuenta
3. **Configuración:** El usuario ajusta preferencias de la aplicación
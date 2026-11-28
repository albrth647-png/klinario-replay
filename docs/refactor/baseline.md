# Baseline del refactor — Fase 0

> Medido el **28 de noviembre de 2026** sobre `refactor/orchestrators` en
> `a85b575`, con el tag `pre-refactor` apuntando a ese commit.
> Árbol limpio antes y después de medir.

## Entorno

| Dato | Valor |
|---|---|
| Node | v22.22.3 |
| npm | 10.9.8 |
| Python | 3.13.5 (Playwright de Python) |
| Sistema | Linux 6.17.0 aarch64 |
| Navegador E2E | Chromium de Playwright, viewport móvil 390×844 |
| URL de preview | `http://127.0.0.1:4187` |

## Congelación del árbol

El trabajo que estaba sin commitear se separó en cinco commits antes de medir:

| Commit | Contenido |
|---|---|
| `fc5ee80` | Coach determinista C0–C3, captura de dibujos y store `drawings` (db v4) |
| `3cf3ed6` | Pagos on-chain con cancelación y aviso de cambio de licencia |
| `1dcba07` | Service worker versionado y precache del build |
| `5051543` | Plan del refactor y READMEs por departamento |
| `a85b575` | E2E independiente del idioma del chart (`data-act`) |

Los dos bloqueos que impedían el baseline (`bep20.ts` y el test de
`license-chain`) quedaron resueltos por la otra sesión antes del congelado:
`tsc --noEmit` sale limpio y `license-chain` pasa 33/33.

## Métricas

| Métrica | Valor |
|---|---|
| `src/main.ts` | **1.976 líneas** |
| Archivos TypeScript en `src/` | 73 |
| Archivos de test | 48 |
| Tests | **569 / 569 en verde** |
| Cobertura — sentencias | **93,78 %** |
| Cobertura — ramas | **86,24 %** |
| Cobertura — funciones | **93,65 %** |
| Cobertura — líneas | **96,75 %** |
| Umbral del proyecto | 85 % en las cuatro métricas |
| `npm run check` | **EXIT 0 · 92 s** |
| `vite build` | 12,45 s |
| Vitest | 41,81 s |
| `dist/` | **2,6 MB** · 18 assets |
| Bundle principal | `index-wwRbaVp1.js` · 2.077,76 kB (582,79 kB gzip) |
| E2E `verificar.py` | **EXIT 0 · 26 s · 0 comprobaciones fallidas · 0 errores de consola** |

### Exclusiones de cobertura vigentes

`src/main.ts`, `src/license/ui.ts`, `src/brand/hero3d.ts`, `src/data/parse.worker.ts`
y los adaptadores de red (`binance`, `binance-zip`, `fxabsolute`, `fxabsolute-source`,
`mt5`). La lógica que consumen sí está cubierta. Es la línea base que la Fase 5 debe
reducir, no ampliar.

## E2E: qué cubre hoy

La suite `tools/verificar.py` importa sus propios CSV deterministas y comprueba:

1. Importación: 40.320 velas M1 y símbolo.
2. Las 17 temporalidades con su conteo exacto.
3. Máximo y mínimo global de la serie.
4. Una operación a coste cero con su P&L.
5. Reimportación MT5: formato, zona, duplicados, huecos y velas inválidas.
6. Fechas con offset (`+02:00` → UTC).
7. Diálogo de descarga, fuentes, aviso de licencia, progreso y búsqueda.

La única corrección necesaria fue el selector del botón de avance: el widget del
chart rotula sus controles en inglés y el test buscaba el `aria-label` en español.
Ahora usa `button[data-act="stepForward"]`, que es el mismo botón sin depender del
idioma. No cambia el comportamiento de la app.

## Decisiones confirmadas en el gate

- **6 slices**: Journal → Chart → Library → Sources → Shell → License.
- **8 departamentos** documentados: `app`, `shared` y las 6 features.
- **Eventos**: `dataset:changed`, `active:changed`, `instrument:changed` y `data:cleared`;
  no un cajón único.
- **Fail-closed** en licencia, con reintento y modo lectura visible.
- **Entorno de test**: `node` + Playwright de Python; **sin** Vitest Browser Mode.
- **Fronteras**: dependency-cruiser; sin añadir ESLint.
- **`__fxr`** se mantiene y se activará con `?e2e=1` en la Fase 1a.
- **CSP** en fase propia (1b), con inventario de orígenes.

## Cómo reproducirlo

```bash
cd klinario-replay
npm run check
npm run preview -- --host 127.0.0.1 --port 4187 &
python3 tools/verificar.py --url http://127.0.0.1:4187
```

## Limitaciones de la medición

- Los tiempos son de una sola ejecución en esta máquina; sirven de orden de magnitud,
  no de benchmark.
- El E2E usa un perfil temporal nuevo por ejecución: no arrastra IndexedDB ni licencia.
- `dist/` se regeneró durante el `check`; el tamaño incluye los assets del build actual.
- La cobertura global está inflada por las exclusiones de arriba; la Fase 5 debe medir
  el núcleo nuevo con sus propios globs.

## Estado del gate

**Fase 0 completada.** Rama `refactor/orchestrators`, tag `pre-refactor`, árbol limpio,
`check` y E2E verdes, métricas registradas. Se puede empezar la Fase 1a.

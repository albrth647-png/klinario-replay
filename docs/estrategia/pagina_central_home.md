# Página central (Home) de Klinario Replay

> Documento de diseño e implementación. No modifica el motor de replay ni el framework.
> Todo el texto que vea el usuario final debe ser en español normal, sin jerga técnica.

## 1. Objetivo

Dar a Klinario Replay una **pantalla de inicio** que agrupe, de forma clara y humana, todo lo que hoy está disperso en paneles flotantes: gráfico, diario, biblioteca, descargas, licencia y ajustes. La app sigue siendo 100 % local, móvil-first y PWA.

## 2. Lo que existe hoy (verificado)

- `src/main.ts` arranca directamente en el gráfico; los demás módulos se abren como diálogos (`#ops`, `#lib`, `#download`, wizard MT5, modal de licencia).
- `src/app/journal.ts` contiene la lógica del diario (estadísticas, formato).
- No hay router, ni pantalla de inicio, ni navegación inferior persistente.
- Confirmado por lectura de `index.html` y `src/main.ts`: no existe ninguna «home».

## 3. Principios de legibilidad humana (obligatorios)

1. **Sin código en la vista.** Ningún texto visible puede contener nombres técnicos (rutas, hashes, identificadores, siglas internas). Todo se dice con palabras normales.
2. **Botones dicen lo que hacen.** «Guardar», «Cerrar», «Borrar todo», «Volver». Nunca «Submit», «OK» ni abreviaturas.
3. **Estados en frases.** Ej.: «Modo lectura: puedes ver, no puedes hacer replay ni descargar.» en vez de códigos o banderas.
4. **Pantalla completa en móvil.** Cada sección ocupa toda la pantalla; nada de diálogos superpuestos en teléfono.
5. **Contraste y tamaño.** Texto mínimo 16 px en móvil, botones mínimo 44 × 44 px, contraste AA.
6. **Sin términos de programación** en mensajes de error o ayuda.

## 4. Hallazgos de la investigación (búsquedas profundas)

Proyectos y patrones revisados para inspirar la solución (todos open source o de referencia pública):

| Proyecto / patrón | Qué se toma |
|---|---|
| Trading-Tracker | Dashboard con tarjetas de estado y métricas rápidas |
| OpenTerminal | Shell de app con paneles intercambiables |
| Operator's Cockpit | Vista de operador con estado en vivo |
| PureDashboard | Tarjetas limpias, sin ruido visual |
| Vanilla Starter | Base vanilla TS + Vite sin framework |
| KZG Option House | Navegación por secciones de trading |
| SpendSmart | Bottom nav móvil con iconos + etiquetas |
| Gentelella / Adminator | Patrón de sidebar colapsable (solo desktop) |
| LightPane | Paneles ligeros, sin dependencias |
| Espresso Mobile Shell | Shell móvil con transiciones suaves |
| RhysSullivan | App shell minimalista |
| ninja-keys | Paleta de comandos ⌘K (búsqueda rápida) |
| Vanilla UI Kit | Componentes base sin framework |
| managervcf | Gestión de datos locales |
| BoozJames | Layout de app de escritorio |
| route66 | Enrutado simple por hash |
| Lanjut | Persistencia de última vista |
| offline-pwa-template | Service worker y modo offline |
| diary-app | Diario con listado y filtros |
| LifeOS | Home con tarjetas de módulos |
| ThndrX | App de trading móvil |
| FinFront | Dashboard financiero |
| OpenCharts | Visualización de gráficos |

**Decisiones tomadas de la investigación:**
- App Shell con un único registro de navegación (no duplicar menús).
- Enrutado por hash (`#inicio`, `#grafico`, `#diario`, `#biblioteca`, `#licencia`, `#ajustes`) para que funcione sin servidor y sea compartible.
- Home con tarjetas de estado y acciones rápidas.
- Bottom nav en móvil (5 elementos máximo).
- Paleta ⌘K para saltar rápido.
- Sin drag-and-drop por ahora (complejidad innecesaria).
- Sin cambiar framework (vanilla TS) ni motor de replay.

## 5. Estructura de navegación propuesta

Secciones (nombres visibles al usuario):

| Clave interna | Nombre visible | Icono sugerido |
|---|---|---|
| `inicio` | Inicio | casa |
| `grafico` | Gráfico | línea |
| `diario` | Diario | libro |
| `biblioteca` | Biblioteca | carpeta |
| `licencia` | Licencia | llave |
| `ajustes` | Ajustes | engranaje |

**Navegación inferior (móvil):** Inicio · Gráfico · Diario · Biblioteca · Más (Más abre Licencia y Ajustes).

**Escritorio:** barra lateral izquierda colapsable con las mismas secciones.

## 6. Pantalla de inicio (Home)

Tarjetas grandes, cada una con:
- **Título** (nombre humano).
- **Estado** (número o frase corta).
- **Acción rápida** (un botón).

Tarjetas previstas:

1. **Tu gráfico** — «Sin activo cargado» / «EURUSD · 43.199 velas». Botón: «Abrir gráfico».
2. **Diario de operaciones** — «12 operaciones · +$340». Botón: «Ver diario».
3. **Biblioteca de activos** — «3 activos guardados». Botón: «Abrir biblioteca».
4. **Descargar datos** — «Fuentes disponibles: 2». Botón: «Descargar».
5. **Licencia** — «Prueba: 5 días restantes» / «Modo lectura». Botón: «Ver licencia».
6. **Ajustes** — «Moneda de cuenta: USD». Botón: «Abrir ajustes».

## 7. Lo que NO cambia

- Motor de replay y gráfico (`@tradecanvas/chart`).
- Almacenamiento IndexedDB y datasets.
- Verificación de licencias y pagos.
- Importación CSV / descargas / MT5.
- Tema oscuro y estilos base.

## 8. Plan de implementación (3 pasos)

### Paso 1 — Estructura básica (sin tocar el motor)
- Añadir contenedor de secciones en `index.html` (divs `#view-inicio`, `#view-grafico`, etc.).
- Migrar el gráfico actual a `#view-grafico`.
- Navegación inferior (móvil) y lateral (escritorio) con las 6 secciones.
- Enrutado por hash: al cambiar de sección se actualiza la URL y se muestra/oculta la vista.
- Persistir la última sección abierta en IndexedDB (`meta.lastView`).
- Verificación: `npm run check` verde, navegación manual en móvil y escritorio.

### Paso 2 — Home con estado real
- Tarjetas con datos reales: activo actual, nº de operaciones, neto, nº de activos, días de licencia, moneda de cuenta.
- Botones de acción rápida que navegan a la sección correspondiente.
- Verificación: tarjetas reflejan datos reales tras importar/cambiar activo.

### Paso 3 — Búsqueda rápida + pulido
- Paleta ⌘K / Ctrl+K para saltar a sección o activo.
- Transiciones suaves entre secciones.
- Recordar última sección (ya en Paso 1, validar).
- Verificación: atajo funciona, sin regresiones en tests.

## 9. Criterios de aceptación

- [ ] La app abre en la pantalla de inicio.
- [ ] Se puede ir a cualquier sección con un toque/clic.
- [ ] El gráfico funciona igual que antes dentro de su sección.
- [ ] En móvil no hay diálogos superpuestos para la navegación principal.
- [ ] Todo texto visible está en español normal y sin jerga técnica.
- [ ] `npm run check` pasa (tests + cobertura ≥ 85 %).
- [ ] Sin regresión en E2E existentes.

## 10. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| El gráfico depende del tamaño del contenedor | Usar ResizeObserver y recalcular al mostrar la sección |
| Pérdida de estado al cambiar de sección | Mantener el widget vivo (oculto con CSS) en vez de destruirlo |
| Regresión en tests E2E | Ejecutar `verificar.py` tras cada paso |
| Texto técnico filtrado al usuario | Revisión manual de todas las cadenas visibles |

## 11. Próximo paso

Esperar aprobación del usuario («adelante») para ejecutar el **Paso 1**. No se toca código hasta entonces.
/**
 * Fronteras del refactor por orquestadores (Fase 5 del plan).
 *
 * Reglas, no sugerencias: si una importación cruza un límite, `npx depcruise`
 * falla y el `npm run check` no deja pasar el cambio. Se ejecuta sobre `src`.
 */
module.exports = {
  forbidden: [
    {
      name: 'feature-a-feature-solo-por-index',
      severity: 'error',
      comment:
        'Una feature solo puede usar otra por su superficie pública (`index.ts`). Importar `orchestrator`, `view` o `model` de otra feature acopla implementaciones.',
      from: { path: '^src/features/([^/]+)/' },
      to: {
        path: '^src/features/([^/]+)/',
        pathNot: ['^src/features/$1/', '^src/features/[^/]+/index\\.ts$'],
      },
    },
    {
      name: 'shared-no-importa-features',
      severity: 'error',
      comment: '`src/shared` es puro: no conoce features, ni datos, ni licencia.',
      from: { path: '^src/shared/' },
      to: { path: '^src/(features|data|license|coach|app)/' },
    },
    {
      name: 'dominio-no-importa-features',
      severity: 'error',
      comment:
        '`data`, `license` y `coach` son dominio compartido: no pueden depender de la interfaz.',
      from: { path: '^src/(data|license|coach)/' },
      to: { path: '^src/features/' },
    },
    {
      name: 'features-no-importan-composition-root',
      severity: 'error',
      comment:
        'Las features se conectan por `app/ports.ts`; solo `app/orchestrator.ts` conoce las implementaciones.',
      from: { path: '^src/features/' },
      to: { path: '^src/app/orchestrator\\.ts$' },
    },
    {
      name: 'nucleo-no-importa-features',
      severity: 'error',
      comment: 'El núcleo (`app/*` salvo el composition root) no conoce features.',
      from: { path: '^src/app/', pathNot: '^src/app/orchestrator\\.ts$' },
      to: { path: '^src/features/' },
    },
    {
      name: 'sin-ciclos',
      severity: 'error',
      comment: 'Un ciclo entre módulos hace impredecible el orden de carga.',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)node_modules/|\\.test\\.ts$' },
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.js'],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};

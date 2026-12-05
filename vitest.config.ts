import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

/**
 * Vitest hereda la configuración de Vite (resolución de imports, alias y
 * transformación de TypeScript), así que los tests ven el mismo código que el
 * build, sin hooks propios ni flags de Node.
 */
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ['tests/**/*.test.ts'],
      environment: 'node',
      // Los tests son de lógica pura: si uno tarda más, algo está mal.
      testTimeout: 10_000,
      // Serial por defecto: en este entorno el paralelismo de workers colapsa
      // (timeout/Bus error); con ejecución serial todos los ficheros pasan.
      fileParallelism: false,
      coverage: {
        provider: 'v8',
        reporter: ['text', 'html'],
        reportsDirectory: 'coverage',
        include: ['src/**/*.ts'],
        // Suelo del proyecto: 85 % en las cuatro métricas. El mismo 85 se exige
        // por glob al núcleo y a los orquestadores, para que no queden por
        // debajo aunque la media global los tape. No se sube a 90: en código de
        // cableado eso empuja a pruebas que ejecutan líneas en vez de comprobar
        // decisiones, y aquí el E2E ya cubre el camino completo.
        thresholds: {
          lines: 85,
          statements: 85,
          functions: 85,
          branches: 85,
          'src/app/**/*.ts': { lines: 85, statements: 85, functions: 85, branches: 85 },
          'src/features/*/orchestrator.ts': {
            lines: 85,
            statements: 85,
            functions: 85,
            branches: 85,
          },
        },
        exclude: [
          // Entrada de la app: solo arranca `createApp()`. El composition root
          // y cada feature sí se prueban con puertos falsos.
          'src/main.ts',
          // Vistas: construyen marcado con datos ya calculados. Se prueban por
          // el E2E y por los tests de sus helpers puros (`model`, `html`).
          'src/features/*/view.ts',
          // Barrels: solo reexportan, sin código ejecutable propio.
          'src/features/*/index.ts',
          // Asistentes con DOM propio (diálogo de descarga y asistente MT5):
          // crean y consultan marcado en tiempo de ejecución y el de MT5 habla
          // con el puente local. El E2E comprueba que abren y cierran; la
          // lógica de datos que consumen (`data/sources/*`) sí está cubierta.
          'src/features/sources/download.ts',
          'src/features/sources/mt5.ts',
          // Renderizador canvas del hero: necesita un canvas real. Su matemática
          // (proyección, velas, partículas) vive en src/brand/scene.ts y sí se prueba.
          'src/brand/hero3d.ts',
          // Entrada de un Web Worker: no se puede ejecutar fuera del navegador.
          'src/data/parse.worker.ts',
          // Adaptadores de red y de binarios (descargas, ZIP, protocolo MT5):
          // dependen de servicios externos y de un bridge local. La lógica que
          // consumen (feed, almacén, agregación) sí está cubierta.
          'src/data/sources/binance.ts',
          'src/data/sources/binance-zip.ts',
          'src/data/sources/fxabsolute.ts',
          'src/data/sources/fxabsolute-source.ts',
          'src/data/sources/mt5.ts',
        ],
      },
    },
  }),
);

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
      coverage: {
        provider: 'v8',
        reporter: ['text', 'html'],
        reportsDirectory: 'coverage',
        include: ['src/**/*.ts'],
        // Suelo del proyecto: 85 % en las cuatro métricas. Ahora mismo está por
        // encima (96,9 % líneas, 94,2 % sentencias, 90 % funciones, 87 % ramas).
        thresholds: { lines: 85, statements: 85, functions: 85, branches: 85 },
        exclude: [
          // Cableado: entrada de la app y composition root. Se cubre con la
          // suite E2E de tools/verificar.py, que maneja la app entera.
          'src/main.ts',
          'src/app/orchestrator.ts',
          // Vistas y orquestadores de features: tocan DOM, IndexedDB y el
          // widget real. La Fase 4/5 los prueba con puertos falsos y sube el
          // umbral por glob (90 % en model/orchestrator); hasta entonces el
          // contrato se verifica con el E2E.
          'src/features/*/view.ts',
          'src/features/*/orchestrator.ts',
          // Barrels: solo reexportan, sin código ejecutable propio.
          'src/features/*/index.ts',
          // Pegamento de fuentes: worker de parseo, panel de descarga y puente
          // MT5. Su lógica pura (feed, normalización, calidad) sí se prueba.
          'src/features/sources/import.ts',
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

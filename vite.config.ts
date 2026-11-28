/// <reference types="node" />
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { defineConfig, type Plugin } from 'vite';

import {
  TOKEN_PRECACHE,
  TOKEN_VERSION,
  crearVersion,
  inyectarPrecache,
  inyectarVersion,
} from './tools/pwa-version.ts';

function archivosDelBuild(dir: string, base = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entrada) => {
    const relativo = base ? `${base}/${entrada.name}` : entrada.name;
    if (entrada.isDirectory()) return archivosDelBuild(resolve(dir, entrada.name), relativo);
    if (entrada.name === 'sw.js' || entrada.name.endsWith('.map')) return [];
    return [relativo];
  });
}

function versionServiceWorker(): Plugin {
  let version = '';
  let outDir = '';

  return {
    name: 'klinario-service-worker-version',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      const pkg = JSON.parse(readFileSync(resolve(config.root, 'package.json'), 'utf8')) as {
        version?: string;
      };
      version = crearVersion(pkg.version ?? '1.0.0', new Date(), process.env.KLINARIO_BUILD_VERSION);
    },
    closeBundle() {
      const archivo = resolve(outDir, 'sw.js');
      if (!existsSync(archivo)) return;
      const codigo = readFileSync(archivo, 'utf8');
      if (!codigo.includes(TOKEN_VERSION) && !codigo.includes(TOKEN_PRECACHE)) return;
      const conVersion = inyectarVersion(codigo, version);
      writeFileSync(archivo, inyectarPrecache(conVersion, archivosDelBuild(outDir)));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [versionServiceWorker()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4096,
    sourcemap: false,
    minify: 'esbuild',
    emptyOutDir: true,
  },
  worker: { format: 'es' },
});

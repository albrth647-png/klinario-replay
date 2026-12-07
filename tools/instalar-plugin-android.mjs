#!/usr/bin/env node
/**
 * Mete el plugin de atestación en el proyecto Android generado.
 *
 * `android/` no está versionado: lo crea `npx cap add android` y se regenera en
 * CI en cada build. Por eso el plugin vive versionado en `plugins/atestacion/`
 * y este script lo copia al módulo de la app y lo registra en `MainActivity`.
 *
 * Se registra desde código y no como módulo de Gradle a propósito: la plantilla
 * de Capacitor 7 solo aplica `com.android.application` (nada de Kotlin), así que
 * añadir un módulo implicaría tocar `settings.gradle` y `build.gradle` en cada
 * build. Un fichero dentro del módulo de la app y una llamada a `registerPlugin`
 * consiguen lo mismo sin tocar Gradle.
 *
 * Falla en voz alta: si la plantilla cambia y el ancla desaparece, prefiero un
 * build roto a un APK que se instala sin atestación y no lo parece.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const RAIZ = new URL('..', import.meta.url).pathname;
// Ojo con la ruta: el `.gitignore` ignora `android/` en cualquier nivel, así que
// el fuente del plugin no puede vivir en una carpeta llamada así.
const ORIGEN = join(
  RAIZ,
  'plugins/atestacion/java/src/main/java/com/albrth/klinario/atestacion/AtestacionPlugin.java',
);
const ANCLA = 'public class MainActivity extends BridgeActivity {}';

function morir(mensaje) {
  console.error(`✗ ${mensaje}`);
  process.exit(1);
}

/** El `appId` manda: el paquete Java y su carpeta salen de ahí. */
async function appId() {
  const config = await readFile(join(RAIZ, 'capacitor.config.ts'), 'utf8');
  const encontrado = /appId:\s*'([^']+)'/.exec(config);
  if (!encontrado) morir('No encuentro `appId` en capacitor.config.ts');
  return encontrado[1];
}

async function main() {
  const android = join(RAIZ, 'android');
  if (!existsSync(android)) {
    morir('No existe `android/`. Ejecuta `npx cap add android` antes.');
  }
  if (!existsSync(ORIGEN)) {
    morir(`No existe el plugin en ${ORIGEN}`);
  }

  const id = await appId();
  const paqueteBase = id.split('.').join('/');
  const raizJava = join(android, 'app/src/main/java', paqueteBase);
  const mainActivity = join(raizJava, 'MainActivity.java');
  if (!existsSync(mainActivity)) {
    morir(`No encuentro ${mainActivity}. ¿Cambió la plantilla de Capacitor?`);
  }

  // 1. Copiar el plugin con el paquete del `appId` real, no el de ejemplo.
  const paquete = `${id}.atestacion`;
  const destino = join(raizJava, 'atestacion/AtestacionPlugin.java');
  const fuente = await readFile(ORIGEN, 'utf8');
  const conPaquete = fuente.replace(/^package .*;$/m, `package ${paquete};`);
  await mkdir(dirname(destino), { recursive: true });
  await writeFile(destino, conPaquete, 'utf8');

  // 2. Registrar el plugin en el arranque de la Activity.
  const activity = await readFile(mainActivity, 'utf8');
  if (activity.includes('AtestacionPlugin')) {
    console.log('✓ MainActivity ya registra AtestacionPlugin');
    return;
  }

  const cuerpo = `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(AtestacionPlugin.class);
        super.onCreate(savedInstanceState);
    }
}`;

  let parcheada;
  if (activity.includes(ANCLA)) {
    parcheada = activity.replace(ANCLA, cuerpo);
  } else {
    const suelto = /public class MainActivity extends BridgeActivity\s*\{\s*\}/;
    if (!suelto.test(activity)) {
      morir(
        'MainActivity.java no tiene la forma esperada: no sé dónde registrar el plugin. ' +
          'Revisa la plantilla de Capacitor antes de seguir.',
      );
    }
    parcheada = activity.replace(suelto, cuerpo);
  }

  parcheada = parcheada.replace(
    'public class MainActivity',
    `import ${paquete}.AtestacionPlugin;\n\npublic class MainActivity`,
  );

  await writeFile(mainActivity, parcheada, 'utf8');
  console.log(`✓ AtestacionPlugin instalado en ${paquete}`);
}

await main();

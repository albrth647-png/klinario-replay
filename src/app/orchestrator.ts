/**
 * Composition root: crea las dependencias una vez y arranca.
 *
 * Fase 2 deja aquí el estado y el bus; el cuerpo de arranque vive todavía en
 * `app-runtime.ts` y se disuelve en features durante la Fase 3. `main.ts` solo
 * llama a `createApp()`.
 */

import { iniciarRuntime } from '../app-runtime';
import { crearBus } from './bus';
import type { Hechos } from './events';
import type { EstadoApp } from './ports';
import { crearStore } from './state';

export async function createApp(): Promise<void> {
  const bus = crearBus<Hechos>();
  const estado = crearStore<EstadoApp>({ dataset: null, derecho: null, vista: 'inicio' });

  await iniciarRuntime({ bus, estado });
}

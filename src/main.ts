/**
 * Entrada de la app: no decide nada, solo arranca el composition root.
 *
 * Todo el cableado vive en `app/orchestrator.ts`; las pantallas, en
 * `features/*`. Si este archivo crece, algo se está poniendo en el sitio
 * equivocado.
 */

import { createApp } from './app/orchestrator';

void createApp();

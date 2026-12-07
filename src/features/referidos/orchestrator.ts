/** Orquestador de referidos: abre el diálogo de código y comisiones. */

import type { Dep, ReferidosApi } from '../../app/ports';
import { abrirReferidos } from './view';

export function crearReferidos(_ctx: Dep): ReferidosApi {
  return {
    montar(): void {
      // Sin listeners globales.
    },
    abrir: () => void abrirReferidos(),
  };
}

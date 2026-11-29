/**
 * Orquestador de fuentes: importación de archivos, descargas directas y MT5.
 *
 * Es el único sitio que conoce los tres caminos de entrada de datos; los
 * datasets que producen los consume la biblioteca y el gráfico.
 */

import { porId } from '../../app/dom';
import type { Dep, SourcesApi } from '../../app/ports';
import { crearDescargas } from './download';
import { crearImportador } from './import';
import { crearMt5 } from './mt5';

export function crearFuentes(ctx: Dep): SourcesApi {
  const importador = crearImportador(ctx);
  const descargas = crearDescargas(ctx);
  const mt5 = crearMt5(ctx);

  function montar(): void {
    const { dom } = ctx();
    dom.pick.addEventListener('click', () => dom.file.click());
    dom.importBtn.addEventListener('click', () => dom.file.click());
    dom.file.addEventListener('change', () => {
      if (dom.file.files) void importador.importar(dom.file.files);
      dom.file.value = '';
    });

    descargas.montar();

    const libMt5 = porId<HTMLButtonElement>('libMt5');
    if (libMt5) {
      libMt5.addEventListener('click', () => {
        dom.lib.close();
        mt5.abrir();
      });
    }
  }

  return {
    montar,
    importar: (files) => importador.importar(files),
    abrirDescarga: () => descargas.abrir(),
    abrirMt5: () => mt5.abrir(),
  };
}

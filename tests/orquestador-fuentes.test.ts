import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const paneles = vi.hoisted(() => ({
  importar: null as null | ReturnType<typeof vi.fn>,
  montarDescargas: null as null | ReturnType<typeof vi.fn>,
  abrirDescarga: null as null | ReturnType<typeof vi.fn>,
  abrirMt5: null as null | ReturnType<typeof vi.fn>,
}));

vi.mock('../src/features/sources/import', () => ({
  crearImportador: () => ({
    importar: paneles.importar ?? (paneles.importar = vi.fn(async () => undefined)),
  }),
}));

vi.mock('../src/features/sources/download', () => ({
  crearDescargas: () => ({
    montar: paneles.montarDescargas ?? (paneles.montarDescargas = vi.fn()),
    abrir: paneles.abrirDescarga ?? (paneles.abrirDescarga = vi.fn()),
  }),
}));

vi.mock('../src/features/sources/mt5', () => ({
  crearMt5: () => ({
    abrir: paneles.abrirMt5 ?? (paneles.abrirMt5 = vi.fn()),
  }),
}));

import { crearFuentes } from '../src/features/sources/orchestrator';
import { ctxFalso, instalarGlobales, type NodoFalso } from './ayuda/fakes';

describe('fuentes', () => {
  let entorno: ReturnType<typeof instalarGlobales>;

  beforeEach(() => {
    entorno = instalarGlobales();
    paneles.importar = vi.fn(async () => undefined);
    paneles.montarDescargas = vi.fn();
    paneles.abrirDescarga = vi.fn();
    paneles.abrirMt5 = vi.fn();
  });

  afterEach(() => {
    entorno.quitar();
    vi.restoreAllMocks();
  });

  test('los botones de importar abren el selector de archivos', () => {
    const ctx = ctxFalso();
    const fuentes = crearFuentes(() => ctx);
    const abrir = vi.spyOn(ctx.dom.file as unknown as NodoFalso, 'click');

    fuentes.montar();
    (ctx.dom.pick as unknown as NodoFalso).click();
    (ctx.dom.importBtn as unknown as NodoFalso).click();

    expect(abrir).toHaveBeenCalledTimes(2);
    expect(paneles.montarDescargas).toHaveBeenCalled();
  });

  test('al cambiar el archivo importa y deja el input limpio', async () => {
    const ctx = ctxFalso();
    const input = ctx.dom.file as unknown as NodoFalso;
    const archivos = [{ name: 'a.csv' }] as unknown as FileList;
    input.files = archivos;

    crearFuentes(() => ctx).montar();
    input.dispatch('change');

    expect(paneles.importar).toHaveBeenCalledWith(archivos);
    expect(input.value).toBe('');
  });

  test('sin archivos seleccionados no importa nada', () => {
    const ctx = ctxFalso();
    const input = ctx.dom.file as unknown as NodoFalso;
    input.files = null;

    crearFuentes(() => ctx).montar();
    input.dispatch('change');

    expect(paneles.importar).not.toHaveBeenCalled();
  });

  test('el botón MT5 de la biblioteca cierra la hoja y abre el asistente', () => {
    const ctx = ctxFalso();
    (ctx.dom.lib as unknown as NodoFalso).open = true;

    crearFuentes(() => ctx).montar();
    const boton = entorno.doc.getElementById('libMt5') as unknown as NodoFalso;
    boton.click();

    expect((ctx.dom.lib as unknown as NodoFalso).open).toBe(false);
    expect(paneles.abrirMt5).toHaveBeenCalled();
  });

  test('la API delega en cada panel', async () => {
    const ctx = ctxFalso();
    const fuentes = crearFuentes(() => ctx);
    const archivos = [{ name: 'a.csv' }] as unknown as FileList;

    await fuentes.importar(archivos);
    fuentes.abrirDescarga();
    fuentes.abrirMt5();

    expect(paneles.importar).toHaveBeenCalledWith(archivos);
    expect(paneles.abrirDescarga).toHaveBeenCalled();
    expect(paneles.abrirMt5).toHaveBeenCalled();
  });

  test('sin botón MT5 en el marcado el montaje no falla', () => {
    const ctx = ctxFalso();
    vi.spyOn(entorno.doc, 'getElementById').mockReturnValue(null);

    expect(() => crearFuentes(() => ctx).montar()).not.toThrow();
  });
});

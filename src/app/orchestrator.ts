/**
 * Composition root: crea las dependencias una vez, las conecta y arranca.
 *
 * Es el único sitio que conoce las implementaciones concretas. Las features
 * solo ven `AppCtx` (`app/ports.ts`), y se pasan entre sí por contrato, nunca
 * importándose unas a otras.
 */

import '../styles.css';

import { iniciarIdioma } from '../i18n/t.ts';
import { capturarRefDesdeUrl, crearReferidos } from '../features/referidos';
import { crearChart } from '../features/chart';
import { crearDiario } from '../features/journal';
import { crearBiblioteca } from '../features/library';
import { crearSuscripcion } from '../features/suscripcion';
import { crearAuth } from '../features/auth';
import { crearScript } from '../features/script';
import { crearDock } from '../features/dock';
import { crearShell } from '../features/shell';
import { crearFuentes } from '../features/sources';
import * as db from '../data/db';
import { crearBus } from './bus';
import { crearNodos } from './dom';
import type { Hechos } from './events';
import type { AppCtx, EstadoApp } from './ports';
import { crearStore } from './state';
import { instalarTestApi } from './test-api';

export async function createApp(): Promise<void> {
  // Idioma primero: todo lo que se pinte después ya sale traducido. El enlace
  // de referido puede traer `?lang=en`; la atribución se hace igual.
  iniciarIdioma(location.href);

  // Atribución del referido al arrancar: el `?ref=` se guarda para adjuntarlo
  // al checkout. Si el comprador no compra hoy, no se pierde.
  void capturarRefDesdeUrl(location.href, Math.floor(Date.now() / 1000)).catch((error: unknown) => {
    console.warn('No se pudo guardar el código de referido para el checkout.', error);
  });

  const dom = crearNodos();
  const bus = crearBus<Hechos>();
  const estado = crearStore<EstadoApp>({
    dataset: null,
    derecho: null,
    vista: 'inicio',
    pendingCorporate: [],
  });

  // Las features reciben el contexto como función: se construyen antes de que
  // esté completo, pero solo leen al invocarse, nunca al cargar el módulo.
  const ctx = {} as AppCtx;
  ctx.dom = dom;
  ctx.bus = bus;
  ctx.estado = estado;
  ctx.store = db;
  ctx.entitlement = crearSuscripcion(() => ctx);
  ctx.referidos = crearReferidos(() => ctx);
  ctx.auth = crearAuth(() => ctx);
  ctx.journal = crearDiario(() => ctx);
  ctx.chart = crearChart(() => ctx);
  ctx.library = crearBiblioteca(() => ctx);
  ctx.sources = crearFuentes(() => ctx);
  ctx.script = crearScript(() => ctx);
  ctx.dock = crearDock(() => ctx);
  ctx.shell = crearShell(() => ctx);

  // Suscripciones antes de arrancar: el primer `entitlement:changed` ya repinta.
  ctx.entitlement.montar();
  ctx.referidos.montar();
  ctx.dom.authBtn?.addEventListener('click', () => ctx.auth.montar());
  ctx.journal.montar();
  ctx.chart.montar();
  ctx.library.montar();
  ctx.sources.montar();
  ctx.script.montar();
  ctx.dock.montar();
  ctx.shell.montar();

  instalarTestApi(() => ({
    widget: ctx.chart.widget(),
    chart: ctx.chart.chart(),
    paper: ctx.chart.paper(),
    bars: ctx.chart.barras(),
    store: ctx.store,
  }));

  await ctx.shell.iniciar();

  // Si no hay cuenta registrada, mostrar el diálogo de auth al arrancar.
  const registrado = await ctx.auth.estaRegistrado();
  if (!registrado) {
    ctx.auth.montar();
  }
}

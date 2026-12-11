/**
 * Importación de archivos CSV.
 *
 * El parseo corre en un worker; aquí se guarda el dataset, se aplican los
 * ajustes corporativos pendientes y se resume la calidad. Al terminar se activa
 * el dataset en caliente: sin recargar la página (Fase 4 del refactor).
 */

import type { Dep } from '../../app/ports';
import { applyCorporateActions } from '../../data/corporate';
import type { Parsed, Quality } from '../../data/csv';
import * as store from '../../data/db';
import { inferInstrument } from '../../data/instruments';
import { num, t, tn } from '../../i18n/t.ts';
import { qualityNote } from '../../shared/quality';

const worker = new Worker(new URL('../../data/parse.worker.ts', import.meta.url), {
  type: 'module',
});
let jobId = 0;
const jobs = new Map<number, { resolve: (v: Parsed) => void; reject: (e: Error) => void }>();

worker.onmessage = (
  event: MessageEvent<{ id: number; ok: boolean; parsed?: Parsed; error?: string }>,
) => {
  const job = jobs.get(event.data.id);
  if (!job) return;
  jobs.delete(event.data.id);
  if (event.data.ok && event.data.parsed) job.resolve(event.data.parsed);
  else job.reject(new Error(event.data.error ?? t('imp.csvIlegible')));
};

function parseFile(file: File): Promise<Parsed> {
  return file.arrayBuffer().then(
    (buffer) =>
      new Promise<Parsed>((resolve, reject) => {
        const id = ++jobId;
        jobs.set(id, { resolve, reject });
        worker.postMessage({ id, buffer, name: file.name }, [buffer]);
      }),
  );
}

function resumeCalidad(quality: Quality): string {
  return qualityNote(quality);
}

export function crearImportador(ctx: Dep): { importar(files: FileList): Promise<void> } {
  async function importar(files: FileList): Promise<void> {
    const { estado, entitlement, shell, store: db } = ctx();
    const permisosImport = entitlement.permisos();
    if (!permisosImport.importar) {
      shell.toast(t('lectura.importar'));
      return;
    }
    const list = Array.from(files);
    if (list.length === 0) return;
    // Fase 2 + Fase 0 cupo Esencial: 1 solo CSV por importación y rango de
    // hasta 31 días (Pulso+ sin cupo). El rango se comprueba tras parsear
    // cada archivo, antes de guardarlo; el de nº de archivos va por adelantado.
    if (!permisosImport.exportar && list.length > 1) {
      shell.toast(t('lectura.cupoImportar'));
      return;
    }
    const total = list.length;
    let saved = 0;
    let largest: string | null = null;
    let largestCount = 0;
    let importedSource = '';
    const importedQuality: Parsed['quality'][] = [];
    const failures: string[] = [];
    try {
      for (let i = 0; i < total; i++) {
        const file = list[i];
        const label = total > 1 ? ` (${i + 1}/${total})` : '';
        shell.progreso(t('imp.leyendo', { nombre: file.name, etiqueta: label }));
        let parsed: Parsed;
        const actions = saved === 0 && estado.get().pendingCorporate.length > 0
          ? estado.get().pendingCorporate
          : [];
        try {
          parsed = await parseFile(file);
          if (actions.length > 0) parsed = applyCorporateActions(parsed, actions);
        } catch (error) {
          failures.push(`${file.name}: ${error instanceof Error ? error.message : 'error'}`);
          continue;
        }
        // Fase 0: en Esencial se rechaza el archivo cuyo rango (primera a
        // última vela, en ms) supera 31 días; no aborta el resto del lote.
        if (!permisosImport.exportar && parsed.to - parsed.from > 31 * 86_400_000) {
          failures.push(`${file.name}: ${t('lectura.cupoRango')}`);
          continue;
        }
        shell.progreso(
          t('imp.guardando', { symbol: parsed.symbol, n: num(parsed.count), etiqueta: label }),
        );
        const record: store.DatasetRecord = {
          symbol: parsed.symbol,
          timeframe: parsed.timeframe,
          count: parsed.count,
          from: parsed.from,
          to: parsed.to,
          savedAt: Date.now(),
          columns: parsed.columns,
          quality: parsed.quality,
          source: parsed.meta.source,
          timezone: parsed.meta.timezone,
          assetClass: inferInstrument(parsed.symbol).assetClass,
          adjustments: actions.length > 0 ? actions : undefined,
        };
        await db.saveDataset(record);
        saved++;
        if (actions.length > 0) {
          estado.set({ pendingCorporate: [] });
          await db.setMeta('pendingCorporate', []);
        }
        importedQuality.push(parsed.quality);
        importedSource = importedSource ? importedSource : parsed.meta.source;
        if (record.count > largestCount) {
          largestCount = record.count;
          largest = record.symbol;
        }
        // Deja respirar a la interfaz entre archivos grandes.
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }

      if (saved === 0) {
        throw new Error(failures[0] ?? t('imp.sinDatos'));
      }
      const current = await db.getMeta<string>('active');
      if (!current && largest) await db.setMeta('active', largest);
      shell.ocultarProgreso();
      const issues = importedQuality.reduce(
        (sum, q) =>
          sum + (q.gaps > 0 ? 1 : 0) + (q.duplicates > 0 ? 1 : 0) + (q.invalid > 0 ? 1 : 0),
        0,
      );
      if (failures.length > 0) {
        shell.toast(t('imp.falloUno', { ok: saved, total, error: failures[0] }));
      } else if (total === 1) {
        const q = importedQuality[0];
        shell.toast(
          t('imp.unaLinea', { n: num(largestCount), fuente: importedSource }) +
            (q ? resumeCalidad(q) : ''),
        );
      } else {
        shell.toast(
          t('imp.varias', { n: saved }) +
            (issues > 0 ? tn('imp.avisosUno', 'imp.avisosVarios', issues) : ''),
        );
      }
      // Sin recarga: se carga en caliente el activo que corresponda (el que ya
      // estaba o el recién importado si no había ninguno).
      const activo = (await db.getMeta<string>('active')) ?? largest ?? '';
      if (activo) await ctx().chart.activar(activo);
      else ctx().chart.limpiar();
      await ctx().library.render();
    } catch (error) {
      shell.ocultarProgreso();
      shell.toast(error instanceof Error ? error.message : t('imp.error'));
    }
  }

  return { importar };
}

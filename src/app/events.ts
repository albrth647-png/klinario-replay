/**
 * Hechos que viajan por el bus.
 *
 * Un hecho describe algo que ya pasó. Los comandos (`loadDataset`, `openLib`)
 * no van por aquí: se llaman directamente al departamento que los posee.
 */

import type { AccountSummary } from '@tradecanvas/chart';

import type { DatasetRecord } from '../data/db';
import type { Entitlement } from '../shared/entitlement';

export type MotivoDataset = 'carga' | 'import' | 'descarga' | 'borrado';

export type Hechos = {
  /** Hay un dataset activo nuevo (o ninguno). */
  'dataset:changed': { dataset: DatasetRecord | null; motivo: MotivoDataset };
  /** El usuario eligió otro activo; el chart todavía no lo ha cargado. */
  'active:changed': { symbol: string };
  /** Cambió la ficha del instrumento (sesión, multiplicador, costes). */
  'instrument:changed': { symbol: string };
  /** Cambió la vista visible (navegación). */
  'vista:changed': { vista: string };
  /** El gráfico tiene un precio de marca nuevo (carga o paso de replay). */
  'precio:changed': { precio: number };
  /** Se cambiaron o borraron los datos guardados. */
  'data:cleared': { motivo: 'biblioteca' | 'diario' };
  /** Cambió el derecho de uso (suscripción, expiración o fallo de lectura). */
  'entitlement:changed': { derecho: Entitlement | null };
  /** El diario tiene otra cosa que mostrar (alta, borrado o edición). */
  'journal:changed': { total: number };
  /** La cuenta simulada cambió (saldo, equity, margen o P&L flotante). */
  'cuenta:changed': { cuenta: AccountSummary | null };
  /** El capital inicial del diario cambió: chart y dock se enteran en caliente. */
  'capital:changed': { capital: number };
};

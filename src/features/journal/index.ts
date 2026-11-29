/**
 * Superficie pública del diario.
 *
 * Lo que otros departamentos (o los tests) pueden usar. Lo demás —vista,
 * estado interno, listeners— queda dentro de la feature.
 */

export { crearDiario } from './orchestrator';
export {
  computeStats,
  formatDate,
  formatMoney,
  formatPrice,
  formatSigned,
  type Stats,
} from './model';

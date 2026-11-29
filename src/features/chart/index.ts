/**
 * Superficie pública del gráfico.
 *
 * Solo el factory: el widget y los handles se piden a la instancia
 * (`ctx.chart`), nunca importando internals de la feature.
 */

export { crearChart } from './orchestrator';

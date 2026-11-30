/**
 * Coach determinista v1 (mínimo).
 *
 * Reglas de la especificación que se respetan aquí:
 * - Solo para clientes de pago; el permiso lo decide `coachVisible`.
 * - Sin LLM, sin red, sin reloj y sin `Math.random`: misma entrada, misma salida.
 * - Se activa con la primera operación cerrada y la confianza sube con la muestra.
 * - Máximo 1 hallazgo + 1 acción; nunca señales ni órdenes de compra/venta.
 * - La validación estadística sigue exigiendo 5 operaciones para concluir.
 *
 * Las 6 herramientas de dibujo del documento fuente quedan fuera de la v1.
 */

export type ResultadoOperacion = 'ganada' | 'perdida' | 'breakeven';

export type OperacionCerrada = {
  resultado: ResultadoOperacion;
  /** Ganancia o pérdida en la unidad que use el diario; opcional. */
  pnl?: number;
};

export type ConfianzaCoach = 'orientativa' | 'provisional' | 'razonable' | 'consolidada';

export type EstadoCoach = 'sin_muestra' | ConfianzaCoach;

/** Qué leyó el coach; la capa de idioma compone la frase. */
export type LecturaCoach = 'sin_muestra' | 'ganadas' | 'perdidas' | 'empatadas';

export type AnalisisCoach = {
  visible: boolean;
  estado: EstadoCoach;
  operaciones: number;
  confianza: ConfianzaCoach | null;
  lectura: LecturaCoach;
  ganadas: number;
  /** Mínimo de operaciones cerradas que necesita el coach para analizar. */
  minimo: number;
  motivos: string[];
};

const MINIMO_OPERACIONES = 1;

export function analizarCoach(operaciones: readonly OperacionCerrada[]): AnalisisCoach {
  const total = operaciones.length;

  if (total < MINIMO_OPERACIONES) {
    return {
      visible: true,
      estado: 'sin_muestra',
      operaciones: total,
      confianza: null,
      lectura: 'sin_muestra',
      ganadas: 0,
      minimo: MINIMO_OPERACIONES,
      motivos: ['pocas_operaciones'],
    };
  }

  const confianza = confianzaPara(total);
  const ganadas = operaciones.filter((o) => o.resultado === 'ganada').length;
  const perdidas = operaciones.filter((o) => o.resultado === 'perdida').length;
  const proporcion = ganadas / total;
  const lectura: LecturaCoach =
    proporcion >= 0.6 ? 'ganadas' : proporcion <= 0.4 ? 'perdidas' : 'empatadas';

  const motivos = ['muestra_suficiente'];
  if (perdidas === 0) motivos.push('sin_perdidas');

  return {
    visible: true,
    estado: confianza,
    operaciones: total,
    confianza,
    lectura,
    ganadas,
    minimo: MINIMO_OPERACIONES,
    motivos,
  };
}

export function confianzaPara(total: number): ConfianzaCoach {
  if (total >= 100) return 'consolidada';
  if (total >= 30) return 'razonable';
  if (total >= 10) return 'provisional';
  return 'orientativa';
}

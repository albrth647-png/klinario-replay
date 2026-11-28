/**
 * Coach determinista v1 (mínimo).
 *
 * Reglas de la especificación que se respetan aquí:
 * - Solo para clientes de pago; el permiso lo decide `coachVisible`.
 * - Sin LLM, sin red, sin reloj y sin `Math.random`: misma entrada, misma salida.
 * - Se activa con 5 operaciones cerradas y la confianza sube con la muestra.
 * - Máximo 1 hallazgo + 1 acción; nunca señales ni órdenes de compra/venta.
 * - Con menos de 5 operaciones no se inventa un veredicto.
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

export type AnalisisCoach = {
  visible: boolean;
  estado: EstadoCoach;
  operaciones: number;
  confianza: ConfianzaCoach | null;
  insight: string | null;
  accion: string | null;
  motivos: string[];
};

const MINIMO_OPERACIONES = 5;

export function analizarCoach(operaciones: readonly OperacionCerrada[]): AnalisisCoach {
  const total = operaciones.length;

  if (total < MINIMO_OPERACIONES) {
    return {
      visible: true,
      estado: 'sin_muestra',
      operaciones: total,
      confianza: null,
      insight: null,
      accion: `Cierra ${MINIMO_OPERACIONES - total} operación(es) más para que el coach pueda analizar tu regla.`,
      motivos: ['pocas_operaciones'],
    };
  }

  const confianza = confianzaPara(total);
  const ganadas = operaciones.filter((o) => o.resultado === 'ganada').length;
  const perdidas = operaciones.filter((o) => o.resultado === 'perdida').length;
  const proporcion = ganadas / total;

  let insight: string;
  let accion: string;

  if (proporcion >= 0.6) {
    insight = `Ganaste ${ganadas} de tus últimas ${total} operaciones cerradas.`;
    accion = 'Mantén la regla y sigue registrando para consolidar la muestra.';
  } else if (proporcion <= 0.4) {
    insight = `Ganaste ${ganadas} de tus últimas ${total} operaciones cerradas.`;
    accion = 'Revisa las pérdidas más grandes del diario y anota qué tenían en común.';
  } else {
    insight = `Ganaste ${ganadas} de tus últimas ${total} operaciones cerradas: el resultado está empatado.`;
    accion = 'Necesitas más muestra antes de cambiar la regla.';
  }

  const motivos = ['muestra_suficiente'];
  if (perdidas === 0) motivos.push('sin_perdidas');

  return {
    visible: true,
    estado: confianza,
    operaciones: total,
    confianza,
    insight,
    accion,
    motivos,
  };
}

export function confianzaPara(total: number): ConfianzaCoach {
  if (total >= 100) return 'consolidada';
  if (total >= 30) return 'razonable';
  if (total >= 10) return 'provisional';
  return 'orientativa';
}

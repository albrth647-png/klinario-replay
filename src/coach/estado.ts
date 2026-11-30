/**
 * Estado y política del coach v2.
 *
 * Módulo puro: el motor determinista se queda como fuente de verdad y esta
 * capa solo decide qué merece la pena decir y cuándo. No tiene DOM ni
 * IndexedDB; persistencia y pintado se hacen desde el orquestador.
 */

import type { Hallazgo, HallazgoId } from './hallazgos';
import type { ResumenPanel } from './panel';

export type FocoTipo =
  | 'sin_dibujos'
  | 'sin_regla'
  | 'sin_parametros'
  | 'hallazgo'
  | 'refuerzo';

export type CriterioFoco = 'datos' | 'riesgo' | 'ejecucion' | 'regla' | 'refuerzo';

export type FocoCoach = {
  clave: string;
  tipo: FocoTipo;
  hallazgoId: HallazgoId | null;
  muestra: number;
  params: Record<string, string | number>;
  desde: number;
  criterio: CriterioFoco;
};

export type FeedbackCoach = 'util' | 'no_util' | 'ya_sabia';

export type CoachEstado = {
  version: 1;
  symbol: string;
  ultimoHash: string;
  actualizado: number;
  foco: FocoCoach | null;
  ocultos: Record<string, number>;
  feedback: Record<FeedbackCoach, number>;
  fallosConsecutivos: number;
  bloqueadoHasta: number;
};

export const VERSION_ESTADO = 1;
export const TOMA_OCULTO_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_FALLOS_CONSECUTIVOS = 3;
export const BLOQUEO_MS = 60_000;
export const MAX_PASOS_POLITICA = 3;

function esRecord(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function esFoco(valor: unknown): valor is FocoCoach {
  if (!esRecord(valor)) return false;
  const tipos: readonly FocoTipo[] = ['sin_dibujos', 'sin_regla', 'sin_parametros', 'hallazgo', 'refuerzo'];
  const criterios: readonly CriterioFoco[] = ['datos', 'riesgo', 'ejecucion', 'regla', 'refuerzo'];
  if (typeof valor.clave !== 'string') return false;
  if (typeof valor.tipo !== 'string' || !tipos.includes(valor.tipo as FocoTipo)) return false;
  if (valor.hallazgoId !== null && typeof valor.hallazgoId !== 'string') return false;
  if (typeof valor.muestra !== 'number') return false;
  if (typeof valor.desde !== 'number') return false;
  if (typeof valor.criterio !== 'string' || !criterios.includes(valor.criterio as CriterioFoco)) return false;
  if (!esRecord(valor.params)) return false;
  return true;
}

export function crearEstadoInicial(symbol: string): CoachEstado {
  return {
    version: VERSION_ESTADO,
    symbol,
    ultimoHash: '',
    actualizado: 0,
    foco: null,
    ocultos: {},
    feedback: { util: 0, no_util: 0, ya_sabia: 0 },
    fallosConsecutivos: 0,
    bloqueadoHasta: 0,
  };
}

export function claveEstadoCoach(symbol: string): string {
  return `coach-estado:${symbol}`;
}

export function normalizarEstado(raw: unknown, symbol: string): CoachEstado {
  const inicial = crearEstadoInicial(symbol);
  if (!esRecord(raw)) return inicial;
  if (raw.version !== VERSION_ESTADO) return inicial;
  if (raw.symbol !== symbol) return inicial;

  const ocultos: Record<string, number> = {};
  if (esRecord(raw.ocultos)) {
    for (const [clave, valor] of Object.entries(raw.ocultos)) {
      if (typeof valor === 'number' && Number.isFinite(valor)) ocultos[clave] = valor;
    }
  }

  const feedback = { ...inicial.feedback };
  if (esRecord(raw.feedback)) {
    for (const clave of ['util', 'no_util', 'ya_sabia'] as const) {
      const valor = raw.feedback[clave];
      if (typeof valor === 'number' && Number.isFinite(valor)) feedback[clave] = valor;
    }
  }

  return {
    version: VERSION_ESTADO,
    symbol,
    ultimoHash: typeof raw.ultimoHash === 'string' ? raw.ultimoHash : '',
    actualizado: typeof raw.actualizado === 'number' ? raw.actualizado : 0,
    foco: esFoco(raw.foco) ? raw.foco : null,
    ocultos,
    feedback,
    fallosConsecutivos: typeof raw.fallosConsecutivos === 'number' ? raw.fallosConsecutivos : 0,
    bloqueadoHasta: typeof raw.bloqueadoHasta === 'number' ? raw.bloqueadoHasta : 0,
  };
}

export function claveVariante(symbol: string, hallazgo: Pick<Hallazgo, 'id' | 'params'>): string {
  const params = Object.entries(hallazgo.params)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([clave, valor]) => `${clave}=${String(valor)}`)
    .join('&');
  return `${symbol}|hallazgo|${hallazgo.id}|${params}`;
}

export function estaOculto(estado: CoachEstado, clave: string, ahora: number): boolean {
  return (estado.ocultos[clave] ?? 0) > ahora;
}

const PRIORIDAD_HALLAZGO: Record<HallazgoId, number> = {
  'H-05': 0,
  'H-02': 1,
  'H-04': 2,
  'H-09': 3,
  'H-06': 4,
  'H-08': 5,
  'H-01': 6,
  'H-03': 7,
  'H-07': 8,
  'H-10': 9,
  'H-12': 10,
  'H-11': 11,
};

function criterioDeHallazgo(id: HallazgoId): CriterioFoco {
  if (id === 'H-11') return 'refuerzo';
  if (id === 'H-12') return 'datos';
  if (id === 'H-05' || id === 'H-02' || id === 'H-04' || id === 'H-09') return 'riesgo';
  return 'ejecucion';
}

function focoDeHallazgo(hallazgo: Hallazgo, estado: CoachEstado, ahora: number): FocoCoach {
  const clave = claveVariante(estado.symbol, hallazgo);
  const tipo: FocoTipo = hallazgo.id === 'H-11' ? 'refuerzo' : 'hallazgo';
  const desde = estado.foco?.clave === clave ? estado.foco.desde : ahora;
  return {
    clave,
    tipo,
    hallazgoId: hallazgo.id,
    muestra: hallazgo.muestra,
    params: { ...hallazgo.params },
    desde,
    criterio: criterioDeHallazgo(hallazgo.id),
  };
}

function focoDeClase(tipo: 'sin_dibujos' | 'sin_regla' | 'sin_parametros', estado: CoachEstado, ahora: number, operaciones: number): FocoCoach {
  const clave = `${estado.symbol}|${tipo}`;
  return {
    clave,
    tipo,
    hallazgoId: null,
    muestra: operaciones,
    params: {},
    desde: estado.foco?.clave === clave ? estado.foco.desde : ahora,
    criterio: tipo === 'sin_regla' ? 'regla' : 'datos',
  };
}

function focoDeRefuerzo(estado: CoachEstado, ahora: number, operaciones: number): FocoCoach {
  const clave = `${estado.symbol}|refuerzo`;
  return {
    clave,
    tipo: 'refuerzo',
    hallazgoId: null,
    muestra: operaciones,
    params: {},
    desde: estado.foco?.clave === clave ? estado.foco.desde : ahora,
    criterio: 'refuerzo',
  };
}

export function hashResumen(resumen: ResumenPanel): string {
  const veredicto = resumen.veredicto;
  const firma = JSON.stringify({
    clase: resumen.clase,
    operaciones: resumen.operaciones,
    confianza: resumen.confianza,
    estado: resumen.estado,
    fraseDatos: resumen.fraseDatos,
    parametros: resumen.parametros,
    hallazgos: [...resumen.hallazgos, ...resumen.otros].map((hallazgo) => ({
      id: hallazgo.id,
      impacto: hallazgo.impacto,
      params: hallazgo.params,
    })),
    veredicto: veredicto
      ? {
          estado: veredicto.estado,
          operaciones: veredicto.metricas.total.operaciones,
          expectancy: veredicto.metricas.total.expectancy,
          profitFactor: veredicto.metricas.total.profitFactor,
        }
      : null,
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < firma.length; i += 1) {
    hash ^= firma.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function elegirFoco(resumen: ResumenPanel, estado: CoachEstado, ahora = Date.now()): FocoCoach | null {
  if (!puedeEvaluar(estado, ahora)) return null;

  if (resumen.clase === 'sin_dibujos') return focoDeClase('sin_dibujos', estado, ahora, resumen.operaciones);
  if (resumen.clase === 'sin_regla') return focoDeClase('sin_regla', estado, ahora, resumen.operaciones);
  if (resumen.clase === 'sin_parametros') return focoDeClase('sin_parametros', estado, ahora, resumen.operaciones);

  const vistos = new Set<string>();
  const candidatos = [...resumen.hallazgos, ...resumen.otros].filter((hallazgo) => {
    const clave = claveVariante(estado.symbol, hallazgo);
    if (vistos.has(clave)) return false;
    vistos.add(clave);
    return !estaOculto(estado, clave, ahora);
  });

  if (candidatos.length > 0) {
    const ordenados = [...candidatos].sort((a, b) => {
      const prioridad = PRIORIDAD_HALLAZGO[a.id] - PRIORIDAD_HALLAZGO[b.id];
      if (prioridad !== 0) return prioridad;
      return Math.abs(b.impacto) - Math.abs(a.impacto);
    });
    const elegido = ordenados.find((hallazgo) => hallazgo.impacto < 0) ?? ordenados[0];
    return focoDeHallazgo(elegido, estado, ahora);
  }

  if (resumen.veredicto && (resumen.veredicto.estado === 'valida' || resumen.veredicto.estado === 'fragil' || resumen.veredicto.estado === 'orientativo')) {
    return focoDeRefuerzo(estado, ahora, resumen.operaciones);
  }
  return null;
}

export function aplicarFeedback(estado: CoachEstado, feedback: FeedbackCoach, ahora = Date.now()): CoachEstado {
  const clave = estado.foco?.clave;
  if (!clave) return estado;
  const ocultos = { ...estado.ocultos };
  if (feedback === 'util') {
    delete ocultos[clave];
  } else {
    ocultos[clave] = ahora + TOMA_OCULTO_MS;
  }
  return {
    ...estado,
    foco: feedback === 'util' ? estado.foco : null,
    ocultos,
    feedback: {
      ...estado.feedback,
      [feedback]: estado.feedback[feedback] + 1,
    },
    actualizado: ahora,
  };
}

export function registrarAnalisis(
  estado: CoachEstado,
  hash: string,
  foco: FocoCoach | null,
  ahora = Date.now(),
): { estado: CoachEstado; cambio: boolean } {
  const cambio = estado.ultimoHash !== hash || (estado.foco?.clave ?? null) !== (foco?.clave ?? null);
  if (!cambio) return { estado, cambio: false };
  const siguienteFoco = foco
    ? { ...foco, desde: estado.foco?.clave === foco.clave ? estado.foco.desde : ahora }
    : null;
  return {
    estado: {
      ...estado,
      ultimoHash: hash,
      actualizado: ahora,
      foco: siguienteFoco,
    },
    cambio: true,
  };
}

export function esAnalisisNuevo(estado: CoachEstado, hash: string): boolean {
  return estado.ultimoHash !== '' && estado.ultimoHash !== hash;
}

export function puedeEvaluar(estado: CoachEstado, ahora = Date.now()): boolean {
  return estado.bloqueadoHasta <= ahora;
}

export function registrarFallo(estado: CoachEstado, ahora = Date.now()): CoachEstado {
  const fallos = estado.fallosConsecutivos + 1;
  return {
    ...estado,
    fallosConsecutivos: fallos,
    bloqueadoHasta: fallos >= MAX_FALLOS_CONSECUTIVOS ? ahora + BLOQUEO_MS : estado.bloqueadoHasta,
  };
}

export function registrarExito(estado: CoachEstado): CoachEstado {
  if (estado.fallosConsecutivos === 0 && estado.bloqueadoHasta === 0) return estado;
  return { ...estado, fallosConsecutivos: 0, bloqueadoHasta: 0 };
}


/**
 * Captura de dibujos del chart (C0).
 *
 * Conecta los eventos `drawingCreate`, `drawingUpdate` y `drawingRemove` al
 * store `drawings` de IndexedDB y restaura los dibujos del símbolo al cargar.
 * Calcula la geometría y la firma y las guarda en `meta.coach` del propio
 * dibujo: el coach lee, no modifica lo que dibujó el usuario (§2).
 *
 * Sin `coachVisible` no se engancha nada: ni escucha, ni carga, ni guarda
 * (§14.1). El coach no existe para los usuarios gratuitos.
 */

import type { Bar } from '../data/csv';
import { firmaDe } from './firma';
import { calcularGeometria } from './geometria';
import type { DibujoChart, MotivoDescarte } from './tipos';

/** Dibujo con lo que el coach deja anotado en su `meta`. */
export type DibujoGuardado = DibujoChart & {
  meta?: Record<string, unknown> & {
    coach?: {
      firma: string | null;
      motivo: MotivoDescarte | null;
      tf: string;
    };
  };
};

export type RegistroDibujo = {
  id: string;
  symbol: string;
  timeframe: string;
  state: DibujoGuardado;
  updatedAt: number;
};

export type AlmacenDibujos = {
  guardar(registro: RegistroDibujo): Promise<void>;
  listar(symbol: string): Promise<RegistroDibujo[]>;
  borrar(id: string): Promise<void>;
};

/** Subconjunto de `Chart` que usa la captura. */
export type ChartDibujos = {
  getDrawings(): DibujoGuardado[];
  setDrawings(dibujos: DibujoGuardado[]): void;
  on(tipo: string, oyente: (evento: unknown) => void): void;
  off(tipo: string, oyente: (evento: unknown) => void): void;
};

export type Captura = {
  /** Vuelve a evaluar y guardar todos los dibujos visibles. */
  sincronizar(): Promise<void>;
  /** Deja de escuchar el chart. */
  desconectar(): void;
};

export type OpcionesCaptura = {
  chart: ChartDibujos;
  symbol: string;
  timeframe: string;
  bars: Bar[];
  almacen: AlmacenDibujos;
  coachVisible: boolean;
  ahora?: () => number;
};

function idDe(evento: unknown): string | null {
  if (!evento || typeof evento !== 'object') return null;
  const raiz = evento as { data?: unknown; payload?: unknown; id?: unknown };
  const candidatos = [raiz.payload, raiz.data, raiz];
  for (const candidato of candidatos) {
    if (!candidato || typeof candidato !== 'object') continue;
    const id = (candidato as { id?: unknown }).id;
    if (typeof id === 'string' && id) return id;
  }
  return null;
}

const SIN_CAPTURA: Captura = {
  sincronizar: async () => undefined,
  desconectar: () => undefined,
};

export async function conectarDibujos(opciones: OpcionesCaptura): Promise<Captura> {
  const { chart, symbol, timeframe, bars, almacen, coachVisible } = opciones;
  const ahora = opciones.ahora ?? (() => Date.now());

  if (!coachVisible) return SIN_CAPTURA;

  const guardados = await almacen.listar(symbol);
  if (guardados.length) chart.setDrawings(guardados.map((registro) => registro.state));

  const persistir = async (id: string): Promise<void> => {
    const dibujo = chart.getDrawings().find((d) => d.id === id);
    if (!dibujo) return;

    const geometria = calcularGeometria(dibujo, bars);
    const firma = firmaDe(geometria, bars.length);
    const state: DibujoGuardado = {
      ...dibujo,
      meta: {
        ...(dibujo.meta ?? {}),
        coach: { firma: firma?.texto ?? null, motivo: geometria.motivo, tf: timeframe },
      },
    };

    await almacen.guardar({ id: dibujo.id, symbol, timeframe, state, updatedAt: ahora() });
  };

  const alCrear = (evento: unknown): void => {
    const id = idDe(evento);
    if (id) void persistir(id);
  };
  const alActualizar = alCrear;
  const alBorrar = (evento: unknown): void => {
    const id = idDe(evento);
    if (id) void almacen.borrar(id);
  };

  chart.on('drawingCreate', alCrear);
  chart.on('drawingUpdate', alActualizar);
  chart.on('drawingRemove', alBorrar);

  return {
    sincronizar: async () => {
      for (const dibujo of chart.getDrawings()) await persistir(dibujo.id);
    },
    desconectar: () => {
      chart.off('drawingCreate', alCrear);
      chart.off('drawingUpdate', alActualizar);
      chart.off('drawingRemove', alBorrar);
    },
  };
}

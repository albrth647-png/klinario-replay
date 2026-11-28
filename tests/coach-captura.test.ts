import { describe, expect, test } from 'vitest';

import type { Bar } from '../src/data/csv';
import type { DibujoChart } from '../src/coach/tipos';
import {
  conectarDibujos,
  type AlmacenDibujos,
  type ChartDibujos,
  type RegistroDibujo,
} from '../src/coach/captura';

const T0 = Date.UTC(2024, 0, 1);
const PASO = 60_000;

function barrasTendencia(n = 40): Bar[] {
  return Array.from({ length: n }, (_, i) => {
    const linea = 100 + 0.1 * i;
    const time = T0 + i * PASO;
    if (i === 5 || i === 15 || i === 25) {
      return { time, open: linea - 0.2, close: linea + 0.2, high: linea + 0.2, low: linea - 0.2, volume: 1 };
    }
    return { time, open: linea + 0.2, close: linea + 0.2, high: linea + 0.3, low: linea + 0.1, volume: 1 };
  });
}

class FakeChart implements ChartDibujos {
  dibujos: DibujoChart[] = [];
  setCalls = 0;
  readonly oyentes = new Map<string, Set<(evento: unknown) => void>>();

  getDrawings(): DibujoChart[] {
    return this.dibujos;
  }

  setDrawings(dibujos: DibujoChart[]): void {
    this.setCalls += 1;
    this.dibujos = dibujos.map((d) => ({ ...d }));
  }

  on(tipo: string, oyente: (evento: unknown) => void): void {
    const set = this.oyentes.get(tipo) ?? new Set();
    set.add(oyente);
    this.oyentes.set(tipo, set);
  }

  off(tipo: string, oyente: (evento: unknown) => void): void {
    this.oyentes.get(tipo)?.delete(oyente);
  }

  emitir(tipo: string, dato: unknown): void {
    for (const oyente of this.oyentes.get(tipo) ?? []) oyente({ type: tipo, data: dato });
  }
}

class FakeAlmacen implements AlmacenDibujos {
  registros: RegistroDibujo[] = [];
  borrados: string[] = [];

  async guardar(registro: RegistroDibujo): Promise<void> {
    this.registros = [...this.registros.filter((r) => r.id !== registro.id), registro];
  }

  async listar(symbol: string): Promise<RegistroDibujo[]> {
    return this.registros.filter((r) => r.symbol === symbol);
  }

  async borrar(id: string): Promise<void> {
    this.borrados.push(id);
    this.registros = this.registros.filter((r) => r.id !== id);
  }
}

function trendLine(bars: Bar[]): DibujoChart {
  return {
    id: 'd1',
    type: 'trendLine',
    anchors: [
      { time: bars[5]!.time, price: 100.3 },
      { time: bars[25]!.time, price: 102.3 },
    ],
  };
}

async function reposar(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('captura de dibujos', () => {
  test('sin coachVisible no escucha, no carga y no guarda', async () => {
    const chart = new FakeChart();
    const almacen = new FakeAlmacen();
    const bars = barrasTendencia();
    almacen.registros = [
      { id: 'd1', symbol: 'EURUSD', timeframe: '15m', state: trendLine(bars), updatedAt: 1 },
    ];

    const captura = await conectarDibujos({
      chart,
      symbol: 'EURUSD',
      timeframe: '15m',
      bars,
      almacen,
      coachVisible: false,
    });

    expect(chart.setCalls).toBe(0);
    chart.dibujos = [trendLine(bars)];
    chart.emitir('drawingCreate', { id: 'd1' });
    await reposar();
    expect(almacen.registros).toHaveLength(1);

    // La captura desactivada es un no-op seguro: se puede usar sin efecto.
    await captura.sincronizar();
    captura.desconectar();
    expect(almacen.registros).toHaveLength(1);
  });

  test('al cargar restaura los dibujos guardados del símbolo', async () => {
    const chart = new FakeChart();
    const almacen = new FakeAlmacen();
    const bars = barrasTendencia();
    almacen.registros = [
      { id: 'd1', symbol: 'EURUSD', timeframe: '15m', state: trendLine(bars), updatedAt: 1 },
      { id: 'd9', symbol: 'GBPUSD', timeframe: '15m', state: trendLine(bars), updatedAt: 2 },
    ];

    await conectarDibujos({
      chart,
      symbol: 'EURUSD',
      timeframe: '15m',
      bars,
      almacen,
      coachVisible: true,
    });

    expect(chart.setCalls).toBe(1);
    expect(chart.dibujos.map((d) => d.id)).toEqual(['d1']);
  });

  test('guarda el dibujo al crearlo, con su firma y su temporalidad', async () => {
    const chart = new FakeChart();
    const almacen = new FakeAlmacen();
    const bars = barrasTendencia();

    await conectarDibujos({
      chart,
      symbol: 'EURUSD',
      timeframe: '15m',
      bars,
      almacen,
      coachVisible: true,
    });

    chart.dibujos = [trendLine(bars)];
    chart.emitir('drawingCreate', { id: 'd1' });
    await reposar();

    expect(almacen.registros).toHaveLength(1);
    const registro = almacen.registros[0]!;
    expect(registro.symbol).toBe('EURUSD');
    expect(registro.timeframe).toBe('15m');
    const coach = registro.state.meta?.coach as { firma: string | null; tf: string; motivo: string | null };
    expect(coach.firma?.startsWith('TEND|dir=alcista|toques=3|')).toBe(true);
    expect(coach.tf).toBe('15m');
    expect(coach.motivo).toBeNull();
  });

  test('reevalúa al mover el dibujo', async () => {
    const chart = new FakeChart();
    const almacen = new FakeAlmacen();
    const bars = barrasTendencia();
    await conectarDibujos({ chart, symbol: 'EURUSD', timeframe: '15m', bars, almacen, coachVisible: true });

    chart.dibujos = [trendLine(bars)];
    chart.emitir('drawingCreate', { id: 'd1' });
    await reposar();
    const primera = almacen.registros[0]!.state.meta?.coach as { firma: string };

    chart.dibujos = [
      {
        ...trendLine(bars),
        anchors: [
          { time: bars[5]!.time, price: 103.3 },
          { time: bars[25]!.time, price: 105.3 },
        ],
      },
    ];
    chart.emitir('drawingUpdate', { id: 'd1' });
    await reposar();

    expect(almacen.registros).toHaveLength(1);
    const segunda = almacen.registros[0]!.state.meta?.coach as { firma: string | null };
    expect(segunda.firma).not.toBe(primera.firma);
  });

  test('borra el registro al quitar el dibujo', async () => {
    const chart = new FakeChart();
    const almacen = new FakeAlmacen();
    const bars = barrasTendencia();
    await conectarDibujos({ chart, symbol: 'EURUSD', timeframe: '15m', bars, almacen, coachVisible: true });

    chart.dibujos = [trendLine(bars)];
    chart.emitir('drawingCreate', { id: 'd1' });
    await reposar();

    chart.dibujos = [];
    chart.emitir('drawingRemove', { id: 'd1' });
    await reposar();

    expect(almacen.borrados).toEqual(['d1']);
    expect(almacen.registros).toHaveLength(0);
  });

  test('un tipo fuera del vocabulario se guarda sin firma y con motivo', async () => {
    const chart = new FakeChart();
    const almacen = new FakeAlmacen();
    const bars = barrasTendencia();
    await conectarDibujos({ chart, symbol: 'EURUSD', timeframe: '15m', bars, almacen, coachVisible: true });

    chart.dibujos = [
      {
        id: 'd2',
        type: 'fibRetracement',
        anchors: [
          { time: bars[5]!.time, price: 100 },
          { time: bars[25]!.time, price: 102 },
        ],
      },
    ];
    chart.emitir('drawingCreate', { id: 'd2' });
    await reposar();

    const coach = almacen.registros[0]!.state.meta?.coach as { firma: string | null; motivo: string | null };
    expect(coach.firma).toBeNull();
    expect(coach.motivo).toBe('tipo_no_aceptado');
  });

  test('ignora eventos sin id utilizable', async () => {
    const chart = new FakeChart();
    const almacen = new FakeAlmacen();
    await conectarDibujos({
      chart,
      symbol: 'EURUSD',
      timeframe: '15m',
      bars: barrasTendencia(),
      almacen,
      coachVisible: true,
    });

    chart.emitir('drawingCreate', null);
    chart.emitir('drawingCreate', 'texto');
    chart.emitir('drawingCreate', {});
    chart.emitir('drawingCreate', { data: { id: 42 } });
    chart.emitir('drawingRemove', { data: {} });
    await reposar();

    expect(almacen.registros).toHaveLength(0);
    expect(almacen.borrados).toHaveLength(0);
  });

  test('sincronizar reevalúa los dibujos que ya estaban en el chart', async () => {
    const chart = new FakeChart();
    const almacen = new FakeAlmacen();
    const bars = barrasTendencia();
    const captura = await conectarDibujos({
      chart,
      symbol: 'EURUSD',
      timeframe: '15m',
      bars,
      almacen,
      coachVisible: true,
      ahora: () => 123,
    });

    chart.dibujos = [trendLine(bars)];
    await captura.sincronizar();

    expect(almacen.registros).toHaveLength(1);
    expect(almacen.registros[0]!.updatedAt).toBe(123);
  });

  test('una actualización de un dibujo que ya no existe no guarda nada', async () => {
    const chart = new FakeChart();
    const almacen = new FakeAlmacen();
    await conectarDibujos({
      chart,
      symbol: 'EURUSD',
      timeframe: '15m',
      bars: barrasTendencia(),
      almacen,
      coachVisible: true,
    });

    chart.emitir('drawingUpdate', { id: 'fantasma' });
    await reposar();
    expect(almacen.registros).toHaveLength(0);
  });

  test('desconectar deja de escuchar', async () => {
    const chart = new FakeChart();
    const almacen = new FakeAlmacen();
    const bars = barrasTendencia();
    const captura = await conectarDibujos({
      chart,
      symbol: 'EURUSD',
      timeframe: '15m',
      bars,
      almacen,
      coachVisible: true,
    });
    captura.desconectar();

    chart.dibujos = [trendLine(bars)];
    chart.emitir('drawingCreate', { id: 'd1' });
    await reposar();
    expect(almacen.registros).toHaveLength(0);
  });
});

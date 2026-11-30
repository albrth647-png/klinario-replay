import { describe, expect, test } from 'vitest';

import type { Hallazgo } from '../src/coach/hallazgos';
import {
  aplicarFeedback,
  claveEstadoCoach,
  claveVariante,
  crearEstadoInicial,
  elegirFoco,
  esAnalisisNuevo,
  hashResumen,
  normalizarEstado,
  puedeEvaluar,
  registrarAnalisis,
  registrarExito,
  registrarFallo,
} from '../src/coach/estado';
import type { ResumenPanel } from '../src/coach/panel';

function h(id: Hallazgo['id'], params: Record<string, string | number> = {}, impacto = -1): Hallazgo {
  return { id, impacto, muestra: 5, params };
}

function resumen(overrides: Partial<ResumenPanel> = {}): ResumenPanel {
  return {
    clase: 'analizada',
    operaciones: 5,
    confianza: 'orientativa',
    estado: 'orientativo',
    fraseDatos: null,
    parametros: null,
    hallazgos: [],
    otros: [],
    veredicto: null,
    intencion: null,
    ...overrides,
  };
}

describe('coach v2: estado y política', () => {
  test('hashResumen es estable y cambia con los hallazgos', () => {
    const base = resumen({ hallazgos: [h('H-01', { n: 5 })] });
    expect(hashResumen(base)).toBe(hashResumen({ ...base, hallazgos: [...base.hallazgos] }));
    const cambiado = resumen({ hallazgos: [h('H-01', { n: 6 })] });
    expect(hashResumen(cambiado)).not.toBe(hashResumen(base));
  });

  test('sin dibujos tiene prioridad sobre cualquier hallazgo', () => {
    const r = resumen({ clase: 'sin_dibujos', hallazgos: [h('H-05', { coste: 2 })] });
    const foco = elegirFoco(r, crearEstadoInicial('X'), 100);
    expect(foco?.tipo).toBe('sin_dibujos');
  });

  test('el hallazgo de riesgo va por delante del de ejecución', () => {
    const r = resumen({ hallazgos: [h('H-08', { total: 3 }), h('H-05', { coste: 2 })] });
    const foco = elegirFoco(r, crearEstadoInicial('X'), 100);
    expect(foco?.hallazgoId).toBe('H-05');
  });

  test('una variante oculta se salta hasta su fecha de reaparición', () => {
    const hallazgo = h('H-05', { coste: 2 });
    const clave = claveVariante('X', hallazgo);
    const r = resumen({ hallazgos: [hallazgo] });
    const estado = crearEstadoInicial('X');
    estado.ocultos[clave] = 1000;
    expect(elegirFoco(r, estado, 500)?.hallazgoId).not.toBe('H-05');
    expect(elegirFoco(r, estado, 1500)?.hallazgoId).toBe('H-05');
  });

  test('refuerzo cuando la regla es válida y no hay problemas', () => {
    const r = resumen({
      veredicto: { estado: 'valida', metricas: { total: { operaciones: 5, expectancy: 1, profitFactor: 2 } } } as any,
    });
    const foco = elegirFoco(r, crearEstadoInicial('X'), 100);
    expect(foco?.tipo).toBe('refuerzo');
  });

  test('silencio cuando no hay foco útil', () => {
    const r = resumen({ veredicto: null });
    const foco = elegirFoco(r, crearEstadoInicial('X'), 100);
    expect(foco).toBeNull();
  });

  test('aplicarFeedback oculta 30 días salvo "útil"', () => {
    const hallazgo = h('H-05', { coste: 2 });
    const estado = crearEstadoInicial('X');
    estado.foco = {
      clave: claveVariante('X', hallazgo),
      tipo: 'hallazgo',
      hallazgoId: 'H-05',
      muestra: 5,
      params: hallazgo.params,
      desde: 0,
      criterio: 'riesgo',
    };
    const ocultado = aplicarFeedback(estado, 'no_util', 100);
    expect(ocultado.foco).toBeNull();
    expect(ocultado.ocultos[estado.foco!.clave]).toBe(100 + 30 * 24 * 60 * 60 * 1000);
    expect(ocultado.feedback.no_util).toBe(1);

    const util = aplicarFeedback(estado, 'util', 100);
    expect(util.foco).not.toBeNull();
    expect(util.ocultos[estado.foco!.clave]).toBeUndefined();
    expect(util.feedback.util).toBe(1);
  });

  test('registrarAnalisis detecta cambios de hash o de foco', () => {
    const estado = crearEstadoInicial('X');
    const foco = null;
    const primero = registrarAnalisis(estado, 'abc', foco, 10);
    expect(primero.cambio).toBe(true);
    expect(primero.estado.ultimoHash).toBe('abc');
    const segundo = registrarAnalisis(primero.estado, 'abc', foco, 20);
    expect(segundo.cambio).toBe(false);
    expect(esAnalisisNuevo(primero.estado, 'def')).toBe(true);
  });

  test('normalizarEstado descarta datos inválidos', () => {
    const estado = normalizarEstado({ version: 999, symbol: 'X' }, 'X');
    expect(estado).toEqual(crearEstadoInicial('X'));
    const valido = normalizarEstado(
      { version: 1, symbol: 'X', ultimoHash: 'h', ocultos: { a: 5 }, feedback: { util: 2, no_util: 1, ya_sabia: 0 } },
      'X',
    );
    expect(valido.ultimoHash).toBe('h');
    expect(valido.ocultos).toEqual({ a: 5 });
    expect(valido.feedback.util).toBe(2);
  });

  test('guardas de bucle: 3 fallos bloquean 60 s', () => {
    let estado = crearEstadoInicial('X');
    expect(puedeEvaluar(estado, 0)).toBe(true);
    estado = registrarFallo(estado, 0);
    estado = registrarFallo(estado, 0);
    estado = registrarFallo(estado, 0);
    expect(puedeEvaluar(estado, 1)).toBe(false);
    expect(puedeEvaluar(estado, 60_001)).toBe(true);
    estado = registrarExito(estado);
    expect(estado.fallosConsecutivos).toBe(0);
    expect(estado.bloqueadoHasta).toBe(0);
  });


  test('normalizarEstado descarta un foco inválido', () => {
    const estado = normalizarEstado(
      { version: 1, symbol: 'X', foco: { clave: 5, tipo: 'hallazgo' } },
      'X',
    );
    expect(estado.foco).toBeNull();
  });

  test('elegirFoco desempata por impacto cuando la prioridad coincide', () => {
    const r = resumen({
      hallazgos: [
        { id: 'H-01', impacto: -2, muestra: 5, params: { a: 1 } },
        { id: 'H-01', impacto: -5, muestra: 5, params: { b: 2 } },
      ],
      otros: [],
    });
    const foco = elegirFoco(r, crearEstadoInicial('X'), 100);
    expect(foco?.params).toEqual({ b: 2 });
  });

  test('aplicarFeedback sin foco no cambia el estado', () => {
    const estado = crearEstadoInicial('X');
    expect(aplicarFeedback(estado, 'util', 100)).toBe(estado);
  });

  test('hashResumen maneja veredicto nulo', () => {
    const r = resumen({ veredicto: null });
    expect(typeof hashResumen(r)).toBe('string');
  });
  test('claveEstadoCoach usa el símbodo como clave', () => {
    expect(claveEstadoCoach('EURUSD')).toBe('coach-estado:EURUSD');
  });
});

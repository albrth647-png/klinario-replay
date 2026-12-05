/**
 * Contrato del script: validación del JSON de 8 campos y script de ejemplo.
 *
 * Un script se valida entero antes de simularlo: un JSON roto, una variable que
 * no existe, una función desconocida o un campo fuera del contrato se rechazan
 * con un mensaje claro. Nada se ignora en silencio: un script a medias produciría
 * operaciones que nadie ha firmado.
 *
 * El formato es el mismo de `mt5-adversario/motor-reglas/reglas.json`, con las
 * claves de metadatos (`_nota`…) permitidas en la raíz.
 */

import { ErrorExpresion, evaluar, identificadoresDe } from './expresiones';
import type { ConfigScript, DireccionScript, ReglaScript, Script, VetoScript } from './tipos';

export class ErrorScript extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'ErrorScript';
  }
}

/** Temporalidades del motor. */
const TFS = new Set(['M1', 'M3', 'M5', 'M15', 'M30', 'H1', 'H4']);

const NOMBRES_BASE = new Set([
  'open',
  'high',
  'low',
  'close',
  'volume',
  'range',
  'body',
  'prev_open',
  'prev_high',
  'prev_low',
  'prev_close',
  'prev_range',
  'prev_body',
  'prev2_open',
  'prev2_high',
  'prev2_low',
  'prev2_close',
  'prev2_range',
  'prev2_body',
  'prev3_open',
  'prev3_high',
  'prev3_low',
  'prev3_close',
  'prev3_range',
  'prev3_body',
  'entrada',
  'stop',
  'atr14_prev',
  'atr14_prev2',
]);

const INDICADOR = /^(ema|sma|atr)\d+$/;

const CAMPOS_REGLA = new Set([
  'id',
  'descripcion',
  'tf_disparo',
  'tf_contexto',
  'contexto',
  'disparador',
  'direccion',
  'entrada',
  'stop',
  'objetivo',
  'caducidad',
  'dedupe_velas',
  'vetos',
]);

/** Cualquier variable vale `NaN`: la sintaxis y las funciones se validan igual. */
const CUALQUIERA = new Proxy({} as Record<string, number>, { get: () => Number.NaN });

function esRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function esNombreConocido(nombre: string): boolean {
  return NOMBRES_BASE.has(nombre) || INDICADOR.test(nombre);
}

function validarExpresion(valor: unknown, campo: string, id: string): string {
  if (typeof valor !== 'string' || !valor.trim()) {
    throw new ErrorScript(`«${id}»: falta «${campo}»`);
  }
  try {
    evaluar(valor, CUALQUIERA);
  } catch (error) {
    const detalle = error instanceof ErrorExpresion ? error.message : String(error);
    throw new ErrorScript(`«${id}»: «${campo}» no vale: ${detalle}`);
  }
  for (const nombre of identificadoresDe(valor)) {
    if (!esNombreConocido(nombre)) {
      throw new ErrorScript(`«${id}»: «${campo}» usa la variable desconocida «${nombre}»`);
    }
  }
  return valor;
}

function validarConfig(valor: unknown): ConfigScript {
  if (!esRegistro(valor)) throw new ErrorScript('Falta «config» con los costes');
  const numeros: Record<string, number> = {};
  for (const clave of ['spread_frac', 'slippage_frac'] as const) {
    const numero = valor[clave];
    if (typeof numero !== 'number' || !Number.isFinite(numero) || numero < 0) {
      throw new ErrorScript(`«config.${clave}» debe ser un número finito mayor o igual que 0`);
    }
    numeros[clave] = numero;
  }
  return { spread_frac: numeros['spread_frac']!, slippage_frac: numeros['slippage_frac']! };
}

function validarVetos(valor: unknown, id: string): VetoScript[] {
  if (valor === undefined) return [];
  if (!Array.isArray(valor)) throw new ErrorScript(`«${id}.vetos» debe ser una lista`);

  return valor.map((bruto, indice): VetoScript => {
    const donde = `«${id}.vetos[${indice}]»`;
    if (!esRegistro(bruto)) throw new ErrorScript(`${donde} debe ser un objeto`);

    if (bruto['tipo'] === 'rango_atr') {
      const mult = bruto['mult'];
      if (typeof mult !== 'number' || !Number.isFinite(mult) || mult <= 0) {
        throw new ErrorScript(`${donde}.mult debe ser un número finito mayor que 0`);
      }
      return { tipo: 'rango_atr', mult };
    }
    if (bruto['tipo'] === 'hora') {
      const desde = bruto['desde'];
      const hasta = bruto['hasta'];
      const horaValida = (hora: unknown) => Number.isInteger(hora) && (hora as number) >= 0 && (hora as number) <= 23;
      if (!horaValida(desde) || !horaValida(hasta)) {
        throw new ErrorScript(`${donde}.desde y .hasta deben ser horas enteras entre 0 y 23`);
      }
      return { tipo: 'hora', desde: desde as number, hasta: hasta as number };
    }
    if (bruto['tipo'] === 'spread') return { tipo: 'spread' };
    throw new ErrorScript(`${donde}.tipo desconocido: «${String(bruto['tipo'])}»`);
  });
}

function validarRegla(valor: unknown, ids: Set<string>): ReglaScript {
  if (!esRegistro(valor)) throw new ErrorScript('Cada regla debe ser un objeto');

  const id = valor['id'];
  if (typeof id !== 'string' || !id.trim()) throw new ErrorScript('Cada regla necesita un «id»');
  if (ids.has(id)) throw new ErrorScript(`«${id}» está repetida`);
  ids.add(id);

  for (const campo of Object.keys(valor)) {
    if (!CAMPOS_REGLA.has(campo)) throw new ErrorScript(`«${id}»: campo fuera del contrato: «${campo}»`);
  }

  const tfDisparo = valor['tf_disparo'];
  if (typeof tfDisparo !== 'string' || !TFS.has(tfDisparo)) {
    throw new ErrorScript(`«${id}.tf_disparo» desconocida: «${String(tfDisparo)}»`);
  }
  const tfContexto = valor['tf_contexto'];
  if (tfContexto !== undefined && tfContexto !== null) {
    if (typeof tfContexto !== 'string' || !TFS.has(tfContexto)) {
      throw new ErrorScript(`«${id}.tf_contexto» desconocida: «${String(tfContexto)}»`);
    }
  }
  const contexto =
    valor['contexto'] === undefined || valor['contexto'] === null
      ? null
      : validarExpresion(valor['contexto'], 'contexto', id);

  const direccion = valor['direccion'];
  if (direccion !== 'long' && direccion !== 'short') {
    throw new ErrorScript(`«${id}.direccion» debe ser long o short: «${String(direccion)}»`);
  }
  if (valor['entrada'] !== 'next_open') {
    throw new ErrorScript(`«${id}.entrada» solo admite next_open`);
  }

  const caducidad = valor['caducidad'];
  if (!Number.isInteger(caducidad) || (caducidad as number) < 1) {
    throw new ErrorScript(`«${id}.caducidad» debe ser un entero mayor o igual que 1`);
  }
  const dedupe = valor['dedupe_velas'];
  if (dedupe !== undefined && (!Number.isInteger(dedupe) || (dedupe as number) < 0)) {
    throw new ErrorScript(`«${id}.dedupe_velas» debe ser un entero mayor o igual que 0`);
  }

  return {
    id,
    ...(typeof valor['descripcion'] === 'string' ? { descripcion: valor['descripcion'] } : {}),
    tf_disparo: tfDisparo,
    tf_contexto: typeof tfContexto === 'string' ? tfContexto : null,
    contexto,
    disparador: validarExpresion(valor['disparador'], 'disparador', id),
    direccion: direccion as DireccionScript,
    entrada: 'next_open',
    stop: validarExpresion(valor['stop'], 'stop', id),
    objetivo: validarExpresion(valor['objetivo'], 'objetivo', id),
    caducidad: caducidad as number,
    ...(dedupe !== undefined ? { dedupe_velas: dedupe as number } : {}),
    vetos: validarVetos(valor['vetos'], id),
  };
}

/** Lee y valida un script. Lanza `ErrorScript` con el primer problema encontrado. */
export function parsearScript(texto: string): Script {
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch (error) {
    throw new ErrorScript(`JSON inválido: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!esRegistro(bruto)) throw new ErrorScript('El script debe ser un objeto JSON');

  for (const campo of Object.keys(bruto)) {
    // Las claves que empiezan por `_` son metadatos del archivo, no contrato.
    if (campo === 'config' || campo === 'reglas' || campo.startsWith('_')) continue;
    throw new ErrorScript(`Campo fuera del contrato en la raíz: «${campo}»`);
  }

  const config = validarConfig(bruto['config']);
  const lista = bruto['reglas'];
  if (!Array.isArray(lista) || lista.length === 0) {
    throw new ErrorScript('«reglas» debe ser una lista con al menos una regla');
  }
  const ids = new Set<string>();
  const reglas = lista.map((regla) => validarRegla(regla, ids));
  return { config, reglas };
}

/**
 * Script de ejemplo, listo para el panel del replay.
 *
 * Son dos rebotes en EMA30 (largo y corto) con el mismo contrato de 8 campos del
 * motor; sirven en cualquier dataset sin `contexto` (v1 no remuestrea H1).
 */
export const SCRIPT_EJEMPLO: Script = {
  config: { spread_frac: 0.0001, slippage_frac: 0.0002 },
  reglas: [
    {
      id: 'ema30_rebote_long',
      descripcion: 'Rebote en EMA30 con cierre por encima',
      tf_disparo: 'M1',
      tf_contexto: null,
      contexto: null,
      disparador: 'low <= ema30*1.0005 && close > ema30 && close > open',
      direccion: 'long',
      entrada: 'next_open',
      stop: 'min(low, entrada - 1.2*atr14)',
      objetivo: 'entrada + 2*(entrada - stop)',
      caducidad: 12,
      dedupe_velas: 3,
      vetos: [{ tipo: 'hora', desde: 22, hasta: 1 }],
    },
    {
      id: 'ema30_rebote_short',
      descripcion: 'Rebote en EMA30 con cierre por debajo',
      tf_disparo: 'M1',
      tf_contexto: null,
      contexto: null,
      disparador: 'high >= ema30*0.9995 && close < ema30 && close < open',
      direccion: 'short',
      entrada: 'next_open',
      stop: 'max(high, entrada + 1.2*atr14)',
      objetivo: 'entrada - 2*(stop - entrada)',
      caducidad: 12,
      dedupe_velas: 3,
      vetos: [{ tipo: 'hora', desde: 22, hasta: 1 }],
    },
  ],
};

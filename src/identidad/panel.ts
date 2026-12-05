/**
 * Cliente del panel de identidad.
 *
 * La app sigue siendo 100 % offline: si el panel no responde, no pasa nada.
 * Este módulo solo intenta registrar el equipo cuando puede; nunca bloquea.
 *
 * El flujo completo es:
 *   1. pedir un nonce al panel,
 *   2. atestiguar el hardware con ese nonce,
 *   3. enviar la cadena + SSAID + wallets,
 *   4. guardar lo que el panel devuelve como identidad del equipo.
 */

import { atestiguar, datosDelDispositivo, hayAtestacion } from './atestacion';

import { getMeta, setMeta } from '../data/db';
import { walletsPagados } from '../license/store';

/** URL por defecto del panel: el que corre el dueño en su máquina. */
export const URL_PANEL_POR_DEFECTO = 'http://127.0.0.1:8790';

/** Clave de `meta` donde se guarda la identidad registrada. */
export const CLAVE_IDENTIDAD = 'identidadAtestada';

/** Días tras los cuales conviene re-atestiguar aunque nada haya cambiado. */
export const DIAS_REATESTIGUACION = 30;

export type IdentidadLocal = {
  clave: string;
  pubkey: string;
  nivel: string;
  huellaHoja: string;
  atestadaEn: number;
  compartidas: string[];
  ssaid: string;
};

export type ResultadoVerificacion =
  | { ok: true; identidad: IdentidadLocal }
  | { ok: false; motivo: string };

type RespuestaNonce = { nonce: string; expira?: number };

type RespuestaAtestacion = {
  ok: boolean;
  motivo?: string;
  clave?: string;
  pubkey?: string;
  nivel?: string;
  huellaHoja?: string;
  compartidas?: string[];
};

function decodificarBase64Url(texto: string): Uint8Array {
  const base64 = texto.replace(/-/g, '+').replace(/_/g, '/');
  const relleno = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
  const binario = atob(base64 + relleno);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

function urlDe(panelUrl: string, ruta: string): string {
  const base = panelUrl.replace(/\/+$/, '');
  return `${base}${ruta}`;
}

/** Lee la identidad registrada, o `null` si el equipo nunca se atestiguó. */
export async function leerIdentidad(): Promise<IdentidadLocal | null> {
  const guardada = await getMeta<IdentidadLocal>(CLAVE_IDENTIDAD);
  if (!guardada || typeof guardada.clave !== 'string') return null;
  return guardada;
}

/** True si conviene re-atestiguar: sin identidad, caducada o cambiado el SSAID. */
export async function necesitaReatestiguar(ssaidActual?: string): Promise<boolean> {
  const identidad = await leerIdentidad();
  if (identidad === null) return true;
  const ahora = Math.floor(Date.now() / 1000);
  const limite = identidad.atestadaEn + DIAS_REATESTIGUACION * 86_400;
  if (ahora > limite) return true;
  if (ssaidActual !== undefined && ssaidActual !== '' && ssaidActual !== identidad.ssaid) {
    return true;
  }
  return false;
}

/**
 * Intenta registrar el equipo en el panel. Nunca lanza: si algo falla devuelve
 * `{ ok: false, motivo }` y la app sigue funcionando igual.
 */
export async function verificarConPanel(
  panelUrl: string = URL_PANEL_POR_DEFECTO,
  wallets?: string[],
): Promise<ResultadoVerificacion> {
  if (wallets === undefined || wallets.length === 0) {
    try {
      wallets = await walletsPagados();
    } catch {
      wallets = [];
    }
  }
  if (!hayAtestacion()) {
    return { ok: false, motivo: 'sin-atestacion' };
  }

  const dispositivo = await datosDelDispositivo();
  if (dispositivo === null) {
    return { ok: false, motivo: 'sin-dispositivo' };
  }

  let nonce: string;
  try {
    const respuesta = await fetch(urlDe(panelUrl, '/atestacion/nonce'), { method: 'POST' });
    if (!respuesta.ok) return { ok: false, motivo: `nonce-http-${respuesta.status}` };
    const cuerpo = (await respuesta.json()) as RespuestaNonce;
    if (typeof cuerpo.nonce !== 'string' || cuerpo.nonce === '') {
      return { ok: false, motivo: 'nonce-ilegible' };
    }
    nonce = cuerpo.nonce;
  } catch (error) {
    return { ok: false, motivo: error instanceof Error ? error.message : 'nonce-red' };
  }

  const atestacion = await atestiguar(decodificarBase64Url(nonce));
  if (atestacion === null) {
    return { ok: false, motivo: 'fallo-atestacion' };
  }

  let respuesta: RespuestaAtestacion;
  try {
    const r = await fetch(urlDe(panelUrl, '/atestacion'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        nonce,
        cadena: atestacion.cadena,
        ssaid: dispositivo.ssaid,
        wallets,
      }),
    });
    respuesta = (await r.json()) as RespuestaAtestacion;
    if (!r.ok || !respuesta.ok) {
      return { ok: false, motivo: respuesta.motivo ?? `http-${r.status}` };
    }
  } catch (error) {
    return { ok: false, motivo: error instanceof Error ? error.message : 'envio-red' };
  }

  if (typeof respuesta.clave !== 'string' || typeof respuesta.pubkey !== 'string') {
    return { ok: false, motivo: 'respuesta-ilegible' };
  }

  const identidad: IdentidadLocal = {
    clave: respuesta.clave,
    pubkey: respuesta.pubkey,
    nivel: respuesta.nivel ?? atestacion.nivel,
    huellaHoja: respuesta.huellaHoja ?? '',
    atestadaEn: Math.floor(Date.now() / 1000),
    compartidas: Array.isArray(respuesta.compartidas) ? respuesta.compartidas : [],
    ssaid: dispositivo.ssaid,
  };

  try {
    await setMeta(CLAVE_IDENTIDAD, identidad);
  } catch {
    // Se devuelve igual: la verificación fue buena aunque no se haya persistido.
  }

  return { ok: true, identidad };
}

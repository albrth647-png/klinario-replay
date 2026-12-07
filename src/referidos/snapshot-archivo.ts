/**
 * Acumulado firmado (`.klrsnap`) que el referidor carga en la app.
 *
 * El dueño lo genera con `tools/referidos.mjs snapshot <codigo>` y se lo envía
 * por Telegram. La app comprueba la firma con la misma clave pública P-256 que
 * ya usa para los `.lic`, recalcula el saldo desde los eventos y solo entonces
 * lo muestra: un archivo alterado no puede inflar lo que se debe.
 *
 * La firma usa WebCrypto, igual que `token.ts`; el resto es puro.
 */

import { fromBase64Url } from '../shared/pago/base64url.ts';
import { PUBKEY_JWK } from '../shared/pago/pubkey.ts';
import { validar } from './codigo.ts';
import type { Saldo } from './libro.ts';
import { verificarSnapshot, type Snapshot } from './snapshot.ts';

export const PREFIJO_SNAPSHOT = 'KLRSNP1';

/** Un archivo más grande que esto no es un snapshot: se rechaza sin parsear. */
export const MAX_TEXTO = 1_000_000;

export type MotivoArchivo = 'formato' | 'firma' | 'incoherente' | 'codigo_ajeno';

export type RevisionArchivo =
  | { ok: true; snapshot: Snapshot }
  | { ok: false; motivo: MotivoArchivo };

async function firmaValida(
  bytes: Uint8Array,
  firma: Uint8Array,
  pubkey: JsonWebKey,
): Promise<boolean> {
  try {
    const clave = await crypto.subtle.importKey(
      'jwk',
      pubkey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      clave,
      new Uint8Array(firma),
      new Uint8Array(bytes),
    );
  } catch {
    return false;
  }
}

/**
 * Verifica un `.klrsnap`. Con `codigo`, además exige que el snapshot sea del
 * código propio: el acumulado de otro referidor no se puede cargar.
 */
export async function leerSnapshot(
  texto: string,
  options: { codigo?: string; pubkey?: JsonWebKey } = {},
): Promise<RevisionArchivo> {
  if (typeof texto !== 'string' || texto.length === 0 || texto.length > MAX_TEXTO) {
    return { ok: false, motivo: 'formato' };
  }

  const partes = texto.trim().split('.');
  if (partes.length !== 3 || partes[0] !== PREFIJO_SNAPSHOT) {
    return { ok: false, motivo: 'formato' };
  }

  let bytes: Uint8Array;
  let firma: Uint8Array;
  let crudo: unknown;

  try {
    bytes = fromBase64Url(partes[1] as string);
    firma = fromBase64Url(partes[2] as string);
    crudo = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return { ok: false, motivo: 'formato' };
  }

  if (!(await firmaValida(bytes, firma, options.pubkey ?? PUBKEY_JWK))) {
    return { ok: false, motivo: 'firma' };
  }

  const revision = verificarSnapshot(crudo as Snapshot);
  if (!revision.ok) {
    const motivo: MotivoArchivo =
      revision.motivo === 'codigo' || revision.motivo === 'codigo_ajeno'
        ? 'codigo_ajeno'
        : 'incoherente';
    return { ok: false, motivo };
  }

  const snapshot = crudo as Snapshot;

  if (options.codigo !== undefined) {
    const propio = validar(options.codigo);
    if (!propio.ok || propio.codigo !== snapshot.codigo) {
      return { ok: false, motivo: 'codigo_ajeno' };
    }
  }

  return { ok: true, snapshot };
}

/** Lo que se guarda en la app una vez verificado el archivo. */
export type Acumulado = {
  v: 1;
  codigo: string;
  ts: number;
  saldo: Saldo;
};

export function acumuladoDe(snapshot: Snapshot): Acumulado {
  return { v: 1, codigo: snapshot.codigo, ts: snapshot.ts, saldo: snapshot.saldo };
}

/** Valida lo persistido: una edición a mano en IndexedDB no debe romper la vista. */
export function leerAcumulado(valor: unknown): Acumulado | null {
  if (typeof valor !== 'object' || valor === null) return null;
  const v = valor as Partial<Acumulado>;
  if (v.v !== 1 || typeof v.codigo !== 'string' || typeof v.ts !== 'number') return null;
  if (typeof v.saldo !== 'object' || v.saldo === null) return null;

  const saldo = v.saldo as Partial<Saldo>;
  const numeros: (keyof Saldo)[] = [
    'pendiente_dias',
    'disponible_dias',
    'aplicado_dias',
    'pendiente_usdt',
    'disponible_usdt',
    'pagado_usdt',
    'devengos',
  ];
  for (const clave of numeros) {
    if (typeof saldo[clave] !== 'number' || !Number.isFinite(saldo[clave])) return null;
  }

  return {
    v: 1,
    codigo: v.codigo,
    ts: v.ts,
    saldo: {
      codigo: v.codigo,
      pendiente_dias: saldo.pendiente_dias as number,
      disponible_dias: saldo.disponible_dias as number,
      aplicado_dias: saldo.aplicado_dias as number,
      pendiente_usdt: saldo.pendiente_usdt as number,
      disponible_usdt: saldo.disponible_usdt as number,
      pagado_usdt: saldo.pagado_usdt as number,
      devengos: saldo.devengos as number,
    },
  };
}

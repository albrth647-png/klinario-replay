/**
 * Lectura y verificación de un token `KLR1`.
 *
 * Regla del plan: se verifica la firma sobre los **bytes exactos** del payload y
 * se exige que esos bytes sean la forma canónica del JSON. Así un mismo
 * contenido tiene una única representación y no hay dos tokens válidos para lo
 * mismo.
 */

/*
 * Con extensión `.ts` en los imports de valor: este módulo lo ejecuta también
 * Node (tools/generar-licencia.mjs --verificar) sin compilar, y Node no resuelve
 * especificadores sin extensión.
 */
import { validar as validarCodigo } from '../referidos/codigo.ts';
import { fromBase64Url } from '../pago/base64url.ts';
import { canonicalJson, type JsonValue } from '../pago/canonical.ts';
import { PUBKEY_JWK } from '../pago/pubkey.ts';
import type { Net, PlanId, TokenPayload } from '../pago/types';

export const TOKEN_PREFIX = 'KLR1';

const PLANES: readonly PlanId[] = ['1m', '3m', '6m', '12m'];
const REDES: readonly Net[] = ['trc20', 'bep20'];
/** Tope defensivo: ningún plan vendido pasa de 10 años. */
const DIAS_MAXIMOS = 3650;

export type LicenseErrorCode =
  | 'FORMATO'
  | 'FIRMA'
  | 'VERSION'
  | 'CONTENIDO'
  | 'VENCIDO'
  | 'NO_VIGENTE'
  | 'EQUIPO';

export class LicenseError extends Error {
  readonly code: LicenseErrorCode;

  constructor(code: LicenseErrorCode, message: string) {
    super(message);
    this.name = 'LicenseError';
    this.code = code;
  }
}

export type VerifyOptions = {
  /** Clave pública del emisor. Por defecto, la embebida en la app. */
  pubkey?: JsonWebKey;
  /** Segundos Unix. Se inyecta en los tests para no depender del reloj. */
  now?: number;
  /** Huella del equipo actual. Sin ella no se comprueba el `hwid`. */
  hwid?: string;
};

/**
 * Verifica firma, formato, vigencia y equipo. Devuelve el payload o lanza
 * `LicenseError` con un código estable.
 */
export async function verifyToken(
  token: string,
  options: VerifyOptions = {},
): Promise<TokenPayload> {
  const partes = token.trim().split('.');
  if (partes.length !== 3 || partes[0] !== TOKEN_PREFIX) {
    throw new LicenseError('FORMATO', 'El token no tiene el formato KLR1.<payload>.<firma>');
  }

  let bytes: Uint8Array;
  let firma: Uint8Array;
  let texto: string;

  try {
    bytes = fromBase64Url(partes[1] as string);
    firma = fromBase64Url(partes[2] as string);
    texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new LicenseError('FORMATO', 'El token tiene partes que no son base64url o UTF-8');
  }

  if (!(await firmaValida(bytes, firma, options.pubkey ?? PUBKEY_JWK))) {
    throw new LicenseError('FIRMA', 'La firma no corresponde a este contenido');
  }

  let crudo: unknown;
  try {
    crudo = JSON.parse(texto);
  } catch {
    throw new LicenseError('CONTENIDO', 'El payload no es JSON');
  }

  const payload = validarPayload(crudo);

  if (canonicalJson(payload as unknown as JsonValue) !== texto) {
    throw new LicenseError('FORMATO', 'El payload no está en forma canónica');
  }

  const ahora = options.now ?? Math.floor(Date.now() / 1000);

  if (ahora < payload.notBefore) {
    throw new LicenseError('NO_VIGENTE', 'La licencia todavía no está vigente');
  }
  if (ahora >= payload.expiresAt) {
    throw new LicenseError('VENCIDO', 'La licencia venció');
  }
  if (payload.hwid !== '' && payload.hwid !== options.hwid) {
    throw new LicenseError('EQUIPO', 'La licencia pertenece a otro equipo');
  }

  return payload;
}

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

function validarPayload(valor: unknown): TokenPayload {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    throw new LicenseError('CONTENIDO', 'El payload no es un objeto');
  }

  const o = valor as Record<string, unknown>;

  if (o.v !== 1) {
    if (typeof o.v === 'number') {
      throw new LicenseError('VERSION', `Versión de token no soportada: ${o.v}`);
    }
    throw new LicenseError('CONTENIDO', 'Falta la versión del token');
  }

  if (typeof o.pid !== 'string' || o.pid === '') {
    throw new LicenseError('CONTENIDO', 'Falta el identificador del pedido');
  }
  if (typeof o.plan !== 'string' || !PLANES.includes(o.plan as PlanId)) {
    throw new LicenseError('CONTENIDO', 'Plan desconocido');
  }
  if (!enteroPositivo(o.days) || o.days > DIAS_MAXIMOS) {
    throw new LicenseError('CONTENIDO', 'Días inválidos');
  }
  if (!enteroPositivo(o.issuedAt) || !enteroPositivo(o.notBefore) || !enteroPositivo(o.expiresAt)) {
    throw new LicenseError('CONTENIDO', 'Fechas inválidas');
  }
  if (o.expiresAt <= o.notBefore) {
    throw new LicenseError('CONTENIDO', 'El vencimiento no es posterior al inicio');
  }
  if (typeof o.hwid !== 'string') {
    throw new LicenseError('CONTENIDO', 'Huella de equipo inválida');
  }
  if (!Array.isArray(o.pays)) {
    throw new LicenseError('CONTENIDO', 'Falta la lista de pagos');
  }

  for (const pago of o.pays) {
    if (typeof pago !== 'object' || pago === null || Array.isArray(pago)) {
      throw new LicenseError('CONTENIDO', 'Pago inválido');
    }
    const p = pago as Record<string, unknown>;
    if (typeof p.net !== 'string' || !REDES.includes(p.net as Net)) {
      throw new LicenseError('CONTENIDO', 'Red de pago desconocida');
    }
    if (typeof p.txid !== 'string' || p.txid === '') {
      throw new LicenseError('CONTENIDO', 'TXID vacío');
    }
    if (typeof p.amount !== 'string' || !/^[0-9]+$/.test(p.amount)) {
      throw new LicenseError('CONTENIDO', 'Monto inválido: debe ir en unidades mínimas');
    }
    if (!enteroPositivo(p.at) && p.at !== 0) {
      throw new LicenseError('CONTENIDO', 'Fecha de pago inválida');
    }
  }

  /*
   * Campos de referidos: opcionales a propósito, para que los `.lic` emitidos
   * antes de existir el programa sigan verificando. Cuando están, se validan y
   * se devuelven: si se devolvieran como `undefined`, `canonicalJson` lanzaría y
   * un token legítimo se rechazaría como corrupto.
   */
  const ref = codigoOpcional(o.ref, 'ref');
  const codigoPropio = codigoOpcional(o.codigo_propio, 'codigo_propio');
  const diasExtra = enteroOpcional(o.dias_extra, 'dias_extra');
  const motor = enteroOpcional(o.motor, 'motor');

  if (motor !== undefined && (motor < 1 || motor > 1000)) {
    throw new LicenseError('CONTENIDO', 'Versión de motor inválida');
  }
  if (diasExtra !== undefined && diasExtra > Math.max(1, Math.floor(o.days / 10))) {
    throw new LicenseError('CONTENIDO', 'Los días extra superan el 10 % del plan');
  }
  if (o.expiresAt - o.notBefore < (o.days + (diasExtra ?? 0)) * 86_400) {
    throw new LicenseError('CONTENIDO', 'El vencimiento no cubre los días declarados');
  }

  return {
    v: 1,
    pid: o.pid,
    plan: o.plan as PlanId,
    days: o.days,
    issuedAt: o.issuedAt,
    notBefore: o.notBefore,
    expiresAt: o.expiresAt,
    hwid: o.hwid,
    ...(ref !== undefined ? { ref } : {}),
    ...(diasExtra !== undefined ? { dias_extra: diasExtra } : {}),
    ...(codigoPropio !== undefined ? { codigo_propio: codigoPropio } : {}),
    ...(motor !== undefined ? { motor } : {}),
    pays: o.pays as TokenPayload['pays'],
  };
}

/** Código de referido opcional: ausente, o con checksum válido. */
function codigoOpcional(valor: unknown, campo: string): string | undefined {
  if (valor === undefined) return undefined;
  if (typeof valor !== 'string') throw new LicenseError('CONTENIDO', `${campo} inválido`);
  const revision = validarCodigo(valor);
  if (!revision.ok) throw new LicenseError('CONTENIDO', `${campo} no es un código válido`);
  return revision.codigo;
}

/** Entero opcional no negativo, con el mismo tope defensivo que `days`. */
function enteroOpcional(valor: unknown, campo: string): number | undefined {
  if (valor === undefined) return undefined;
  if (typeof valor !== 'number' || !Number.isInteger(valor) || valor < 0 || valor > DIAS_MAXIMOS) {
    throw new LicenseError('CONTENIDO', `${campo} inválido`);
  }
  return valor;
}

function enteroPositivo(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isInteger(valor) && valor > 0;
}

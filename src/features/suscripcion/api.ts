/**
 * Cliente del entitlement SaaS.
 *
 * Con backend configurado (`VITE_KLINARIO_API`), la app exige una cuenta
 * (provisional por dispositivo) y valida el entitlement firmado EdDSA.
 * Sin backend, la app sigue funcionando 100 % offline como hasta ahora.
 */

import { jwtVerify, importSPKI } from 'jose';
import { entitlementActivo, type Entitlement } from '../../shared/entitlement';
import type { PlanId } from '../../shared/pago/types';
import {
  obtenerAccessToken,
  refreshTokens as refreshTokensServidor,
  deviceAuth as deviceAuthServidor,
  sesionCerrada,
} from '../../auth/servidor';

const API_CONFIGURADA = String((import.meta.env.VITE_KLINARIO_API as string | undefined) ?? '').replace(/\/+$/, '');
// Igual que el cliente de auth: en producción se usa el worker desplegado
// aunque el build no traiga VITE_KLINARIO_API. Sin este respaldo el
// entitlement caía siempre en modo lectura dentro de la PWA/APK.
const BASE =
  API_CONFIGURADA !== ''
    ? API_CONFIGURADA
    : import.meta.env.PROD
      ? 'https://klinario-saas.yurislay9.workers.dev'
      : '';

// Clave pública EdDSA embebida (SPKI base64). Debe coincidir con
// ENTITLEMENT_PUBLIC_KEY del worker.
const PUBLIC_KEY_SPKI = 'MCowBQYDK2VwAyEA1Y1ma36kUx6bR4lUOkMIPMj4fl4LtG9DCkayt1B9Rjc=';

const LS_CACHE = 'klinario_entitlement_cache';

type RespuestaEntitlement = {
  status?: string;
  plan?: string | null;
  /** El worker lo envía en segundos Unix (número). Se acepta string por compatibilidad. */
  expires_at?: number | string | null;
  features?: string[];
  token?: string | null;
};

/** Normaliza el vencimiento a segundos Unix. */
function segundosDeExpiracion(valor: number | string | null | undefined): number {
  if (typeof valor === 'number' && Number.isFinite(valor)) return Math.floor(valor);
  if (typeof valor === 'string' && valor !== '') {
    const fecha = new Date(valor).getTime();
    return Number.isFinite(fecha) ? Math.floor(fecha / 1000) : 0;
  }
  return 0;
}

async function importarClavePublica() {
  const pem = `-----BEGIN PUBLIC KEY-----\n${PUBLIC_KEY_SPKI}\n-----END PUBLIC KEY-----`;
  return importSPKI(pem, 'EdDSA');
}

async function verificarToken(token: string): Promise<Record<string, unknown> | null> {
  try {
    const key = await importarClavePublica();
    const { payload } = await jwtVerify(token, key, { algorithms: ['EdDSA'] });
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

function lecturaEntitlement(): Entitlement {
  return {
    estado: 'lectura',
    expiresAt: 0,
    diasRestantes: 0,
    puedeReplay: false,
    puedeDescargar: false,
    puedeExportar: false,
    puedeImportar: false,
    coachVisible: false,
    puedePapel: false,
    puedeScript: false,
    puedeMt5: false,
    puedeDescargarUno: false,
  };
}

function desdeToken(payload: Record<string, unknown>, datos: RespuestaEntitlement): Entitlement {
  const status = typeof payload.status === 'string' ? payload.status : (datos.status ?? 'none');
  // Fase 1 (planes por nivel): el Worker ya no emite 'trial'. Esencial llega
  // como status 'none'/'expired'/'cancelled' con plan 'esencial' y sus
  // features firmadas: se mapea a licencia y mandan las features del token
  // (sin export/coach/script/mt5 en Esencial). Se conserva 'trial' -> 'prueba'
  // solo para leer tokens viejos durante su gracia de 24 h.
  const esEsencial =
    (status === 'none' || status === 'expired' || status === 'cancelled') &&
    (payload['plan'] === 'esencial' || datos.plan === 'esencial');
  const estado =
    status === 'active' || esEsencial
      ? 'licencia'
      : status === 'trial'
        ? 'prueba'
        : 'lectura';

  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  // S5-6: manda el JWT verificado. El cuerpo HTTP solo rellena si el token no
  // trae exp (no al revés: el cuerpo no está firmado).
  const delServidor = segundosDeExpiracion(datos.expires_at);
  const expiresAt = exp > 0 ? exp : delServidor > 0 ? delServidor : 0;

  const seguro = Number.isFinite(expiresAt) ? expiresAt : 0;
  const diasRestantes = Math.max(0, Math.ceil((seguro - Date.now() / 1000) / 86_400));
  const activo = estado !== 'lectura' && seguro > Date.now() / 1000 - 86_400;

  // El servidor decide las features; si el token las trae, mandan. Si no,
  // se conserva el comportamiento anterior (todo abierto con derecho activo).
  const features = Array.isArray(payload['features'])
    ? (payload['features'] as unknown[]).filter((f): f is string => typeof f === 'string')
    : null;
  const tiene = (feature: string): boolean =>
    activo && (features === null || features.includes(feature));

  return {
    estado: activo ? estado : 'lectura',
    expiresAt: seguro,
    diasRestantes,
    puedeReplay: tiene('replay'),
    // B2 (decidido) + Fase 2: «descargar datos» es el permiso único ligado a
    // `export`. Esencial no recibe `export` en Fase 1, pero sí puede
    // descargar **1 solo activo de Binance**: ese cupo se deriva sin
    // abrir exportar, con `puedeDescargarUno` (solo Binance, 1 símbolo).
    puedeDescargar: tiene('download') || tiene('export'),
    puedeDescargarUno: !tiene('export') && tiene('replay'),
    puedeExportar: tiene('export'),
    puedeImportar: tiene('import'),
    coachVisible: tiene('coach'),
    // Fase 2: el papel completo y script/MT5 ya vienen firmados por nivel.
    // Sin array de features (tokens viejos) manda la compatibilidad histórica:
    // todo abierto con derecho activo, como hacía `tiene()`.
    puedePapel: tiene('export'),
    puedeScript: tiene('script'),
    puedeMt5: tiene('mt5'),
  };
}

async function leerRemoto(): Promise<Entitlement> {
  let access = await obtenerAccessToken();

  if (access === null || access === '') {
    const t = await deviceAuthServidor();
    if (t !== null) access = t.access_token;
  }

  if (access === null || access === '') {
    return lecturaEntitlement();
  }

  let res: Response;
  try {
    res = await fetch(`${BASE}/api/entitlement`, {
      headers: { accept: 'application/json', authorization: `Bearer ${access}` },
    });
  } catch {
    // Sin red: intentar caché verificado.
    return leerCache();
  }

  if (res.status === 401) {
    const t = await refreshTokensServidor();
    if (t !== null) {
      access = t.access_token;
      try {
        res = await fetch(`${BASE}/api/entitlement`, {
          headers: { accept: 'application/json', authorization: `Bearer ${access}` },
        });
      } catch {
        return leerCache();
      }
    } else {
      return lecturaEntitlement();
    }
  }

  if (!res.ok) return lecturaEntitlement();

  const body = (await res.json()) as { data?: RespuestaEntitlement };
  const data = body.data ?? {};

  if (typeof data.token === 'string' && data.token !== '') {
    const payload = await verificarToken(data.token);
    if (payload !== null) {
      localStorage.setItem(LS_CACHE, JSON.stringify({ token: data.token, data }));
      return desdeToken(payload, data);
    }
  }

  // Sin token válido: fail-closed.
  return lecturaEntitlement();
}

async function leerCache(): Promise<Entitlement> {
  const raw = localStorage.getItem(LS_CACHE);
  if (raw === null) return lecturaEntitlement();
  try {
    const cached = JSON.parse(raw) as { token: string; data: RespuestaEntitlement };
    const payload = await verificarToken(cached.token);
    if (payload === null) return lecturaEntitlement();
    const exp = typeof payload.exp === 'number' ? payload.exp : 0;
    if (exp > 0 && exp <= Date.now() / 1000) return lecturaEntitlement();
    return desdeToken(payload, cached.data ?? {});
  } catch {
    return lecturaEntitlement();
  }
}

/** Lee el derecho vigente. */
export async function leerEntitlement(): Promise<Entitlement> {
  // S5-4: con la sesion cerrada en este dispositivo (cierre suave), el derecho
  // no se resucita ni desde la red ni desde la cache: lectura inmediata.
  // Las credenciales se conservan para reentrar sin codigo, pero el acceso
  // queda cerrado hasta que el usuario vuelva a entrar (desbloquear).
  try {
    if (await sesionCerrada()) return lecturaEntitlement();
  } catch {
    /* si secureStorage no responde, se sigue el camino normal (fail-closed abajo) */
  }

  // Sin backend configurado solo el build de desarrollo mantiene el acceso;
  // un APK de producción sin URL cae en modo lectura (fail-closed).
  if (BASE === '') {
    return import.meta.env.DEV ? entitlementActivo() : lecturaEntitlement();
  }

  try {
    return await leerRemoto();
  } catch {
    return lecturaEntitlement();
  }
}

// ── Planes y checkout (pago) ─────────────────────────────────────────

/** Planes de compra vigentes. Esencial no se compra: es el plan gratis. */
export const PLANES_COMPRA: readonly PlanId[] = ['pulso', 'precision', 'arsenal'];

export type PlanCompra = {
  id: PlanId;
  dias: number;
  centavos: number;
};

export type CheckoutResultado =
  | { ok: true; paymentUrl: string; amountCentavos: number }
  | { ok: false; code?: string };

type RespuestaCheckout = {
  payment_url?: unknown;
  amount_centavos?: unknown;
};

function esPlanCompra(valor: unknown): valor is PlanId {
  return typeof valor === 'string' && (PLANES_COMPRA as readonly string[]).includes(valor);
}

function esUrlAtlos(valor: string): boolean {
  try {
    const url = new URL(valor);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'atlos.io' || url.hostname === 'www.atlos.io')
    );
  } catch {
    return false;
  }
}

/** Token de acceso guardado; si falta, se crea la sesión del dispositivo. */
async function tokenDeAcceso(): Promise<string | null> {
  let access = await obtenerAccessToken();
  if (access === null || access === '') {
    const t = await deviceAuthServidor();
    if (t !== null) access = t.access_token;
  }
  return access !== null && access !== '' ? access : null;
}

/**
 * Planes que se pueden comprar, tal como los publica el servidor.
 *
 * Solo quedan los tres planes de compra vigentes, ordenados por precio:
 * una fila vieja en la base de datos no se muestra ni se puede comprar.
 * Sin servidor configurado, sin red o con respuesta rara: ningún plan.
 */
export async function leerPlanes(): Promise<PlanCompra[]> {
  if (BASE === '') return [];

  let res: Response;
  try {
    res = await fetch(`${BASE}/api/plans`, { headers: { accept: 'application/json' } });
  } catch {
    return [];
  }
  if (!res.ok) return [];

  let filas: unknown;
  try {
    const body = (await res.json()) as { data?: unknown };
    filas = body.data;
  } catch {
    return [];
  }
  if (!Array.isArray(filas)) return [];

  const planes: PlanCompra[] = [];
  for (const fila of filas) {
    if (typeof fila !== 'object' || fila === null) continue;
    const { id, dias, centavos } = fila as Record<string, unknown>;
    if (!esPlanCompra(id)) continue;
    if (typeof dias !== 'number' || !Number.isFinite(dias) || dias <= 0) continue;
    if (typeof centavos !== 'number' || !Number.isFinite(centavos) || centavos <= 0) continue;
    planes.push({ id, dias: Math.floor(dias), centavos: Math.floor(centavos) });
  }
  planes.sort((a, b) => a.centavos - b.centavos);
  return planes;
}

async function pedirCheckout(
  access: string,
  planId: PlanId,
  ref: string | null,
): Promise<Response> {
  const cuerpo: Record<string, string> = { planId };
  if (ref !== null && ref !== '') cuerpo['ref'] = ref;
  return fetch(`${BASE}/api/checkout`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      authorization: `Bearer ${access}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(cuerpo),
  });
}

/** Código de error que devuelve el servidor, si lo trae. */
async function codigoDeError(res: Response): Promise<string | undefined> {
  try {
    const body = (await res.json()) as { error?: { code?: unknown } };
    return typeof body.error?.code === 'string' && body.error.code !== ''
      ? body.error.code
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Crea la orden de pago de un plan y devuelve la dirección de ATLOS.
 *
 * Reusa el mismo criterio que `leerRemoto`: token guardado o sesión del
 * dispositivo, un reintento tras refrescar el token ante un 401 (sin
 * sesión válida), y ningún fallo abre una dirección de pago. La dirección solo
 * se acepta si es `https` de ATLOS, igual que valida el servidor.
 * El cobro real nunca ocurre aquí: el usuario paga en la página de ATLOS.
 */
export async function crearCheckout(
  planId: PlanId,
  ref: string | null = null,
): Promise<CheckoutResultado> {
  if (!esPlanCompra(planId)) return { ok: false, code: 'invalid_plan' };
  if (BASE === '') return { ok: false, code: 'sin_sesion' };

  const access = await tokenDeAcceso().catch(() => null);
  if (access === null) return { ok: false, code: 'sin_sesion' };

  const refLimpio = ref !== null && ref.trim() !== '' ? ref.trim().slice(0, 64) : null;

  let res: Response;
  try {
    res = await pedirCheckout(access, planId, refLimpio);
  } catch {
    return { ok: false, code: 'red' };
  }

  if (res.status === 401) {
    const t = await refreshTokensServidor().catch(() => null);
    if (t === null) return { ok: false, code: 'sin_sesion' };
    try {
      res = await pedirCheckout(t.access_token, planId, refLimpio);
    } catch {
      return { ok: false, code: 'red' };
    }
    if (res.status === 401) return { ok: false, code: 'sin_sesion' };
  }

  if (!res.ok) return { ok: false, code: await codigoDeError(res) };

  let data: RespuestaCheckout;
  try {
    const body = (await res.json()) as { data?: RespuestaCheckout };
    data = body.data ?? {};
  } catch {
    return { ok: false, code: 'atlos_error' };
  }

  if (typeof data.payment_url !== 'string' || !esUrlAtlos(data.payment_url)) {
    return { ok: false, code: 'atlos_error' };
  }
  const amount =
    typeof data.amount_centavos === 'number' && Number.isFinite(data.amount_centavos)
      ? Math.floor(data.amount_centavos)
      : 0;
  return { ok: true, paymentUrl: data.payment_url, amountCentavos: amount };
}
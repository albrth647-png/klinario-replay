/**
 * @deprecated Sistema de licencias legacy (token `.lic` firmado con TXID on-chain).
 * Klinario Replay migra a SaaS con entitlements firmados EdDSA (ver
 * `klinario-saas/`). Este archivo se mantiene solo para compatibilidad con
 * `.lic` existentes y la migración de usuarios locales; no añadir código nuevo
 * que dependa de él. Los tipos del SaaS viven en el Worker (`klinario-saas/src`).
 *
 * `PlanId` y `Net` siguen vigentes porque `plans.ts` y `referidos/` los usan;
 * `TokenPayload` y `PayRecord` son del formato `.lic` y están deprecados.
 */

/** Red de cobro. Cada una tiene su contrato, sus decimales y su forma de verificar. */
export type Net = 'trc20' | 'bep20';

/** Planes aprobados en el §8 del plan de pagos. */
export type PlanId = '1m' | '3m' | '6m' | '12m';

/**
 * @deprecated Parte del token `.lic` legacy (pago on-chain TXID). No usar en código nuevo.
 * Pago que respalda el token. `amount` va en unidades mínimas, como cadena.
 */
export type PayRecord = {
  net: Net;
  txid: string;
  amount: string;
  /** Segundos Unix del pago. */
  at: number;
  /** Origen del pago; solo en el registro local, no en el token firmado. */
  from?: string;
  /** Plan aplicado; solo en el registro local. */
  plan?: PlanId;
  /** Vencimiento resultante; solo en el registro local. */
  expiresAt?: number;
};

/**
 * @deprecated Formato del token `.lic` legacy. En SaaS el derecho de uso es el
 * entitlement firmado EdDSA emitido por el Worker. No usar en código nuevo.
 *
 * Contenido firmado de un `.lic`.
 *
 * Los campos son deliberadamente pocos: todo lo que no esté aquí no está
 * firmado, y por tanto no se puede creer.
 */
export type TokenPayload = {
  /** Versión del formato. Un token con otra versión se rechaza a propósito. */
  v: 1;
  /** Identificador del pedido, para cruzar con la planilla del dueño. */
  pid: string;
  plan: PlanId;
  /** Días que agrega el token. */
  days: number;
  /** Segundos Unix de emisión. */
  issuedAt: number;
  /** Desde cuándo vale. */
  notBefore: number;
  /** Vencimiento absoluto, en segundos Unix. */
  expiresAt: number;
  /** Huella del equipo; cadena vacía = licencia portátil. */
  hwid: string;
  /** TXID que pagaron el token; sirve de recibo y de anti-replay local. */
  pays: PayRecord[];
  /**
   * Código de quien trajo la venta. Va firmado para que la app pueda enseñarlo
   * y el dueño cruzarlo, sin poder inventarlo. Ausente en los `.lic` viejos.
   */
  ref?: string;
  /** Días extra por el referido. **Ya están dentro de `expiresAt`.** */
  dias_extra?: number;
  /** Código propio del comprador, para que la app sepa qué compartir. */
  codigo_propio?: string;
  /**
   * Versión del motor que emitió la licencia. Opcional para no invalidar los
   * `.lic` anteriores; cuando está, la app puede avisar de incompatibilidades.
   */
  motor?: number;
};

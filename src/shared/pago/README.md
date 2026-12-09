# Módulo Shared/Pago (Utilidades para Referidos)

## Descripción General

El sub-módulo **pago** (dentro de `src/shared/`) contiene utilidades compartidas con el módulo de referidos: tipos de red y plan, planes y precios, codificación base64url, checksum EIP-55 para direcciones Ethereum, y la clave pública para verificar snapshots firmados.

> **Nota**: El sistema de licencias legacy (tokens `.lic` firmados con TXID on-chain) fue eliminado. Este módulo ya no contiene `TokenPayload`, `PayRecord` ni serialización canónica. Solo se mantienen los tipos y funciones que `referidos/` necesita.

## Estructura

| Archivo | Responsabilidad |
|---------|-----------------|
| `types.ts` | Tipos `Net` (`'trc20' \| 'bep20'`), `PlanId` (`'1m' \| '3m' \| '6m' \| '12m'`) |
| `plans.ts` | Planes y montos (`PLANES`, `DECIMALES`, `montoEsperado`) |
| `base64url.ts` | Codificación/decodificación base64url (`toBase64Url`, `fromBase64Url`) |
| `eip55.ts` | Checksum EIP-55 para direcciones Ethereum (`esChecksumValido`, `conChecksum`) |
| `pubkey.ts` | Clave pública JWK (`PUBKEY_JWK`, `PUBKEY_ES_DEV`) para verificar snapshots |

## Exports Principales

```typescript
// types.ts
export type Net = 'trc20' | 'bep20';
export type PlanId = '1m' | '3m' | '6m' | '12m';

// plans.ts
export const PLANES: Readonly<Record<PlanId, Plan>>;
export const DECIMALES: Readonly<Record<Net, number>>;
export function montoEsperado(plan: PlanId, net: Net): bigint;

// base64url.ts
export function toBase64Url(bytes: Uint8Array): string;
export function fromBase64Url(text: string): Uint8Array;

// eip55.ts
export function esChecksumValido(direccion: string): boolean;
export function conChecksum(direccion: string): string;

// pubkey.ts
export const PUBKEY_JWK: JsonWebKey;
export const PUBKEY_ES_DEV: boolean;
```

## Límites

- **Solo utilidades para referidos**: no añadir código nuevo que dependa de este módulo para licencias.
- **El modelo SaaS** usa `src/shared/entitlement.ts` para derechos de uso.
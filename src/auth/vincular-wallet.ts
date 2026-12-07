// src/auth/vincular-wallet.ts
// Vincula la cuenta local (Argon2id) con la wallet cripto que pagó.
// La wallet es la identidad del usuario: si el usuario reinstala,
// puede recuperar su cuenta firmando un mensaje con la wallet.

import { secureStorage } from '../platform';

export interface WalletVinculada {
  tipo: 'TRC20' | 'BEP20';
  direccion: string;
  txid: string;
}

export async function vincularWallet(wallet: WalletVinculada): Promise<void> {
  await secureStorage.guardar('auth:wallet-tipo', wallet.tipo);
  await secureStorage.guardar('auth:wallet-direccion', wallet.direccion);
  await secureStorage.guardar('auth:wallet-txid', wallet.txid);
}

export async function obtenerWalletVinculada(): Promise<WalletVinculada | null> {
  const tipo = await secureStorage.leer('auth:wallet-tipo');
  const direccion = await secureStorage.leer('auth:wallet-direccion');
  const txid = await secureStorage.leer('auth:wallet-txid');

  if (!tipo || !direccion || !txid) return null;

  return {
    tipo: tipo as 'TRC20' | 'BEP20',
    direccion,
    txid,
  };
}

export async function tieneWalletVinculada(): Promise<boolean> {
  const wallet = await obtenerWalletVinculada();
  return wallet !== null;
}

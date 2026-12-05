/**
 * Puente con el plugin de atestación de Android (`plugins/atestacion`).
 *
 * En el APK habla con el Keystore del equipo; en la PWA y en los tests no hay
 * nada al otro lado, así que todo devuelve `null` en vez de reventar. La app
 * tiene que poder arrancar en el navegador sin atestación.
 *
 * Este módulo **no verifica** nada: solo produce la prueba. Quien decide si
 * confía es el verificador del panel, nunca el equipo que se está atestando.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';

export type NivelAtestacion = 'strongbox' | 'tee';

/** Cadena X.509 en base64, hoja primero. */
export type ResultadoAtestacion = {
  alias: string;
  cadena: string[];
  nivel: NivelAtestacion;
};

/** Firma P-256 en `r||s` de 64 bytes, base64. */
export type ResultadoFirma = {
  alias: string;
  firma: string;
};

export type DatosDispositivo = {
  ssaid: string;
  sdk: number;
  fabricante: string;
  modelo: string;
};

type PluginAtestacion = {
  attest(opciones: { challenge: string; alias?: string }): Promise<ResultadoAtestacion>;
  sign(opciones: { datos: string; alias?: string }): Promise<ResultadoFirma>;
  dispositivo(): Promise<DatosDispositivo>;
};

const Atestacion = registerPlugin<PluginAtestacion>('Atestacion');

/** Solo el APK de Android tiene Keystore; en web no hay nada que atestiguar. */
export function hayAtestacion(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/** Genera una clave atestada con el `challenge` que manda el panel. */
export async function atestiguar(challenge: Uint8Array): Promise<ResultadoAtestacion | null> {
  if (!hayAtestacion()) return null;
  return Atestacion.attest({ challenge: aBase64(challenge) });
}

/** Firma bytes con la clave atestada: prueba de posesión sin contraseña. */
export async function firmar(datos: Uint8Array): Promise<ResultadoFirma | null> {
  if (!hayAtestacion()) return null;
  return Atestacion.sign({ datos: aBase64(datos) });
}

/** SSAID y modelo: señal débil de correlación para el panel. */
export async function datosDelDispositivo(): Promise<DatosDispositivo | null> {
  if (!hayAtestacion()) return null;
  return Atestacion.dispositivo();
}

function aBase64(bytes: Uint8Array): string {
  let binario = '';
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return btoa(binario);
}

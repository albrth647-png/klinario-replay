/**
 * Identidad de cada instalación, tal como la ve el panel.
 *
 * Tres cosas atadas en un solo registro, y cada una cubre lo que la anterior no:
 *
 * 1. **SSAID seudonimizado**: dice "este es el mismo móvil" sin guardar el
 *    identificador del móvil. Un hash con sal fija del proyecto es suficiente
 *    para agrupar y no sirve para rastrear al usuario en otro sitio.
 * 2. **Clave pública de la keystore**: dice "esta atestación la firmó el TEE".
 *    Ojo: `attest()` borra el alias antes de generar, así que cada atestación
 *    trae una clave nueva. Por eso se guarda el histórico y se compara el SSAID,
 *    no la clave.
 * 3. **Wallets que han pagado**: la única identidad que el usuario no puede
 *    fabricar gratis. Es lo que hoy no existe: el `.lic` se ata a un UUID de
 *    `localStorage` que se copia con el portapapeles.
 *
 * Que dos identidades distintas reclamen la misma wallet es la señal de
 * multicuenta. No se rechaza la atestación (puede ser un cambio de móvil
 * legítimo): se marca y decide el dueño.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import type { NivelAtestacion } from '../verificador/atestacion.ts';

/** Cuántas claves públicas se conservan por equipo. */
const HISTORICO_PUBKEYS = 10;

export type Identidad = {
  /** Seudónimo del SSAID: 32 hex. */
  clave: string;
  /** Clave pública vigente (SPKI base64), la de la última atestación buena. */
  pubkey: string;
  /** Huella de la hoja que la respaldó, para cruzar con la lista de revocación. */
  huellaHoja: string;
  nivel: NivelAtestacion;
  versionAtestacion: number;
  /** Wallets que han pagado desde este equipo, normalizadas. */
  wallets: string[];
  primeraVez: number;
  ultimaVez: number;
  atestaciones: number;
  /** Todas las claves vistas, la más reciente al final. */
  pubkeys: string[];
};

export type AltaIdentidad = {
  ssaid: string;
  pubkey: string;
  huellaHoja: string;
  nivel: NivelAtestacion;
  versionAtestacion: number;
  wallets?: string[];
  ahora: number;
};

export type AltaRegistro = {
  identidad: Identidad;
  /** Claves de otras identidades que ya declaraban alguna de estas wallets. */
  compartidas: string[];
};

export type AlmacenIdentidades = {
  registrar(alta: AltaIdentidad): AltaRegistro;
  todas(): Identidad[];
  ruta: string;
};

/**
 * Seudónimo estable del SSAID.
 *
 * El SSAID cambia al restablecer de fábrica, y eso está bien: para el panel es
 * un equipo nuevo. Lo que no se guarda nunca es el valor original.
 */
export function seudonimo(ssaid: string): string {
  return createHash('sha256')
    .update(`klinario/ssaid/v1:${ssaid.trim()}`)
    .digest('hex')
    .slice(0, 32);
}

/** La wallet tal como se compara: sin espacios y en minúsculas. */
export function normalizarWallet(wallet: string): string {
  return wallet.trim().toLowerCase();
}

type Archivo = { v: 1; identidades: Record<string, Identidad> };

function leerArchivo(ruta: string): Archivo {
  if (!existsSync(ruta)) return { v: 1, identidades: {} };
  const datos = JSON.parse(readFileSync(ruta, 'utf8')) as Partial<Archivo>;
  if (!datos.identidades || typeof datos.identidades !== 'object') {
    throw new Error(`${ruta} no tiene el formato esperado (v: 1, identidades)`);
  }
  return { v: 1, identidades: datos.identidades };
}

function escribirArchivo(ruta: string, archivo: Archivo): void {
  mkdirSync(dirname(ruta), { recursive: true });
  // Temporal + rename: un corte a mitad no deja el fichero a medias.
  const temporal = `${ruta}.tmp`;
  writeFileSync(temporal, `${JSON.stringify(archivo, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporal, ruta);
}

/** Abre (o crea al primer registro) el almacén en disco. */
export function abrirIdentidades(ruta: string): AlmacenIdentidades {
  const archivo = leerArchivo(ruta);

  return {
    ruta,

    registrar(alta: AltaIdentidad): AltaRegistro {
      const clave = seudonimo(alta.ssaid);
      const previa = archivo.identidades[clave];
      const wallets = (alta.wallets ?? []).map(normalizarWallet).filter((w) => w !== '');

      const compartidas = new Set<string>();
      for (const [otraClave, otra] of Object.entries(archivo.identidades)) {
        if (otraClave === clave) continue;
        if (wallets.some((w) => otra.wallets.includes(w))) compartidas.add(otraClave);
      }

      const pubkeys = [...(previa?.pubkeys ?? [])];
      if (pubkeys[pubkeys.length - 1] !== alta.pubkey) pubkeys.push(alta.pubkey);

      const identidad: Identidad = {
        clave,
        pubkey: alta.pubkey,
        huellaHoja: alta.huellaHoja,
        nivel: alta.nivel,
        versionAtestacion: alta.versionAtestacion,
        wallets: [...new Set([...(previa?.wallets ?? []), ...wallets])],
        primeraVez: previa?.primeraVez ?? alta.ahora,
        ultimaVez: alta.ahora,
        atestaciones: (previa?.atestaciones ?? 0) + 1,
        pubkeys: pubkeys.slice(-HISTORICO_PUBKEYS),
      };

      archivo.identidades[clave] = identidad;
      escribirArchivo(ruta, archivo);

      return { identidad, compartidas: [...compartidas] };
    },

    todas(): Identidad[] {
      return Object.values(archivo.identidades).sort((a, b) => b.ultimaVez - a.ultimaVez);
    },
  };
}

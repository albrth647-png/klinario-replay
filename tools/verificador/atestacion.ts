/**
 * Verificador de atestación de clave de Android.
 *
 * Esto vive en el panel a propósito. El equipo que se atestigua no puede decidir
 * si su propia prueba es buena: si lo hiciera, bastaría con parchear el APK.
 * Google lo dice igual de claro: la validación va fuera del dispositivo.
 *
 * Entra la cadena X.509 que devuelve `attest()` y sale una decisión. Sin
 * dependencias: solo `node:crypto` para las firmas y un lector DER mínimo.
 *
 * Lo que se comprueba, y por qué:
 *
 * 1. **La cadena encadena** de hoja a raíz. Si no, cualquiera se inventa un
 *    certificado con la extensión rellena.
 * 2. **La raíz está en la lista empotrada.** Sin esto, el punto 1 solo demuestra
 *    que alguien firmó con su propia CA.
 * 3. **El `challenge` de la extensión es el que mandó el panel.** Sin esto, una
 *    atestación vieja se puede reutilizar como nueva.
 * 4. **El nivel es TEE o StrongBox.** Las claves en software no prueban hardware.
 * 5. **El arranque está verificado y el dispositivo bloqueado.** Un móvil con el
 *    bootloader abierto puede correr un Android modificado.
 *
 * Lo que NO comprueba: las fechas del certificado (el `challenge` ya impide
 * reutilizar, y un cert caducado aquí no añade nada) ni que el equipo sea el
 * mismo de la vez anterior (eso lo decide el panel con el SSAID y la wallet).
 */

import { X509Certificate } from 'node:crypto';

/** 1.3.6.1.4.1.11129.2.1.17 ya codificado: comparar bytes evita escribir un parser de OID. */
const OID_ATESTACION = Uint8Array.from([0x2b, 0x06, 0x01, 0x04, 0x01, 0xd6, 0x79, 0x02, 0x01, 0x11]);

const CLASE_UNIVERSAL = 0;
const CLASE_CONTEXTO = 2;
const ETIQUETA_SECUENCIA = 16;
const ETIQUETA_ROOT_OF_TRUST = 513;
const EXTENSION_EXTENSIONES = 3;

/** 0 software, 1 TEE, 2 StrongBox. */
const NIVEL_TEE = 1;
const NIVEL_STRONGBOX = 2;

export type NivelAtestacion = 'strongbox' | 'tee';

export type MotivoRechazo =
  | 'cadena-vacia'
  | 'certificado-ilegible'
  | 'cadena-rota'
  | 'raiz-no-confiable'
  | 'raiz-no-autofirmada'
  | 'revocado'
  | 'sin-extension'
  | 'extension-ilegible'
  | 'challenge-distinto'
  | 'nivel-no-confiable'
  | 'sin-root-of-trust'
  | 'boot-no-verificado'
  | 'dispositivo-desbloqueado';

export type ResultadoAtestacion =
  | {
      ok: true;
      nivel: NivelAtestacion;
      bootVerificado: true;
      dispositivoBloqueado: true;
      versionAtestacion: number;
      /** Huella SHA-256 del certificado hoja, en mayúsculas con dos puntos. */
      huellaHoja: string;
      /** Clave pública del equipo (SPKI base64): lo que el panel guarda como identidad. */
      pubkey: string;
    }
  | { ok: false; motivo: MotivoRechazo; detalle?: string };

export type OpcionesAtestacion = {
  /** Cadena en base64, hoja primero, tal como la devuelve el plugin. */
  cadena: string[];
  /** Nonce que el panel envió y espera encontrar dentro de la atestación. */
  challenge: Uint8Array;
  /** Raíces de confianza en base64 DER. Las de Google rotan: se actualizan aquí. */
  raices: string[];
  /**
   * Números de serie revocados, en el formato de
   * `android.googleapis.com/attestation/status`: hex minúscula, sin ceros a la
   * izquierda. Se comprueba **toda** la cadena, no solo la hoja: Google revoca
   * también CAs y lotes intermedios.
   */
  revocadas?: string[];
};

export function verificarAtestacion(opciones: OpcionesAtestacion): ResultadoAtestacion {
  const { cadena, challenge, raices } = opciones;

  if (cadena.length === 0) return { ok: false, motivo: 'cadena-vacia' };

  let certificados: X509Certificate[];
  let huellasRaiz: Set<string>;
  try {
    certificados = cadena.map((b64) => new X509Certificate(Buffer.from(b64, 'base64')));
    huellasRaiz = new Set(
      raices.map((b64) => new X509Certificate(Buffer.from(b64, 'base64')).fingerprint256),
    );
  } catch (error) {
    return { ok: false, motivo: 'certificado-ilegible', detalle: mensaje(error) };
  }

  const hoja = certificados[0];

  for (let i = 0; i < certificados.length - 1; i++) {
    if (!certificados[i].verify(certificados[i + 1].publicKey)) {
      return { ok: false, motivo: 'cadena-rota', detalle: `falla entre el ${i} y el ${i + 1}` };
    }
  }

  const raiz = certificados[certificados.length - 1];
  if (!huellasRaiz.has(raiz.fingerprint256)) {
    return { ok: false, motivo: 'raiz-no-confiable', detalle: raiz.fingerprint256 };
  }
  if (!raiz.checkIssued(raiz) || !raiz.verify(raiz.publicKey)) {
    return { ok: false, motivo: 'raiz-no-autofirmada' };
  }

  if (opciones.revocadas && opciones.revocadas.length > 0) {
    const revocadas = new Set(opciones.revocadas.map(normalizarSerie));
    const revocado = certificados.find((c) => revocadas.has(normalizarSerie(c.serialNumber)));
    if (revocado) return { ok: false, motivo: 'revocado', detalle: revocado.subject.replace(/\n/g, ' ') };
  }

  const lectura = leerAtestacion(new Uint8Array(hoja.raw));
  if (!lectura.ok) return lectura;

  const { extension, descripcion } = lectura;

  if (!iguales(descripcion.challenge, challenge)) {
    return { ok: false, motivo: 'challenge-distinto' };
  }

  if (descripcion.nivel !== NIVEL_TEE && descripcion.nivel !== NIVEL_STRONGBOX) {
    return { ok: false, motivo: 'nivel-no-confiable', detalle: `nivel ${descripcion.nivel}` };
  }

  let rootOfTrust: RootOfTrust | null;
  try {
    rootOfTrust = buscarRootOfTrust(extension, descripcion.te);
  } catch (error) {
    return { ok: false, motivo: 'extension-ilegible', detalle: mensaje(error) };
  }

  // Las claves de software y los Android anteriores a 9 no llevan rootOfTrust.
  // Que falte no se puede leer como "todo bien": se rechaza.
  if (!rootOfTrust) return { ok: false, motivo: 'sin-root-of-trust' };
  if (rootOfTrust.estado !== 0) {
    return { ok: false, motivo: 'boot-no-verificado', detalle: `estado ${rootOfTrust.estado}` };
  }
  if (!rootOfTrust.bloqueado) {
    return { ok: false, motivo: 'dispositivo-desbloqueado' };
  }

  return {
    ok: true,
    nivel: descripcion.nivel === NIVEL_STRONGBOX ? 'strongbox' : 'tee',
    bootVerificado: true,
    dispositivoBloqueado: true,
    versionAtestacion: descripcion.version,
    huellaHoja: hoja.fingerprint256,
    pubkey: hoja.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  };
}

/**
 * Serial a la forma de la lista de Google: minúsculas y sin ceros a la izquierda.
 *
 * `X509Certificate.serialNumber` viene en mayúsculas y con los ceros que tenga
 * el DER, así que comparar en crudo contra la lista falla por la forma y no por
 * el fondo: una clave revocada pasaría.
 */
export function normalizarSerie(serie: string): string {
  return serie.trim().toLowerCase().replace(/^0+(?=.)/, '');
}

// --- DER ------------------------------------------------------------------

type Tlv = {
  clase: number;
  construido: boolean;
  numero: number;
  valorInicio: number;
  valorFin: number;
  fin: number;
};

function leerTlv(buf: Uint8Array, pos: number, limite: number): Tlv {
  if (pos + 2 > limite) throw new Error('DER truncado');

  const primero = buf[pos];
  const clase = primero >> 6;
  const construido = (primero & 0x20) !== 0;
  let numero = primero & 0x1f;
  let p = pos + 1;

  if (numero === 0x1f) {
    numero = 0;
    let bytes = 0;
    for (;;) {
      if (p >= limite) throw new Error('DER truncado en la etiqueta');
      if (++bytes > 4) throw new Error('Etiqueta DER demasiado larga');
      const siguiente = buf[p++];
      numero = numero * 128 + (siguiente & 0x7f);
      if ((siguiente & 0x80) === 0) break;
    }
  }

  if (p >= limite) throw new Error('DER truncado en la longitud');
  let largo = buf[p++];
  if ((largo & 0x80) !== 0) {
    const bytes = largo & 0x7f;
    if (bytes === 0 || bytes > 4) throw new Error('Longitud DER no admitida');
    largo = 0;
    for (let i = 0; i < bytes; i++) {
      if (p >= limite) throw new Error('DER truncado en la longitud');
      largo = largo * 256 + buf[p++];
    }
  }

  const valorInicio = p;
  const valorFin = valorInicio + largo;
  if (valorFin > limite) throw new Error('DER truncado en el valor');

  return { clase, construido, numero, valorInicio, valorFin, fin: valorFin };
}

function* hijos(buf: Uint8Array, padre: Tlv): Generator<Tlv> {
  let pos = padre.valorInicio;
  while (pos < padre.valorFin) {
    const hijo = leerTlv(buf, pos, padre.valorFin);
    yield hijo;
    pos = hijo.fin;
  }
}

function partir(buf: Uint8Array, padre: Tlv): Tlv[] {
  return [...hijos(buf, padre)];
}

function primerHijo(buf: Uint8Array, padre: Tlv): Tlv {
  return leerTlv(buf, padre.valorInicio, padre.valorFin);
}

/** Localiza la extensión de atestación dentro del certificado hoja. */
function buscarExtensionAtestacion(der: Uint8Array): Uint8Array | null {
  const certificado = leerTlv(der, 0, der.length);
  const tbs = primerHijo(der, certificado);

  let extensiones: Tlv | null = null;
  for (const hijo of hijos(der, tbs)) {
    if (hijo.clase === CLASE_CONTEXTO && hijo.numero === EXTENSION_EXTENSIONES) {
      extensiones = hijo;
      break;
    }
  }
  if (!extensiones) return null;

  const lista = primerHijo(der, extensiones);
  for (const extension of hijos(der, lista)) {
    const partes = partir(der, extension);
    const oid = partes[0];
    if (!oid || !iguales(der.subarray(oid.valorInicio, oid.valorFin), OID_ATESTACION)) continue;

    // El valor va en un OCTET STRING que envuelve el DER de la KeyDescription.
    const valor = partes[partes.length - 1];
    return der.subarray(valor.valorInicio, valor.valorFin);
  }

  return null;
}

type DescripcionClave = {
  version: number;
  nivel: number;
  challenge: Uint8Array;
  /** AuthorizationList del TEE: ahí vive el rootOfTrust. */
  te: Tlv;
};

type Lectura =
  | { ok: true; extension: Uint8Array; descripcion: DescripcionClave }
  | { ok: false; motivo: MotivoRechazo; detalle?: string };

function leerAtestacion(der: Uint8Array): Lectura {
  let extension: Uint8Array | null;
  try {
    extension = buscarExtensionAtestacion(der);
  } catch (error) {
    return { ok: false, motivo: 'extension-ilegible', detalle: mensaje(error) };
  }
  if (!extension) return { ok: false, motivo: 'sin-extension' };

  try {
    return { ok: true, extension, descripcion: leerDescripcionClave(extension) };
  } catch (error) {
    return { ok: false, motivo: 'extension-ilegible', detalle: mensaje(error) };
  }
}

function leerDescripcionClave(valor: Uint8Array): DescripcionClave {
  const raiz = leerTlv(valor, 0, valor.length);
  const partes = partir(valor, raiz);

  // version, securityLevel, keymasterVersion, keymasterSecurityLevel,
  // attestationChallenge, uniqueId, softwareEnforced, teeEnforced.
  const version = partes[0];
  const nivel = partes[1];
  const challenge = partes[4];
  const te = partes[7];
  if (!version || !nivel || !challenge || !te) {
    throw new Error('KeyDescription incompleta');
  }

  return {
    version: entero(valor, version),
    nivel: entero(valor, nivel),
    challenge: valor.subarray(challenge.valorInicio, challenge.valorFin),
    te,
  };
}

type RootOfTrust = {
  bloqueado: boolean;
  /** 0 verificado, 1 autofirmado, 2 sin verificar, 3 fallido. */
  estado: number;
};

function buscarRootOfTrust(buf: Uint8Array, tee: Tlv): RootOfTrust | null {
  for (const entrada of hijos(buf, tee)) {
    if (entrada.clase !== CLASE_CONTEXTO || entrada.numero !== ETIQUETA_ROOT_OF_TRUST) continue;

    // La etiqueta puede envolver la SEQUENCE (forma explícita) o llevar los
    // campos sueltos (implícita). Se aceptan las dos, que es lo que hay ahí fuera.
    const primero = primerHijo(buf, entrada);
    const contenedor =
      primero.clase === CLASE_UNIVERSAL &&
      primero.numero === ETIQUETA_SECUENCIA &&
      primero.fin === entrada.valorFin
        ? primero
        : entrada;

    const campos = partir(buf, contenedor);
    // verifiedBootKey, deviceLocked, verifiedBootState [, verifiedBootHash].
    const bloqueado = campos[1];
    const estado = campos[2];
    if (!bloqueado || !estado) return null;

    return {
      bloqueado: buf[bloqueado.valorInicio] !== 0,
      estado: entero(buf, estado),
    };
  }

  return null;
}

function entero(buf: Uint8Array, tlv: Tlv): number {
  let valor = 0;
  for (let i = tlv.valorInicio; i < tlv.valorFin; i++) valor = valor * 256 + buf[i];
  return valor;
}

function iguales(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let distinto = 0;
  for (let i = 0; i < a.length; i++) distinto |= a[i] ^ b[i];
  return distinto === 0;
}

function mensaje(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

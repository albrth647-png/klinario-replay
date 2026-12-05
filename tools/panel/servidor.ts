/**
 * Panel de identidad: emite el nonce, verifica la atestación y guarda el equipo.
 *
 * Dos rutas y una de lectura. Nada más, y a propósito: la app sigue siendo 100 %
 * offline, así que este servidor **no autoriza nada**. Si está caído, el replay
 * funciona igual; lo único que no ocurre es que el equipo quede registrado.
 *
 * La cripto vive aquí y no en el dispositivo por el motivo de siempre: quien se
 * atestigua no puede decidir si su propia prueba es buena.
 *
 *   POST /atestacion/nonce  → { nonce, expira }
 *   POST /atestacion        → verifica la cadena y registra el equipo
 *   GET  /dispositivos      → listado (necesita KLINARIO_PANEL_CLAVE)
 *   GET  /salud             → cuántas raíces y revocaciones hay cargadas
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { abrirIdentidades, type AlmacenIdentidades } from './identidades.ts';
import { crearNonces, type AlmacenNonces } from './nonces.ts';
import { cargarRaices, cargarRevocadas } from './raices.ts';
import { verificarAtestacion } from '../verificador/atestacion.ts';

/** Un cuerpo mayor que esto no es una atestación. */
const MAX_CUERPO = 64 * 1024;

export type OpcionesServidor = {
  identidades: AlmacenIdentidades;
  nonces: AlmacenNonces;
  raices: string[];
  revocadas?: string[];
  ahora?: () => number;
  /** Secreto del listado. Sin él la ruta responde 404, no 401: no se anuncia. */
  clave?: string;
};

function responder(res: ServerResponse, estado: number, cuerpo: unknown): void {
  const texto = JSON.stringify(cuerpo);
  res.writeHead(estado, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(texto);
}

function leerCuerpo(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let total = 0;
    const trozos: Buffer[] = [];
    req.on('data', (trozo: Buffer) => {
      total += trozo.length;
      if (total > MAX_CUERPO) {
        reject(new Error('cuerpo demasiado grande'));
        req.destroy();
        return;
      }
      trozos.push(trozo);
    });
    req.on('end', () => resolve(Buffer.concat(trozos).toString('utf8')));
    req.on('error', reject);
  });
}

type CuerpoAtestacion = {
  nonce: string;
  cadena: string[];
  ssaid: string;
  wallets?: string[];
};

function leerAtestacion(crudo: unknown): CuerpoAtestacion | null {
  if (!crudo || typeof crudo !== 'object') return null;
  const { nonce, cadena, ssaid, wallets } = crudo as Record<string, unknown>;

  if (typeof nonce !== 'string' || nonce === '') return null;
  if (!Array.isArray(cadena) || cadena.length === 0) return null;
  if (!cadena.every((c) => typeof c === 'string' && c !== '')) return null;
  if (typeof ssaid !== 'string' || ssaid.trim() === '') return null;
  if (wallets !== undefined && (!Array.isArray(wallets) || !wallets.every((w) => typeof w === 'string'))) {
    return null;
  }

  return {
    nonce,
    cadena: cadena as string[],
    ssaid,
    ...(wallets ? { wallets: wallets as string[] } : {}),
  };
}

export function crearServidorPanel(opciones: OpcionesServidor): Server {
  const ahora = opciones.ahora ?? (() => Math.floor(Date.now() / 1000));

  return createServer((req, res) => {
    void (async () => {
      const ruta = new URL(req.url ?? '/', 'http://panel').pathname;
      const metodo = req.method ?? 'GET';

      if (metodo === 'GET' && ruta === '/salud') {
        responder(res, 200, {
          ok: true,
          raices: opciones.raices.length,
          revocadas: opciones.revocadas?.length ?? 0,
        });
        return;
      }

      if (metodo === 'POST' && ruta === '/atestacion/nonce') {
        responder(res, 200, opciones.nonces.emitir());
        return;
      }

      if (metodo === 'POST' && ruta === '/atestacion') {
        let crudo: unknown;
        try {
          crudo = JSON.parse(await leerCuerpo(req));
        } catch {
          responder(res, 400, { ok: false, motivo: 'cuerpo-ilegible' });
          return;
        }

        const cuerpo = leerAtestacion(crudo);
        if (!cuerpo) {
          responder(res, 400, { ok: false, motivo: 'peticion-ilegible' });
          return;
        }

        // Se gasta antes de verificar: un nonce que falló tampoco se reutiliza.
        if (!opciones.nonces.consumir(cuerpo.nonce)) {
          responder(res, 409, { ok: false, motivo: 'nonce-invalido' });
          return;
        }

        const veredicto = verificarAtestacion({
          cadena: cuerpo.cadena,
          challenge: Buffer.from(cuerpo.nonce, 'base64url'),
          raices: opciones.raices,
          ...(opciones.revocadas ? { revocadas: opciones.revocadas } : {}),
        });

        if (!veredicto.ok) {
          responder(res, 403, { ok: false, motivo: veredicto.motivo });
          return;
        }

        const { identidad, compartidas } = opciones.identidades.registrar({
          ssaid: cuerpo.ssaid,
          pubkey: veredicto.pubkey,
          huellaHoja: veredicto.huellaHoja,
          nivel: veredicto.nivel,
          versionAtestacion: veredicto.versionAtestacion,
          ...(cuerpo.wallets ? { wallets: cuerpo.wallets } : {}),
          ahora: ahora(),
        });

        responder(res, 200, {
          ok: true,
          clave: identidad.clave,
          pubkey: identidad.pubkey,
          nivel: identidad.nivel,
          huellaHoja: identidad.huellaHoja,
          atestaciones: identidad.atestaciones,
          compartidas,
        });
        return;
      }

      if (metodo === 'GET' && ruta === '/dispositivos') {
        if (!opciones.clave) {
          responder(res, 404, { ok: false, motivo: 'no-existe' });
          return;
        }
        const autorizacion = req.headers.authorization ?? '';
        if (autorizacion !== `Bearer ${opciones.clave}`) {
          responder(res, 401, { ok: false, motivo: 'sin-clave' });
          return;
        }
        responder(res, 200, { ok: true, dispositivos: opciones.identidades.todas() });
        return;
      }

      responder(res, 404, { ok: false, motivo: 'no-existe' });
    })().catch((error: unknown) => {
      // Un fallo inesperado no filtra la traza al cliente, pero no se traga.
      console.error('[panel]', error);
      if (!res.headersSent) responder(res, 500, { ok: false, motivo: 'error-interno' });
    });
  });
}

const RUTA_DATOS = join(dirname(fileURLToPath(import.meta.url)), 'datos', 'identidades.json');

function principal(): void {
  const raices = cargarRaices();
  const revocadas = cargarRevocadas();
  const servidor = crearServidorPanel({
    identidades: abrirIdentidades(process.env.KLINARIO_PANEL_DATOS ?? RUTA_DATOS),
    nonces: crearNonces(),
    raices,
    revocadas,
    ...(process.env.KLINARIO_PANEL_CLAVE ? { clave: process.env.KLINARIO_PANEL_CLAVE } : {}),
  });

  const puerto = Number(process.env.KLINARIO_PANEL_PUERTO ?? 8790);
  const host = process.env.KLINARIO_PANEL_HOST ?? '127.0.0.1';

  servidor.listen(puerto, host, () => {
    console.log(`[panel] escuchando en http://${host}:${puerto}`);
    console.log(`[panel] ${raices.length} raíces, ${revocadas.length} series revocadas`);
    if (!process.env.KLINARIO_PANEL_CLAVE) {
      console.log('[panel] sin KLINARIO_PANEL_CLAVE: el listado de dispositivos queda cerrado');
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  principal();
}

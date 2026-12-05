import { X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, test } from 'vitest';

import { abrirIdentidades, seudonimo } from '../tools/panel/identidades';
import { crearNonces } from '../tools/panel/nonces';
import { cargarRaices, cargarRevocadas } from '../tools/panel/raices';
import { crearServidorPanel, type OpcionesServidor } from '../tools/panel/servidor';
import { CHALLENGE, HOJA_OK, HOJA_OTRO_CHALLENGE, RAIZ } from './ayuda/atestacion-fixture';

const NONCE = Buffer.from(CHALLENGE, 'base64').toString('base64url');
const AHORA = 1_700_000_000;

/** Nonce controlado: el fixture tiene un challenge fijo, así que el panel debe esperar ese. */
function nonceFijo(valor = NONCE) {
  let gastado = false;
  return {
    emitir: () => ({ nonce: valor, expira: AHORA + 300 }),
    consumir: (nonce: string): boolean => {
      if (gastado || nonce !== valor) return false;
      gastado = true;
      return true;
    },
    vivos: () => (gastado ? 0 : 1),
  };
}

const servidores: Server[] = [];
const directorios: string[] = [];

afterEach(async () => {
  await Promise.all(servidores.splice(0).map((s) => new Promise((r) => s.close(r))));
  for (const dir of directorios.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function arrancar(over: Partial<OpcionesServidor> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'panel-'));
  directorios.push(dir);
  const identidades = abrirIdentidades(join(dir, 'identidades.json'));
  const servidor = crearServidorPanel({
    identidades,
    nonces: nonceFijo(),
    raices: [RAIZ],
    ahora: () => AHORA,
    ...over,
  });
  servidores.push(servidor);
  await new Promise<void>((listo) => servidor.listen(0, '127.0.0.1', listo));
  const { port } = servidor.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, dir, identidades };
}

function atestiguar(base: string, cuerpo: Record<string, unknown> = {}) {
  return fetch(`${base}/atestacion`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nonce: NONCE, cadena: [HOJA_OK, RAIZ], ssaid: '9774d56d682e549c', ...cuerpo }),
  });
}

describe('nonces', () => {
  test('un nonce vale una sola vez', () => {
    const nonces = crearNonces();
    const { nonce } = nonces.emitir();

    expect(nonces.consumir(nonce)).toBe(true);
    expect(nonces.consumir(nonce)).toBe(false);
  });

  test('un nonce caducado no vale, y se gasta igual', () => {
    let t = 1_000;
    const nonces = crearNonces({ ttl: 60, ahora: () => t });
    const { nonce } = nonces.emitir();

    t += 61;
    expect(nonces.consumir(nonce)).toBe(false);
    expect(nonces.consumir(nonce)).toBe(false);
  });

  test('el nonce emitido no se repite', () => {
    const nonces = crearNonces();
    const vistos = new Set(Array.from({ length: 200 }, () => nonces.emitir().nonce));
    expect(vistos.size).toBe(200);
  });
});

describe('anel: rutas', () => {
  test('emite un nonce con su caducidad', async () => {
    const { base } = await arrancar({ nonces: crearNonces() });

    const respuesta = await fetch(`${base}/atestacion/nonce`, { method: 'POST' });
    const cuerpo = (await respuesta.json()) as { nonce: string; expira: number };

    expect(respuesta.status).toBe(200);
    expect(cuerpo.nonce.length).toBeGreaterThan(20);
    expect(cuerpo.expira).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });

  test('registra un equipo que se atestigua bien', async () => {
    const { base } = await arrancar();

    const respuesta = await atestiguar(base);
    const cuerpo = (await respuesta.json()) as Record<string, unknown>;

    expect(respuesta.status).toBe(200);
    expect(cuerpo.ok).toBe(true);
    expect(cuerpo.nivel).toBe('tee');
    expect(cuerpo.clave).toBe(seudonimo('9774d56d682e549c'));
    expect(cuerpo.atestaciones).toBe(1);
    expect(cuerpo.compartidas).toEqual([]);
  });

  test('el mismo nonce no sirve dos veces', async () => {
    const { base } = await arrancar();

    expect((await atestiguar(base)).status).toBe(200);
    const segunda = await atestiguar(base);

    expect(segunda.status).toBe(409);
    expect(await segunda.json()).toEqual({ ok: false, motivo: 'nonce-invalido' });
  });

  test('una atestación con otro challenge se rechaza y gasta el nonce', async () => {
    const { base } = await arrancar();

    const mala = await atestiguar(base, { cadena: [HOJA_OTRO_CHALLENGE, RAIZ] });
    expect(mala.status).toBe(403);
    expect(await mala.json()).toEqual({ ok: false, motivo: 'challenge-distinto' });

    const reintento = await atestiguar(base);
    expect(reintento.status).toBe(409);
  });

  test('rechaza una hoja revocada', async () => {
    const serie = new X509Certificate(Buffer.from(HOJA_OK, 'base64')).serialNumber;
    const { base } = await arrancar({ revocadas: [serie] });

    const respuesta = await atestiguar(base);

    expect(respuesta.status).toBe(403);
    expect(await respuesta.json()).toEqual({ ok: false, motivo: 'revocado' });
  });

  test('rechaza un cuerpo sin cadena', async () => {
    const { base } = await arrancar();

    const respuesta = await atestiguar(base, { cadena: [] });

    expect(respuesta.status).toBe(400);
    expect(await respuesta.json()).toEqual({ ok: false, motivo: 'peticion-ilegible' });
  });

  test('un cuerpo que no es JSON no rompe el servidor', async () => {
    const { base } = await arrancar();

    const respuesta = await fetch(`${base}/atestacion`, { method: 'POST', body: 'no-json' });

    expect(respuesta.status).toBe(400);
    expect((await atestiguar(base)).status).toBe(200);
  });

  test('el listado exige clave y no se anuncia sin ella', async () => {
    const { base } = await arrancar({ clave: 'secreto' });

    expect((await fetch(`${base}/dispositivos`)).status).toBe(401);
    expect((await fetch(`${base}/dispositivos`, { headers: { authorization: 'Bearer otro' } })).status).toBe(
      401,
    );

    const conClave = await fetch(`${base}/dispositivos`, {
      headers: { authorization: 'Bearer secreto' },
    });
    expect(conClave.status).toBe(200);

    const sinClaveConfigurada = await arrancar();
    expect((await fetch(`${sinClaveConfigurada.base}/dispositivos`)).status).toBe(404);
  });

  test('la salud cuenta lo que hay cargado', async () => {
    const { base } = await arrancar({ revocadas: ['aa', 'bb'] });

    const cuerpo = (await (await fetch(`${base}/salud`)).json()) as Record<string, unknown>;

    expect(cuerpo).toEqual({ ok: true, raices: 1, revocadas: 2 });
  });
});

describe('identidades', () => {
  test('el seudónimo agrupa el mismo SSAID y no guarda el original', () => {
    const clave = seudonimo('9774d56d682e549c');

    expect(clave).toBe(seudonimo(' 9774d56d682e549c '));
    expect(clave).toMatch(/^[0-9a-f]{32}$/);
    expect(clave).not.toContain('9774');
  });

  test('re-atestiguar conserva el histórico de claves y suma la wallet', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ident-'));
    directorios.push(dir);
    const almacen = abrirIdentidades(join(dir, 'identidades.json'));

    almacen.registrar({
      ssaid: 'aaaa',
      pubkey: 'clave-1',
      huellaHoja: 'AA:BB',
      nivel: 'tee',
      versionAtestacion: 200,
      ahora: AHORA,
    });
    const { identidad } = almacen.registrar({
      ssaid: 'aaaa',
      pubkey: 'clave-2',
      huellaHoja: 'CC:DD',
      nivel: 'strongbox',
      versionAtestacion: 300,
      wallets: ['TRC20:TKfY'],
      ahora: AHORA + 60,
    });

    expect(identidad.atestaciones).toBe(2);
    expect(identidad.pubkeys).toEqual(['clave-1', 'clave-2']);
    expect(identidad.pubkey).toBe('clave-2');
    expect(identidad.nivel).toBe('strongbox');
    expect(identidad.wallets).toEqual(['trc20:tkfy']);
    expect(identidad.primeraVez).toBe(AHORA);
    expect(identidad.ultimaVez).toBe(AHORA + 60);
  });

  test('la misma wallet en dos equipos se marca como compartida', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ident-'));
    directorios.push(dir);
    const almacen = abrirIdentidades(join(dir, 'identidades.json'));

    const primero = almacen.registrar({
      ssaid: 'uno',
      pubkey: 'clave-1',
      huellaHoja: 'AA',
      nivel: 'tee',
      versionAtestacion: 200,
      wallets: ['bep20:0xabc'],
      ahora: AHORA,
    });
    const segundo = almacen.registrar({
      ssaid: 'dos',
      pubkey: 'clave-2',
      huellaHoja: 'BB',
      nivel: 'tee',
      versionAtestacion: 200,
      wallets: ['BEP20:0xABC'],
      ahora: AHORA,
    });

    expect(primero.compartidas).toEqual([]);
    expect(segundo.compartidas).toEqual([seudonimo('uno')]);
    // No se rechaza: el panel marca y el dueño decide.
    expect(segundo.identidad.wallets).toEqual(['bep20:0xabc']);
  });

  test('lo registrado sobrevive a reabrir el fichero', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ident-'));
    directorios.push(dir);
    const ruta = join(dir, 'identidades.json');

    abrirIdentidades(ruta).registrar({
      ssaid: 'uno',
      pubkey: 'clave-1',
      huellaHoja: 'AA',
      nivel: 'tee',
      versionAtestacion: 200,
      ahora: AHORA,
    });

    const reabierto = abrirIdentidades(ruta);
    expect(reabierto.todas()).toHaveLength(1);
    expect(JSON.parse(readFileSync(ruta, 'utf8')).v).toBe(1);
  });
});

describe('anclas de confianza', () => {
  test('las raíces de Google del repositorio cargan y son dos', () => {
    const raices = cargarRaices();

    expect(raices).toHaveLength(2);
    for (const base64 of raices) {
      expect(() => new X509Certificate(Buffer.from(base64, 'base64'))).not.toThrow();
    }
  });

  test('la lista de revocación trae series reales', () => {
    const revocadas = cargarRevocadas();

    expect(revocadas.length).toBeGreaterThan(100);
    expect(revocadas.every((s) => /^[0-9a-f]+$/.test(s))).toBe(true);
  });
});

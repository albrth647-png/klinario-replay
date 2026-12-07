import { X509Certificate } from 'node:crypto';
import { describe, expect, test } from 'vitest';

import { verificarAtestacion } from '../tools/verificador/atestacion';
import {
  CHALLENGE,
  CHALLENGE_OTRO,
  HOJA_BOOT_NO_VERIFICADO,
  HOJA_DESBLOQUEADO,
  HOJA_OK,
  HOJA_OTRO_CHALLENGE,
  RAIZ,
} from './ayuda/atestacion-fixture';

const challenge = Buffer.from(CHALLENGE, 'base64');

function verificar(cadena: string[], over: Partial<Parameters<typeof verificarAtestacion>[0]> = {}) {
  return verificarAtestacion({ cadena, challenge, raices: [RAIZ], ...over });
}

describe('atestación: cadena y confianza', () => {
  test('acepta una hoja emitida por una raíz empotrada', () => {
    const resultado = verificar([HOJA_OK, RAIZ]);

    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;

    expect(resultado.nivel).toBe('tee');
    expect(resultado.versionAtestacion).toBe(200);
    expect(resultado.bootVerificado).toBe(true);
    expect(resultado.dispositivoBloqueado).toBe(true);
    expect(resultado.pubkey.length).toBeGreaterThan(0);
    expect(resultado.huellaHoja).toMatch(/^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/);
  });

  test('la clave pública que devuelve es la de la hoja, no la de la raíz', () => {
    const resultado = verificar([HOJA_OK, RAIZ]);
    if (!resultado.ok) throw new Error(`Se esperaba ok, llegó ${resultado.motivo}`);

    const esperada = new X509Certificate(Buffer.from(HOJA_OK, 'base64')).publicKey.export({
      type: 'spki',
      format: 'der',
    });

    expect(resultado.pubkey).toBe(esperada.toString('base64'));
  });

  test('rechaza una cadena vacía', () => {
    expect(verificar([])).toEqual({ ok: false, motivo: 'cadena-vacia' });
  });

  test('rechaza un certificado que no se puede leer', () => {
    expect(verificar(['no-es-un-certificado'])).toMatchObject({
      ok: false,
      motivo: 'certificado-ilegible',
    });
  });

  test('rechaza una hoja que no encadena con la siguiente', () => {
    expect(verificar([HOJA_OK, HOJA_OTRO_CHALLENGE])).toMatchObject({
      ok: false,
      motivo: 'cadena-rota',
    });
  });

  test('rechaza una cadena que termina en una raíz que no está empotrada', () => {
    // Una hoja sola que verifica bien consigo misma: el problema es la raíz.
    expect(verificar([HOJA_OK])).toMatchObject({ ok: false, motivo: 'raiz-no-confiable' });
  });

  test('rechaza un certificado que encadena pero no lleva la extensión', () => {
    // La raíz es de confianza y está bien formada, pero no es una atestación.
    expect(verificar([RAIZ])).toEqual({ ok: false, motivo: 'sin-extension' });
  });

  test('rechaza una hoja revocada', () => {
    const serie = new X509Certificate(Buffer.from(HOJA_OK, 'base64')).serialNumber;
    expect(verificar([HOJA_OK, RAIZ], { revocadas: [serie] })).toMatchObject({
      ok: false,
      motivo: 'revocado',
    });
  });

  test('la serie se compara en el formato de la lista de Google', () => {
    // Mayúsculas y ceros a la izquierda no son un detalle de estilo: con la
    // comparación en crudo, una clave revocada pasaría por buena.
    const serie = new X509Certificate(Buffer.from(HOJA_OK, 'base64')).serialNumber;
    expect(verificar([HOJA_OK, RAIZ], { revocadas: [`00${serie.toLowerCase()}`] }).ok).toBe(false);
  });

  test('una hoja revocada no afecta a las demás', () => {
    const otra = new X509Certificate(Buffer.from(HOJA_OTRO_CHALLENGE, 'base64')).serialNumber;
    expect(verificar([HOJA_OK, RAIZ], { revocadas: [otra] }).ok).toBe(true);
  });

  test('se rechaza cualquier eslabón revocado, no solo la hoja', () => {
    const raiz = new X509Certificate(Buffer.from(RAIZ, 'base64')).serialNumber;
    expect(verificar([HOJA_OK, RAIZ], { revocadas: [raiz] })).toMatchObject({
      ok: false,
      motivo: 'revocado',
    });
  });
});

describe('atestación: prueba de posesión y estado del equipo', () => {
  test('rechaza una atestación hecha con otro nonce', () => {
    expect(verificar([HOJA_OTRO_CHALLENGE, RAIZ])).toEqual({
      ok: false,
      motivo: 'challenge-distinto',
    });
  });

  test('rechaza el boot no verificado aunque el nonce cuadre', () => {
    expect(verificar([HOJA_BOOT_NO_VERIFICADO, RAIZ])).toMatchObject({
      ok: false,
      motivo: 'boot-no-verificado',
      detalle: 'estado 2',
    });
  });

  test('rechaza un equipo con el bootloader desbloqueado', () => {
    expect(verificar([HOJA_DESBLOQUEADO, RAIZ])).toEqual({
      ok: false,
      motivo: 'dispositivo-desbloqueado',
    });
  });

  test('el nonce se compara, no se busca: un byte de diferencia basta', () => {
    const casi = Buffer.from(challenge);
    casi[31] ^= 0x01;
    expect(verificar([HOJA_OK, RAIZ], { challenge: casi })).toEqual({
      ok: false,
      motivo: 'challenge-distinto',
    });
  });

  test('un nonce de otro tamaño no cuela', () => {
    const corto = Buffer.from(challenge.subarray(0, 31));
    expect(verificar([HOJA_OK, RAIZ], { challenge: corto })).toEqual({
      ok: false,
      motivo: 'challenge-distinto',
    });
  });

  test('el nonce correcto es el que se generó, no el otro fixture', () => {
    expect(verificar([HOJA_OTRO_CHALLENGE, RAIZ], { challenge: Buffer.from(CHALLENGE_OTRO, 'base64') }).ok).toBe(
      true,
    );
  });
});

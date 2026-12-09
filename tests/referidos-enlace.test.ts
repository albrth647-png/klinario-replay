import 'fake-indexeddb/auto';

import { afterEach, describe, expect, test, vi } from 'vitest';

import { compartir, enlaceTelegram, enlaceWhatsApp } from '../src/referidos/compartir.ts';
import { construirEnlace, leerEnlace, mensajeCompartir } from '../src/referidos/enlace.ts';

const shareSpy = vi.fn(async (..._args: unknown[]) => undefined);
vi.mock('@capacitor/share', () => ({ Share: { share: (...args: unknown[]) => shareSpy(...args) } }));

function codigoValido(): string {
  // Cuerpo fijo con checksum correcto (31 = suma ponderada mod 31).
  return 'KL-BXV1YM-N';
}

afterEach(async () => {
  vi.unstubAllGlobals();
  delete (globalThis as { Capacitor?: unknown }).Capacitor;
  vi.restoreAllMocks();
});

describe('enlace de referido', () => {
  test('construye el enlace con ref y lang', () => {
    const enlace = construirEnlace('https://klinario.app/', codigoValido(), 'en');
    expect(enlace).toContain('ref=');
    expect(enlace).toContain('lang=en');
    expect(leerEnlace(enlace)).toMatchObject({ codigo: codigoValido(), idioma: 'en' });
  });

  test('rechaza construir con un codigo invalido', () => {
    expect(() => construirEnlace('https://klinario.app', 'KL-AAAAAA-Z')).toThrow();
  });

  test('lee ref y el alias corto r', () => {
    expect(leerEnlace('https://x.app/?ref=klbxv1ymn').codigo).toBe(codigoValido());
    expect(leerEnlace('https://x.app/?r=KL-BXV1YM-N').codigo).toBe(codigoValido());
    expect(leerEnlace('?ref=KL-BXV1YM-N').codigo).toBe(codigoValido());
  });

  test('un checksum roto se descarta en silencio, con motivo', () => {
    const r = leerEnlace('https://x.app/?ref=KL-AAAAAA-Z');
    expect(r.codigo).toBeUndefined();
    expect(r.descartado).toBe('checksum');
  });

  test('un ref con HTML no llega ni a validarse como codigo', () => {
    const r = leerEnlace('https://x.app/?ref=%3Cscript%3Ealert(1)%3C/script%3E');
    expect(r.codigo).toBeUndefined();
    expect(r.descartado).toBeDefined();
  });

  test('gana el primer ref y el lang solo acepta es y en', () => {
    expect(leerEnlace('https://x.app/?ref=KL-BXV1YM-N&ref=KL-OTRO').codigo).toBe(codigoValido());
    expect(leerEnlace('https://x.app/?ref=KL-BXV1YM-N&lang=fr').idioma).toBeUndefined();
  });

  test('sin ref no hay codigo ni error', () => {
    expect(leerEnlace('https://x.app/')).toEqual({});
    expect(leerEnlace('')).toEqual({});
  });

  test('el mensaje lleva el codigo y no promete ingresos', () => {
    const texto = mensajeCompartir(codigoValido(), 'https://klinario.app/?ref=KL-BXV1YM-N');
    expect(texto).toContain(codigoValido());
    expect(texto).toContain('10 %');
    expect(texto.toLowerCase()).not.toContain('gana dinero');
    expect(texto.toLowerCase()).not.toContain('ingresos');
  });

  test('el mensaje en ingles no lleva palabras del espanol', () => {
    const texto = mensajeCompartir(codigoValido(), 'https://klinario.app', 'en');
    expect(texto).toContain('I use Klinario Replay');
    expect(texto).not.toContain('código');
  });
});



describe('compartir', () => {
  test('usa la hoja nativa de la PWA', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { share, canShare: () => true, clipboard: { writeText: vi.fn() } });

    expect(await compartir({ texto: 'hola', url: 'https://x.app' })).toBe('compartido');
    expect(share).toHaveBeenCalledOnce();
  });

  test('cancelar no es un error', async () => {
    const cancelado = Object.assign(new Error('cancelado'), { name: 'AbortError' });
    vi.stubGlobal('navigator', {
      share: vi.fn(async () => {
        throw cancelado;
      }),
      canShare: () => true,
      clipboard: { writeText: vi.fn() },
    });

    expect(await compartir({ texto: 'hola', url: 'https://x.app' })).toBe('cancelado');
  });

  test('sin hoja nativa copia al portapapeles', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    expect(await compartir({ texto: 'hola', url: 'https://x.app' })).toBe('copiado');
    expect(writeText).toHaveBeenCalledWith('hola https://x.app');
  });

  test('en la APK usa @capacitor/share, porque la WebView no tiene navigator.share', async () => {
    shareSpy.mockClear();
    shareSpy.mockResolvedValue(undefined);
    (globalThis as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true };
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn() } });

    expect(await compartir({ texto: 'hola', url: 'https://x.app' })).toBe('compartido');
    expect(shareSpy).toHaveBeenCalledOnce();
  });

  test('si canShare dice que no, copia en vez de fallar', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { share: vi.fn(), canShare: () => false, clipboard: { writeText } });

    expect(await compartir({ texto: 'hola', url: 'https://x.app' })).toBe('copiado');
  });

  test('si tampoco hay portapapeles, informa fallo en vez de mentir', async () => {
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: async () => {
          throw new Error('permiso denegado');
        },
      },
    });

    expect(await compartir({ texto: 'hola', url: 'https://x.app' })).toBe('fallido');
  });

  test('si el plugin de Capacitor falla, sigue con la hoja del sistema', async () => {
    shareSpy.mockClear();
    shareSpy.mockRejectedValueOnce(new Error('plugin roto'));
    const share = vi.fn(async () => undefined);
    (globalThis as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true };
    vi.stubGlobal('navigator', { share, canShare: () => true, clipboard: { writeText: vi.fn() } });

    expect(await compartir({ texto: 'hola', url: 'https://x.app' })).toBe('compartido');
    expect(share).toHaveBeenCalledOnce();
  });

  test('los atajos de WhatsApp y Telegram codifican el texto', () => {
    expect(enlaceWhatsApp('hola mundo')).toContain('hola%20mundo');
    expect(enlaceTelegram('hola', 'https://x.app/?ref=KL-BXV1YM-N')).toContain('ref%3DKL-BXV1YM-N');
  });
});

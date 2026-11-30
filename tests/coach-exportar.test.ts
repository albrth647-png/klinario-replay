import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  abrirInformePdf,
  capturaDataUrl,
  descargarInformePng,
  type ReporteVisible,
} from '../src/coach/exportar';

type LienzoFalso = {
  width: number;
  height: number;
  getContext: ReturnType<typeof vi.fn>;
  toBlob: ReturnType<typeof vi.fn>;
};

function reporte(extra: Partial<ReporteVisible> = {}): ReporteVisible {
  return {
    titulo: 'Klinario · Coach',
    subtitulo: 'EURUSD · 1m · 01/01 — 02/01',
    estado: 'Válida',
    frase: 'La regla explica la muestra.',
    metricas: ['10 operaciones', 'media 0.50'],
    hallazgos: [{ titulo: 'H-01', texto: 'Texto del hallazgo' }],
    pie: '10 operaciones',
    hash: 'abc123',
    motor: 1,
    fecha: '01/01/2026',
    ...extra,
  };
}

function prepararDom(opciones: { contexto?: boolean; blob?: boolean; imagen?: boolean } = {}) {
  const ctx2d = {
    font: '',
    fillStyle: '',
    fillRect: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(),
    measureText: vi.fn((texto: string) => ({ width: texto.length * 8 })),
  };
  const lienzos: LienzoFalso[] = [];
  const enlaces: Array<Record<string, unknown>> = [];
  const crear = vi.fn((tag: string) => {
    if (tag === 'canvas') {
      const lienzo: LienzoFalso = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => (opciones.contexto === false ? null : ctx2d)),
        toBlob: vi.fn((cb: (blob: Blob | null) => void) =>
          cb(opciones.blob === false ? null : new Blob(['png'])),
        ),
      };
      lienzos.push(lienzo);
      return lienzo;
    }
    const enlace = {
      href: '',
      download: '',
      click: vi.fn(),
    };
    enlaces.push(enlace);
    return enlace;
  });

  vi.stubGlobal('document', { createElement: crear });
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => 'blob:url'),
    revokeObjectURL: vi.fn(),
  });
  vi.stubGlobal(
    'FileReader',
    class {
      result: string | null = null;
      error: unknown = new Error('lectura');
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        if (opciones.imagen === false) {
          queueMicrotask(() => this.onerror?.());
          return;
        }
        this.result = 'data:image/png;base64,AAA';
        queueMicrotask(() => this.onload?.());
      }
    },
  );
  vi.stubGlobal(
    'Image',
    class {
      width = 200;
      height = 100;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_valor: string) {
        queueMicrotask(() => (opciones.imagen === false ? this.onerror?.() : this.onload?.()));
      }
    },
  );

  return { ctx2d, lienzos, enlaces, crear };
}

describe('coach · exportar', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test('descargar un PNG compone la página y dispara la descarga', async () => {
    const { ctx2d, enlaces, lienzos } = prepararDom();

    await descargarInformePng(reporte(), null);

    expect(lienzos).toHaveLength(1);
    expect(ctx2d.fillText).toHaveBeenCalled();
    expect(enlaces[0]?.download).toBe('klinario-informe-EURUSD-1m-01-01-02-01.png');
    expect(enlaces[0]?.click).toHaveBeenCalled();
    vi.runAllTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:url');
  });

  test('si no hay blob o no hay lienzo, la exportación falla', async () => {
    prepararDom({ blob: false });
    await expect(descargarInformePng(reporte(), null)).rejects.toThrow('imagen del informe');

    prepararDom({ contexto: false });
    await expect(descargarInformePng(reporte(), null)).rejects.toThrow('lienzo del informe');
  });

  test('con captura dibuja la imagen y con error la omite', async () => {
    const conImagen = prepararDom();
    await descargarInformePng(reporte({ referido: 'KL-ABC' }), 'data:image/png;base64,AAA');
    expect(conImagen.ctx2d.drawImage).toHaveBeenCalled();

    const sinImagen = prepararDom({ imagen: false });
    await descargarInformePng(reporte({ referido: 'KL-ABC' }), 'data:image/png;base64,AAA');
    expect(sinImagen.ctx2d.drawImage).not.toHaveBeenCalled();
  });

  test('anota los toques del dibujo en el PNG y en el PDF', async () => {
    const linea = 'Toques del dibujo: 3 · barras #2, #8, #9.';
    const { ctx2d } = prepararDom();

    await descargarInformePng(reporte({ toques: linea }), 'data:image/png;base64,AAA');
    expect(ctx2d.fillText.mock.calls.some(([texto]) => texto === linea)).toBe(true);

    const ventana = {
      opener: {},
      document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
      focus: vi.fn(),
      print: vi.fn(),
    };
    vi.stubGlobal('window', { open: vi.fn(() => ventana) });

    abrirInformePdf(reporte({ toques: linea }), null);
    const html = ventana.document.write.mock.calls[0]?.[0] as string;
    expect(html).toContain(linea);
  });

  test('un subtítulo sin letras usa el nombre de archivo por defecto', async () => {
    const { enlaces } = prepararDom();
    await descargarInformePng(reporte({ subtitulo: '!!!' }), null);
    expect(enlaces[0]?.download).toBe('klinario-informe-coach.png');
  });

  test('muchos hallazgos se cortan antes del pie', async () => {
    const { ctx2d } = prepararDom();
    const hallazgos = Array.from({ length: 40 }, (_, i) => ({
      titulo: `H-${i}`,
      texto: 'palabra '.repeat(60),
    }));

    await descargarInformePng(reporte({ hallazgos }), null);

    expect(ctx2d.fillText).toHaveBeenCalled();
  });

  test('capturaDataUrl convierte el blob y devuelve null si falla', async () => {
    prepararDom();
    await expect(capturaDataUrl(null)).resolves.toBeNull();
    await expect(capturaDataUrl(new Blob(['x']))).resolves.toBe('data:image/png;base64,AAA');

    prepararDom({ imagen: false });
    await expect(capturaDataUrl(new Blob(['x']))).resolves.toBeNull();
  });

  test('abrirInformePdf escribe la vista escapada y devuelve false sin ventana', () => {
    vi.stubGlobal('window', { open: vi.fn(() => null) });
    expect(abrirInformePdf(reporte(), null)).toBe(false);

    const ventana = {
      opener: {},
      document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
      focus: vi.fn(),
      print: vi.fn(),
    };
    vi.stubGlobal('window', { open: vi.fn(() => ventana) });

    expect(abrirInformePdf(reporte({ titulo: '<script>x</script>' }), null)).toBe(true);
    const html = ventana.document.write.mock.calls[0]?.[0] as string;
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Klinario Replay · Coach');
    vi.runAllTimers();
    expect(ventana.print).toHaveBeenCalled();
  });
});

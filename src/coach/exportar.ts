/**
 * C5 · Exportación del informe.
 *
 * Genera una imagen de una página con el mismo contenido que el panel y abre
 * una vista imprimible para guardar como PDF. Sin servidor, sin dependencias y
 * sin telemetría: todo ocurre en el navegador.
 *
 * Este módulo es el único de `coach` que toca Canvas/DOM; se carga con
 * `import()` solo al pulsar «Exportar informe».
 */

import type { InformeCoach } from './informe';

export type HallazgoVisible = {
  titulo: string;
  texto: string;
};

export type ReporteVisible = {
  titulo: string;
  subtitulo: string;
  estado: string;
  frase: string;
  /** Toques del dibujo, en barras; la librería no expone coordenadas para pintarlos. */
  toques?: string;
  metricas: readonly string[];
  hallazgos: readonly HallazgoVisible[];
  pie: string;
  hash: string;
  motor: number;
  fecha: string;
  referido?: string;
};

const ANCHO = 1200;
const ALTO = 1600;
const MARGEN = 64;
const FONDO = '#0b0e13';
const TEXTO = '#e7ecf3';
const MUTED = '#8b97a8';
const ACENTO = '#f2a93b';

function ajustarLineas(
  ctx: CanvasRenderingContext2D,
  texto: string,
  maximo: number,
): string[] {
  const salida: string[] = [];
  for (const parrafo of texto.split('\n')) {
    const palabras = parrafo.split(/\s+/).filter(Boolean);
    let linea = '';
    for (const palabra of palabras) {
      const prueba = linea ? `${linea} ${palabra}` : palabra;
      if (ctx.measureText(prueba).width > maximo && linea) {
        salida.push(linea);
        linea = palabra;
      } else {
        linea = prueba;
      }
    }
    salida.push(linea);
  }
  return salida;
}

function escribir(
  ctx: CanvasRenderingContext2D,
  texto: string,
  x: number,
  y: number,
  maximo: number,
  tamano: number,
  color: string,
  altoLinea = Math.round(tamano * 1.45),
): number {
  ctx.font = `${tamano}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillStyle = color;
  for (const linea of ajustarLineas(ctx, texto, maximo)) {
    ctx.fillText(linea, x, y);
    y += altoLinea;
  }
  return y;
}

function leerDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result ?? ''));
    lector.onerror = () => reject(lector.error);
    lector.readAsDataURL(blob);
  });
}

function cargarImagen(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const imagen = new Image();
    imagen.onload = () => resolve(imagen);
    imagen.onerror = () => resolve(null);
    imagen.src = src;
  });
}

/** Dibuja la página del informe; devuelve el canvas listo para exportar. */
async function componer(
  reporte: ReporteVisible,
  captura: string | null,
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = ANCHO;
  canvas.height = ALTO;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo crear el lienzo del informe');

  ctx.fillStyle = FONDO;
  ctx.fillRect(0, 0, ANCHO, ALTO);

  ctx.fillStyle = ACENTO;
  ctx.fillRect(MARGEN, 52, 64, 6);

  let y = 96;
  y = escribir(ctx, reporte.titulo, MARGEN, y, ANCHO - MARGEN * 2, 34, TEXTO);
  y += 6;
  y = escribir(ctx, reporte.subtitulo, MARGEN, y, ANCHO - MARGEN * 2, 18, MUTED);
  y += 22;

  if (captura) {
    const imagen = await cargarImagen(captura);
    if (imagen) {
      const disponible = ANCHO - MARGEN * 2;
      const alto = Math.min(560, Math.round((imagen.height / imagen.width) * disponible));
      ctx.drawImage(imagen, MARGEN, y, disponible, alto);
      y += alto + 12;
      if (reporte.toques) {
        y = escribir(ctx, reporte.toques, MARGEN, y, ANCHO - MARGEN * 2, 13, ACENTO);
        y += 10;
      }
      y += 6;
    }
  }

  y = escribir(ctx, reporte.estado, MARGEN, y, ANCHO - MARGEN * 2, 22, ACENTO);
  y += 8;
  y = escribir(ctx, reporte.frase, MARGEN, y, ANCHO - MARGEN * 2, 18, TEXTO);
  y += 24;

  for (const metrica of reporte.metricas) {
    y = escribir(ctx, metrica, MARGEN, y, ANCHO - MARGEN * 2, 15, MUTED);
  }
  y += 18;

  for (const hallazgo of reporte.hallazgos) {
    if (y > ALTO - 220) break;
    ctx.fillStyle = '#1e242e';
    ctx.fillRect(MARGEN, y - 18, ANCHO - MARGEN * 2, 1);
    y += 8;
    y = escribir(ctx, hallazgo.titulo, MARGEN, y, ANCHO - MARGEN * 2, 17, TEXTO);
    y += 4;
    y = escribir(ctx, hallazgo.texto, MARGEN, y, ANCHO - MARGEN * 2, 14, MUTED, 20);
    y += 16;
  }

  const pieY = ALTO - 150;
  ctx.fillStyle = '#1e242e';
  ctx.fillRect(MARGEN, pieY - 24, ANCHO - MARGEN * 2, 1);
  escribir(ctx, reporte.pie, MARGEN, pieY, ANCHO - MARGEN * 2, 14, MUTED);
  escribir(
    ctx,
    `${reporte.fecha} · motor ${reporte.motor} · ${reporte.hash}`,
    MARGEN,
    pieY + 28,
    ANCHO - MARGEN * 2,
    12,
    MUTED,
  );
  if (reporte.referido) {
    escribir(
      ctx,
      reporte.referido,
      MARGEN,
      pieY + 54,
      ANCHO - MARGEN * 2,
      14,
      ACENTO,
    );
  }
  return canvas;
}

function nombreArchivo(reporte: ReporteVisible): string {
  const base = reporte.subtitulo
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return `klinario-informe-${base || 'coach'}.png`;
}

function descargar(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombre;
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Descarga la página como PNG. */
export async function descargarInformePng(
  reporte: ReporteVisible,
  captura: string | null,
): Promise<void> {
  const canvas = await componer(reporte, captura);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('No se pudo generar la imagen del informe');
  descargar(blob, nombreArchivo(reporte));
}

function htmlInforme(reporte: ReporteVisible, captura: string | null): string {
  const esc = (valor: string): string =>
    valor.replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
    );
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8" />
<title>${esc(reporte.titulo)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0b0e13; color: #e7ecf3; font: 14px/1.5 ui-sans-serif, system-ui, sans-serif; }
  main { max-width: 180mm; margin: 0 auto; padding: 10mm 0; }
  .kicker { color: #f2a93b; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; }
  h1 { font-size: 28px; margin: 8px 0 2px; }
  .sub { color: #8b97a8; margin: 0 0 14px; }
  img { width: 100%; max-height: 92mm; object-fit: contain; background: #12161d; margin: 10px 0; }
  h2 { color: #f2a93b; font-size: 18px; margin: 18px 0 6px; }
  p { margin: 0 0 10px; }
  .metricas { color: #8b97a8; font-size: 13px; }
  .toques { color: #f2a93b; font-size: 12px; }
  article { border-top: 1px solid #1e242e; padding-top: 12px; margin-top: 12px; break-inside: avoid; }
  article strong { display: block; margin-bottom: 4px; }
  article p { white-space: pre-line; color: #8b97a8; }
  footer { border-top: 1px solid #1e242e; margin-top: 22px; padding-top: 10px; color: #8b97a8; font-size: 11px; }
  .ref { color: #f2a93b; font-size: 13px; }
</style></head><body><main>
  <div class="kicker">Klinario Replay · Coach</div>
  <h1>${esc(reporte.titulo)}</h1>
  <p class="sub">${esc(reporte.subtitulo)}</p>
  ${captura ? `<img src="${captura}" alt="" />` : ''}
  ${reporte.toques ? `<p class="toques">${esc(reporte.toques)}</p>` : ''}
  <h2>${esc(reporte.estado)}</h2>
  <p>${esc(reporte.frase)}</p>
  <p class="metricas">${reporte.metricas.map(esc).join('<br />')}</p>
  ${reporte.hallazgos
    .map(
      (hallazgo) =>
        `<article><strong>${esc(hallazgo.titulo)}</strong><p>${esc(
          hallazgo.texto,
        )}</p></article>`,
    )
    .join('')}
  <footer>
    <p>${esc(reporte.pie)}</p>
    <p>${esc(reporte.fecha)} · motor ${reporte.motor} · ${esc(reporte.hash)}</p>
    ${reporte.referido ? `<p class="ref">${esc(reporte.referido)}</p>` : ''}
  </footer>
</main></body></html>`;
}

/** Abre la vista imprimible; el navegador la guarda como PDF. */
export function abrirInformePdf(
  reporte: ReporteVisible,
  captura: string | null,
): boolean {
  const ventana = window.open('', '_blank');
  if (!ventana) return false;
  ventana.opener = null;
  ventana.document.open();
  ventana.document.write(htmlInforme(reporte, captura));
  ventana.document.close();
  ventana.focus();
  // La impresión espera a que el navegador tenga el documento y la imagen.
  setTimeout(() => {
    try {
      ventana.print();
    } catch {
      // Si el navegador bloquea print, la ventana sigue abierta para guardar.
    }
  }, 350);
  return true;
}

/** Convierte la captura del chart en data URL, sin subirla a ningún sitio. */
export async function capturaDataUrl(blob: Blob | null): Promise<string | null> {
  if (!blob) return null;
  try {
    return await leerDataUrl(blob);
  } catch {
    return null;
  }
}

export type { InformeCoach };

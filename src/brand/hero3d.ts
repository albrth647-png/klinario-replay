/**
 * Capa viva del hero: sobre la foto 3D realista se dibuja una banda de mercado
 * con muchas velas que se desplazan de derecha a izquierda, como un gráfico en
 * directo. Canvas 2D, sin dependencias: unos KB y funciona sin conexión.
 *
 * La foto queda como base y como póster para quien prefiere movimiento
 * reducido; `prefers-reduced-motion` desactiva esta capa por completo.
 */
import { crearVelas, suavizar } from './scene';

interface Chispa {
  x: number;
  y: number;
  radio: number;
  velocidad: number;
  fase: number;
}

const VERDE = '47, 191, 135';
const ROJO = '224, 86, 91';
const AMBAR = '242, 169, 59';

export function iniciarHero3D(): void {
  const host = document.getElementById('homeHero');
  const canvas = document.getElementById('heroCanvas') as HTMLCanvasElement | null;
  if (!host || !canvas) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const velas = crearVelas(84);
  const minimo = Math.min(...velas.map((v) => v.cerrado));
  const maximo = Math.max(...velas.map((v) => v.cerrado));
  const rango = Math.max(0.1, maximo - minimo);
  const centro = (minimo + maximo) / 2;
  // El tramo visible de la serie es corto; se amplifica para que las velas
  // ocupen la banda con presencia en vez de quedar como una línea.
  const AMPLIFICAR = 1.9;

  const chispas: Chispa[] = Array.from({ length: 26 }, (_, i) => ({
    x: ((i * 37) % 100) / 100,
    y: ((i * 61) % 100) / 100,
    radio: 0.6 + ((i * 13) % 10) / 7,
    velocidad: 0.008 + ((i * 7) % 10) / 900,
    fase: (i * 1.7) % (Math.PI * 2),
  }));

  let ancho = 0;
  let alto = 0;
  let raf = 0;
  let vivo = false;
  let enPantalla = false;
  let ultimo = 0;
  let desplazamiento = 0;

  const medir = (): boolean => {
    const rect = host.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ancho = rect.width;
    alto = rect.height;
    canvas.width = Math.round(ancho * dpr);
    canvas.height = Math.round(alto * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  };

  const dibujar = (ms: number): void => {
    const dt = Math.min(0.05, (ms - ultimo) / 1000 || 0.016);
    ultimo = ms;
    const t = ms / 1000;

    ctx.clearRect(0, 0, ancho, alto);

    const compacto = ancho < 560;
    const altoBanda = compacto ? Math.min(alto * 0.4, 300) : Math.min(alto * 0.34, 250);
    const base = alto - Math.min(compacto ? 72 : 64, alto * 0.14);
    const paso = Math.max(12, ancho / (compacto ? 24 : 32));
    const total = velas.length * paso;

    desplazamiento = (desplazamiento + dt * 34) % total;

    // Fundido del suelo: la banda se apoya en la foto sin cortar en seco.
    const suelo = ctx.createLinearGradient(0, base - altoBanda - 46, 0, base + 18);
    suelo.addColorStop(0, 'rgba(8, 11, 16, 0)');
    suelo.addColorStop(0.32, 'rgba(8, 11, 16, 0.6)');
    suelo.addColorStop(0.72, 'rgba(8, 11, 16, 0.82)');
    suelo.addColorStop(1, 'rgba(8, 11, 16, 0.96)');
    ctx.fillStyle = suelo;
    ctx.fillRect(0, base - altoBanda - 46, ancho, altoBanda + 64);

    // Línea de base luminosa.
    const lineaBase = ctx.createLinearGradient(0, 0, ancho, 0);
    lineaBase.addColorStop(0, `rgba(${AMBAR}, 0)`);
    lineaBase.addColorStop(0.5, `rgba(${AMBAR}, 0.28)`);
    lineaBase.addColorStop(1, `rgba(${AMBAR}, 0)`);
    ctx.fillStyle = lineaBase;
    ctx.fillRect(0, base, ancho, 1);

    const anchoVela = Math.max(4, paso * (compacto ? 0.54 : 0.46));
    const puntos: { x: number; y: number }[] = [];
    const precioY = (precio: number): number => {
      const ampliado = centro + (precio - centro) * AMPLIFICAR;
      return base - ((ampliado - minimo) / rango) * altoBanda * 0.92;
    };

    for (let i = 0; i < velas.length; i++) {
      const vela = velas[i]!;
      const x = (((i * paso - desplazamiento) % total) + total) % total;
      if (x < -paso || x > ancho + paso) continue;

      const alza = vela.cerrado >= vela.abierto;
      const color = alza ? VERDE : ROJO;
      const pulso = Math.sin(t * 2.1 + i * 0.85) * 2.6;
      const cuerpoAlto = precioY(Math.max(vela.abierto, vela.cerrado)) + pulso;
      const cuerpoBajo = precioY(Math.min(vela.abierto, vela.cerrado)) - pulso;
      const mechaAlta = precioY(vela.mechaAlta) + pulso;
      const mechaBaja = precioY(vela.mechaBaja) - pulso;

      // Halo barato: un rect ancho y tenue detrás del cuerpo.
      ctx.fillStyle = `rgba(${color}, 0.1)`;
      ctx.fillRect(x - anchoVela, cuerpoAlto - 3, anchoVela * 2, Math.max(6, cuerpoBajo - cuerpoAlto + 6));

      // Mecha.
      ctx.strokeStyle = `rgba(${color}, 0.88)`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x, mechaAlta);
      ctx.lineTo(x, mechaBaja);
      ctx.stroke();

      // Cuerpo entre apertura y cierre, con filo encendido.
      const altoCuerpo = Math.max(3, cuerpoBajo - cuerpoAlto);
      ctx.fillStyle = `rgba(${color}, ${compacto ? 0.86 : 0.72})`;
      ctx.fillRect(x - anchoVela / 2, cuerpoAlto, anchoVela, altoCuerpo);
      ctx.fillStyle = `rgba(${color}, 0.35)`;
      ctx.fillRect(x - anchoVela / 2, cuerpoAlto, anchoVela, Math.max(2, altoCuerpo * 0.3));
      ctx.fillStyle = 'rgba(255, 232, 188, 0.72)';
      ctx.fillRect(x - anchoVela / 2, cuerpoAlto, anchoVela, 1.5);

      puntos.push({ x, y: precioY(vela.cerrado) });
    }

    // Precio: trazo ámbar que une los cierres.
    if (puntos.length > 1) {
      puntos.sort((a, b) => a.x - b.x);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const trazo = ctx.createLinearGradient(0, 0, ancho, 0);
      trazo.addColorStop(0, `rgba(${AMBAR}, 0.15)`);
      trazo.addColorStop(0.5, `rgba(${AMBAR}, 0.6)`);
      trazo.addColorStop(1, `rgba(255, 232, 190, 0.85)`);
      ctx.strokeStyle = trazo;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      puntos.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.restore();

      // Marcador de precio vivo, pulsando en el borde derecho de la serie.
      const vivoPunto = puntos[puntos.length - 1]!;
      const latido = 0.5 + 0.5 * Math.sin(t * 3.2);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${AMBAR}, 0.22)`;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.moveTo(0, vivoPunto.y);
      ctx.lineTo(vivoPunto.x, vivoPunto.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(255, 224, 168, ${0.22 + 0.22 * latido})`;
      ctx.beginPath();
      ctx.arc(vivoPunto.x, vivoPunto.y, 7 + latido * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 240, 210, 0.95)';
      ctx.beginPath();
      ctx.arc(vivoPunto.x, vivoPunto.y, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Haz de replay: barre la escena y da la sensación de reproducción.
    const ciclo = (t % 4.4) / 4.4;
    const avance = suavizar(ciclo / 0.78);
    const xHaz = -40 + avance * (ancho + 80);
    const intensidad = ciclo < 0.78 ? 1 : Math.max(0, 1 - (ciclo - 0.78) / 0.22);
    const banda = Math.max(30, ancho * 0.06);
    const haz = ctx.createLinearGradient(xHaz - banda, 0, xHaz + banda, 0);
    haz.addColorStop(0, `rgba(${AMBAR}, 0)`);
    haz.addColorStop(0.5, `rgba(255, 224, 168, ${0.26 * intensidad})`);
    haz.addColorStop(1, `rgba(${AMBAR}, 0)`);
    ctx.fillStyle = haz;
    ctx.fillRect(xHaz - banda, 0, banda * 2, alto);
    ctx.strokeStyle = `rgba(255, 236, 200, ${0.7 * intensidad})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xHaz, 0);
    ctx.lineTo(xHaz, alto);
    ctx.stroke();

    // Chispas flotando sobre la imagen.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const chispa of chispas) {
      chispa.y -= chispa.velocidad * dt;
      if (chispa.y < -0.05) chispa.y = 1.05;
      const x = chispa.x * ancho + Math.sin(t * 0.5 + chispa.fase) * 6;
      const y = chispa.y * alto;
      ctx.fillStyle = `rgba(255, 208, 140, ${0.12 + 0.18 * Math.sin(t + chispa.fase) ** 2})`;
      ctx.beginPath();
      ctx.arc(x, y, chispa.radio, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    host.classList.add('hero-live');
  };

  const bucle = (ms: number): void => {
    if (!vivo) return;
    dibujar(ms);
    raf = requestAnimationFrame(bucle);
  };

  const arrancar = (): void => {
    if (vivo) return;
    if (!medir()) return;
    vivo = true;
    ultimo = performance.now();
    raf = requestAnimationFrame(bucle);
  };

  const parar = (): void => {
    vivo = false;
    cancelAnimationFrame(raf);
  };

  const observador = new IntersectionObserver((entradas) => {
    enPantalla = entradas.some((e) => e.isIntersecting);
    if (enPantalla && !document.hidden) arrancar();
    else parar();
  });
  observador.observe(host);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) parar();
    else if (enPantalla) arrancar();
  });

  new ResizeObserver(() => {
    if (vivo) medir();
  }).observe(host);

  host.addEventListener('pointermove', (event) => {
    const rect = host.getBoundingClientRect();
    if (!rect.width) return;
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    host.style.setProperty('--parallax-x', `${x * 10}px`);
  });
  host.addEventListener('pointerleave', () => host.style.setProperty('--parallax-x', '0px'));
}

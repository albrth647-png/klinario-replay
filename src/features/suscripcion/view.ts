/**
 * Diálogo de suscripción: lista los planes de compra y abre el pago de ATLOS.
 *
 * Es la pantalla del paso 3 del plan de pagos. No calcula derechos: pide los
 * planes y la orden al modelo, y abre la dirección de pago ya validada por la
 * capa de API. Sin servidor configurado, sin cuenta real o sin planes, lo dice
 * y no ofrece comprar nada.
 */

import { abrirNavegador } from '../../auth/servidor';
import { t, traducirDocumento } from '../../i18n/t.ts';
import type { PlanId } from '../../shared/pago/types';
import type { PlanCompra } from './api';
import {
  crearOrdenPago,
  hayCuentaReal,
  hayServidor,
  leerPlanesCompra,
} from './model';

let dialogo: HTMLDialogElement | null = null;

const NOMBRE_PLAN: Record<PlanId, string> = {
  pulso: 'Pulso',
  precision: 'Precisión',
  arsenal: 'Arsenal',
};

function asegurarDialogo(): HTMLDialogElement {
  if (dialogo && document.body.contains(dialogo)) return dialogo;

  const d = document.createElement('dialog');
  d.id = 'suscripcion';
  d.className = 'sheet';
  d.innerHTML = `
    <div class="sheet">
      <header>
        <h2 data-i18n="pago.titulo">Suscripción</h2>
        <button id="pagoCerrar" class="icon" type="button" aria-label="Cerrar"
          data-i18n-aria="lp.cerrar">
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" /></svg>
        </button>
      </header>
      <section class="spec">
        <p id="pagoEstado" class="empty-note" role="status" aria-live="polite"></p>
        <div id="pagoPlanes"></div>
      </section>
      <p id="pagoMsg" class="empty-note" role="status" aria-live="polite"></p>
      <footer>
        <button id="pagoHecho" class="ghost" type="button" data-i18n="lp.cerrar">Cerrar</button>
      </footer>
    </div>
  `;
  document.body.appendChild(d);
  traducirDocumento(d);

  const close = (ev?: Event): void => {
    ev?.preventDefault();
    ev?.stopPropagation();
    try {
      d.close();
    } catch {
      // ya cerrado
    }
    try {
      d.remove();
    } catch {
      // ignore
    }
    dialogo = null;
  };
  d.querySelector('#pagoCerrar')?.addEventListener('click', close);
  d.querySelector('#pagoHecho')?.addEventListener('click', close);
  d.addEventListener('click', (ev) => {
    if (ev.target === d) close(ev);
  });

  dialogo = d;
  return d;
}

/** Formatea centavos como precio: 999 -> "9,99 $". */
function precioDe(centavos: number): string {
  return `${(centavos / 100).toFixed(2).replace('.', ',')} $`;
}

/** Descripción corta de cada plan, con palabras de la pantalla de pago. */
function descripcionDe(id: PlanId): string {
  if (id === 'pulso') return t('pago.pulsoDesc');
  if (id === 'precision') return t('pago.precisionDesc');
  return t('pago.arsenalDesc');
}

function pintarPlanes(
  contenedor: HTMLElement,
  planes: PlanCompra[],
  alComprar: (planId: PlanId) => void,
): void {
  contenedor.replaceChildren();
  for (const plan of planes) {
    const fila = document.createElement('div');
    fila.className = 'spec';

    const titulo = document.createElement('div');
    const nombre = document.createElement('b');
    nombre.textContent = NOMBRE_PLAN[plan.id];
    const precio = document.createElement('span');
    precio.textContent = ` · ${precioDe(plan.centavos)} / ${t('pago.mes')}`;
    titulo.append(nombre, precio);

    const desc = document.createElement('p');
    desc.className = 'empty-note';
    desc.textContent = descripcionDe(plan.id);

    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'ghost';
    boton.textContent = t('pago.comprar');
    boton.addEventListener('click', () => alComprar(plan.id));

    fila.append(titulo, desc, boton);
    contenedor.appendChild(fila);
  }
}

/** Abre el diálogo de suscripción y carga los planes de compra. */
export async function abrirPago(): Promise<void> {
  const d = asegurarDialogo();
  try {
    if (!d.open) d.showModal();
  } catch {
    // El navegador puede bloquear showModal si ya hay un modal abierto.
  }

  const estado = d.querySelector('#pagoEstado') as HTMLElement | null;
  const contenedor = d.querySelector('#pagoPlanes') as HTMLElement | null;
  const msg = d.querySelector('#pagoMsg') as HTMLElement | null;
  if (!estado || !contenedor || !msg) return;

  const aviso = (clave: Parameters<typeof t>[0]): void => {
    estado.textContent = t(clave);
    contenedor.replaceChildren();
  };

  if (!hayServidor()) {
    aviso('pago.sinServidor');
    return;
  }

  let cuentaReal = false;
  try {
    cuentaReal = await hayCuentaReal();
  } catch {
    cuentaReal = false;
  }
  if (!cuentaReal) {
    aviso('pago.sinCuenta');
    return;
  }

  const planes = await leerPlanesCompra();
  if (planes.length === 0) {
    aviso('pago.sinPlanes');
    return;
  }

  estado.textContent = t('pago.planesTitulo');
  pintarPlanes(contenedor, planes, (planId) => {
    void (async () => {
      msg.textContent = t('pago.creando');
      const resultado = await crearOrdenPago(planId);
      if (!resultado.ok) {
        msg.textContent =
          resultado.code === 'sin_cuenta' || resultado.code === 'sin_sesion'
            ? t('pago.sinCuenta')
            : t('pago.error');
        return;
      }
      const abierto = await abrirNavegador(resultado.paymentUrl);
      msg.textContent = abierto ? t('pago.abierta') : t('pago.error');
    })();
  });
}

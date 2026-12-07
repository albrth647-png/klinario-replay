/**
 * UI de referidos: mi código, enlace para compartir y acumulado firmado.
 *
 * Es el único resto del antiguo modal de licencia que sigue teniendo sentido en
 * el modelo SaaS: el cobro ya no ocurre aquí (se hace en el checkout de ATLOS),
 * pero el referidor necesita ver su código y sus comisiones.
 */

import { getMeta, setMeta } from '../../data/db';
import { enlaceAviso, textoAviso, USUARIO_COBRO } from '../../referidos/aviso';
import { compartir } from '../../referidos/compartir';
import { construirEnlace, mensajeCompartir } from '../../referidos/enlace';
import { acumuladoDe, leerAcumulado, leerSnapshot } from '../../referidos/snapshot-archivo';
import { t, traducirDocumento } from '../../i18n/t.ts';
import { obtenerCodigoPropio } from './perfil';

const CLAVE_ACUMULADO = 'referidosAcumulado';

let dialogo: HTMLDialogElement | null = null;

function asegurarDialogo(): HTMLDialogElement {
  if (dialogo && document.body.contains(dialogo)) return dialogo;

  const d = document.createElement('dialog');
  d.id = 'referidos';
  d.className = 'sheet';
  d.innerHTML = `
    <div class="sheet">
      <header>
        <h2 data-i18n="rf.titulo">Comisiones por referidos</h2>
        <button id="refCerrar" class="icon" type="button" aria-label="Cerrar"
          data-i18n-aria="lp.cerrar">
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" /></svg>
        </button>
      </header>
      <section class="spec">
        <div>
          <b data-i18n="lp.miCodigo">Mi código</b>
          <code id="refCodigo">—</code>
          <button id="refCopiarCodigo" class="ghost" type="button" data-i18n="lp.copiarCodigo">Copiar código</button>
          <button id="refCompartir" class="ghost" type="button" data-i18n="lp.compartir">Compartir enlace</button>
        </div>
      </section>
      <section class="spec">
        <div>
          <b data-i18n="rf.titulo">Comisiones por referidos</b>
          <span id="refUsdt" class="empty-note"></span>
          <span id="refDias" class="empty-note"></span>
          <span id="refVacio" class="empty-note" data-i18n="rf.sinAcumulado">Aún no hay acumulado cargado.</span>
          <button id="refCargar" class="ghost" type="button" data-i18n="rf.cargar">Cargar acumulado (.klrsnap)</button>
          <a id="refPedir" class="ghost" href="https://t.me/klinario_admin" target="_blank" rel="noopener noreferrer"></a>
        </div>
        <div>
          <b data-i18n="rf.cobrar">Cómo cobrar</b>
          <p class="empty-note"><span data-i18n="rf.telegramAntes">Para cobrar tus comisiones, escribe por Telegram a</span>
            <a href="https://t.me/klinario_admin" target="_blank" rel="noopener noreferrer">@klinario_admin</a><span data-i18n="rf.telegramDespues">.</span>
          </p>
          <details>
            <summary data-i18n="rf.condicionesTitulo">Condiciones para reclamar</summary>
            <p class="empty-note" data-i18n="rf.condiciones"></p>
          </details>
        </div>
      </section>
      <p id="refMsg" class="empty-note" role="status" aria-live="polite"></p>
      <footer>
        <a id="refAyuda" class="empty-note" href="https://t.me/klinario_admin" target="_blank" rel="noopener noreferrer"></a>
        <button id="refDone" class="ghost" type="button" data-i18n="lp.cerrar">Cerrar</button>
      </footer>
    </div>
  `;
  document.body.appendChild(d);
  traducirDocumento(d);

  const codigoEl = d.querySelector('#refCodigo') as HTMLElement;
  const copiarCodigo = d.querySelector('#refCopiarCodigo') as HTMLButtonElement;
  const compartirBtn = d.querySelector('#refCompartir') as HTMLButtonElement;
  const msg = d.querySelector('#refMsg') as HTMLElement;
  const cargar = d.querySelector('#refCargar') as HTMLButtonElement;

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
  d.querySelector('#refCerrar')?.addEventListener('click', close);
  d.querySelector('#refDone')?.addEventListener('click', close);
  d.addEventListener('click', (ev) => {
    if (ev.target === d) close(ev);
  });

  function codigoActual(): string {
    const valor = codigoEl.textContent?.trim() ?? '';
    return valor === '' || valor === '—' ? '' : valor;
  }

  copiarCodigo.addEventListener('click', async () => {
    const codigo = codigoActual();
    if (codigo === '') {
      msg.textContent = t('lp.sinCodigo');
      return;
    }
    try {
      await navigator.clipboard.writeText(codigo);
      copiarCodigo.textContent = t('lp.copiado');
      setTimeout(() => (copiarCodigo.textContent = t('lp.copiarCodigo')), 1200);
    } catch {
      msg.textContent = t('lp.noCopiar');
    }
  });

  compartirBtn.addEventListener('click', async () => {
    const codigo = codigoActual();
    if (codigo === '') {
      msg.textContent = t('lp.sinCodigo');
      return;
    }

    let url: string;
    try {
      url = construirEnlace(`${location.origin}${location.pathname}`, codigo);
    } catch {
      msg.textContent = t('lp.codigoRoto');
      return;
    }

    const resultado = await compartir({ texto: mensajeCompartir(codigo, url), url });
    if (resultado === 'copiado') msg.textContent = t('lp.enlaceCopiado');
    else if (resultado === 'fallido') msg.textContent = t('lp.noCompartir');
  });

  async function pintarAcumulado(codigo: string): Promise<void> {
    await pintarAcumuladoEn(d, codigo);
  }

  cargar.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.klrsnap,text/plain';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      msg.textContent = t('lp.verificando');
      try {
        const texto = await file.text();
        const revision = await leerSnapshot(texto, { codigo: codigoActual() });
        if (!revision.ok) {
          const clave =
            revision.motivo === 'firma'
              ? 'rf.errorFirma'
              : revision.motivo === 'codigo_ajeno'
                ? 'rf.errorCodigo'
                : revision.motivo === 'incoherente'
                  ? 'rf.errorIncoherente'
                  : 'rf.errorFormato';
          msg.textContent = t(clave);
          return;
        }
        await setMeta(CLAVE_ACUMULADO, acumuladoDe(revision.snapshot));
        msg.textContent = t('rf.cargado');
        await pintarAcumulado(codigoActual());
      } catch {
        msg.textContent = t('rf.errorLeer');
      }
    });
    input.click();
  });

  dialogo = d;
  return d;
}

/** Pinta el acumulado guardado, solo si pertenece al código indicado. */
async function pintarAcumuladoEn(d: HTMLDialogElement, codigo: string): Promise<void> {
  const usdt = d.querySelector('#refUsdt') as HTMLElement | null;
  const dias = d.querySelector('#refDias') as HTMLElement | null;
  const vacio = d.querySelector('#refVacio') as HTMLElement | null;
  if (!usdt || !dias || !vacio) return;

  try {
    const guardado = leerAcumulado(await getMeta<unknown>(CLAVE_ACUMULADO));
    if (guardado === null || guardado.codigo !== codigo) {
      usdt.textContent = '';
      dias.textContent = '';
      vacio.hidden = false;
      return;
    }
    usdt.textContent = t('rf.usdt', {
      disponible: guardado.saldo.disponible_usdt,
      pendiente: guardado.saldo.pendiente_usdt,
      pagado: guardado.saldo.pagado_usdt,
    });
    dias.textContent = t('rf.dias', {
      n: guardado.saldo.disponible_dias + guardado.saldo.pendiente_dias,
    });
    vacio.hidden = true;
  } catch {
    usdt.textContent = '';
    dias.textContent = '';
    vacio.hidden = false;
  }
}

/** Abre el diálogo de referidos con el código propio ya cargado. */
export async function abrirReferidos(): Promise<void> {
  const d = asegurarDialogo();
  try {
    if (!d.open) d.showModal();
  } catch {
    // El navegador puede bloquear showModal si ya hay un modal abierto.
  }

  const codigoEl = d.querySelector('#refCodigo') as HTMLElement;
  const pedir = d.querySelector('#refPedir') as HTMLAnchorElement;
  const ayuda = d.querySelector('#refAyuda') as HTMLAnchorElement;

  try {
    const codigo = await obtenerCodigoPropio();
    codigoEl.textContent = codigo;
    pedir.textContent = t('rf.pedirAcumulado');
    pedir.href = enlaceAviso(textoAviso('acumulado', { codigo }));
    ayuda.textContent = t('rf.ayuda');
    ayuda.href = enlaceAviso(textoAviso('soporte', { codigo }));
    await pintarAcumuladoEn(d, codigo);
  } catch {
    codigoEl.textContent = '—';
    pedir.textContent = t('rf.pedirAcumulado');
    pedir.href = `https://t.me/${USUARIO_COBRO}`;
    ayuda.textContent = t('rf.ayuda');
    ayuda.href = `https://t.me/${USUARIO_COBRO}`;
  }
}

/**
 * UI de licencias: modal con plan, red, dirección, monto exacto y TXID.
 * No toca el motor de replay; solo habilita/deshabilita capacidades a través
 * del derecho de uso persistido en IndexedDB.
 */

import { getMeta, setMeta } from '../../data/db';
import {
  atribuirDesdeEnlace,
  atribuirManual,
  leerAtribucion,
} from '../../referidos/atribucion';
import { validar as validarCodigo } from '../../referidos/codigo';
import { comprobantePago } from '../../referidos/comprobante';
import { compartir } from '../../referidos/compartir';
import { enlaceAviso, textoAviso, USUARIO_COBRO } from '../../referidos/aviso';
import { acumuladoDe, leerAcumulado, leerSnapshot } from '../../referidos/snapshot-archivo';
import { construirEnlace, leerEnlace, mensajeCompartir } from '../../referidos/enlace';
import { verificarPago, ChainError } from '../../license/chain';
import { DIRECCIONES } from '../../license/config';
import {
  calcularEntitlement,
  cargarYAsegurar,
  registrarPago,
  type Entitlement,
} from '../../license/entitlement';
import { obtenerHwid } from '../../license/hwid';
import { PLANES, montoEsperado, precioUsdt } from '../../license/plans';
import type { Net, PlanId } from '../../license/types';
import { fecha, t, tn, traducirDocumento } from '../../i18n/t.ts';

const CLAVE_PENDIENTE = 'licensePendiente';
/** Último acumulado verificado que cargó el referidor. */
const CLAVE_ACUMULADO = 'referidosAcumulado';

type Pendiente = { net: Net; txid: string; plan: PlanId };

let dialogo: HTMLDialogElement | null = null;
/**
 * Callback que el orquestador pasa al abrir el diálogo. Se invoca tras
 * cualquier cambio del derecho (pago, importación de `.lic`). Sustituye al
 * evento global `klinario:licencia`: un solo canal, tipado y sin `window`.
 */
let onCambioActual: (() => void) | null = null;

function formatearUnidades(valor: bigint, net: Net): string {
  const decimales = net === 'trc20' ? 6 : 18;
  const base = 10n ** BigInt(decimales);
  const entero = valor / base;
  const resto = valor % base;
  if (resto === 0n) return entero.toString();
  const frac = resto.toString().padStart(decimales, '0').replace(/0+$/, '');
  return `${entero}.${frac}`;
}

async function cargarPendiente(): Promise<Pendiente | null> {
  const p = await getMeta<Pendiente>(CLAVE_PENDIENTE);
  if (!p || typeof p.txid !== 'string') return null;
  if (p.net !== 'trc20' && p.net !== 'bep20') return null;
  if (!(p.plan in PLANES)) return null;
  return p;
}

async function limpiarPendiente(): Promise<void> {
  await setMeta(CLAVE_PENDIENTE, null);
}

async function verificarTxid(
  txid: string,
  plan: PlanId,
  net: Net,
  signal?: AbortSignal,
): Promise<Awaited<ReturnType<typeof verificarPago>>> {
  const ahora = Math.floor(Date.now() / 1000);
  const { registro } = await cargarYAsegurar(ahora);
  return verificarPago(net, txid, plan, {
    fetch,
    usados: registro.usados,
    maxIntentos: net === 'trc20' ? 12 : 8,
    esperaMs: net === 'trc20' ? 5000 : 2000,
    signal,
  });
}

function asegurarDialogo(): HTMLDialogElement {
  if (dialogo && document.body.contains(dialogo)) return dialogo;

  const d = document.createElement('dialog');
  d.id = 'license';
  d.className = 'sheet';
  d.innerHTML = `
    <div class="sheet">
      <header>
        <h2 data-i18n="lp.titulo">Licencia</h2>
        <button id="licClose" class="icon" type="button" aria-label="Cerrar"
          data-i18n-aria="lp.cerrar">
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" /></svg>
        </button>
      </header>
      <div id="licEstado" class="empty-note"></div>
      <label><span data-i18n="lp.plan">Plan</span>
        <select id="licPlan">
          ${Object.entries(PLANES)
            .map(
              ([p, v]) =>
                `<option value="${p}">${tn('lp.mesUno', 'lp.meses', v.meses, {
                  plan: p,
                  dias: v.dias,
                })}</option>`,
            )
            .join('')}
        </select>
      </label>
      <label><span data-i18n="lp.red">Red</span>
        <select id="licNet">
          <option value="bep20" selected data-i18n="lp.bep20">BEP-20 (USDT) — recomendada</option>
          <option value="trc20" data-i18n="lp.trc20">TRC-20 (USDT)</option>
        </select>
      </label>
      <div class="spec">
        <div>
          <b data-i18n="lp.direccion">Dirección</b>
          <code id="licAddr"></code>
          <button id="licCopiar" class="ghost" type="button" data-i18n="lp.copiarDireccion">Copiar dirección</button>
        </div>
        <div>
          <b data-i18n="lp.monto">Monto exacto</b>
          <code id="licMonto"></code>
          <span class="empty-note" id="licMontoRaw"></span>
        </div>
      </div>
      <p id="licComision" class="empty-note"></p>
      <p id="licPreview" class="empty-note"></p>
      <section class="spec">
        <div>
          <b data-i18n="lp.miCodigo">Mi código</b>
          <code id="licCodigo">—</code>
          <button id="licCopiarCodigo" class="ghost" type="button" data-i18n="lp.copiarCodigo">Copiar código</button>
          <button id="licCompartir" class="ghost" type="button" data-i18n="lp.compartir">Compartir enlace</button>
        </div>
        <label><span data-i18n="lp.tengo">Tengo un código</span>
          <input id="licRef" type="text" placeholder="KL-…" autocomplete="off"
            aria-describedby="licRefAyuda licRefMsg" />
        </label>
      </section>
      <section class="spec" id="licComisiones">
        <div>
          <b data-i18n="rf.titulo">Comisiones por referidos</b>
          <span id="licComUsdt" class="empty-note"></span>
          <span id="licComDias" class="empty-note"></span>
          <span id="licComVacio" class="empty-note" data-i18n="rf.sinAcumulado">Aún no hay acumulado cargado.</span>
          <button id="licComCargar" class="ghost" type="button" data-i18n="rf.cargar">Cargar acumulado (.klrsnap)</button>
          <a id="licComPedir" class="ghost" href="https://t.me/klinario_admin" target="_blank" rel="noopener noreferrer"></a>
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
      <p id="licRefAyuda" class="empty-note" data-i18n="lp.ayudaCodigo">Si te lo dio alguien, escríbelo y pégalo junto al TXID: sin el código no hay forma de atribuir la compra.</p>
      <p id="licRefMsg" class="empty-note" role="status" aria-live="polite"></p>
      <label id="licTxidBloque">TXID
        <input id="licTxid" type="text" placeholder="0x… (BEP-20) o hash de 64 hex (TRC-20)"
          autocomplete="off" data-i18n-placeholder="lp.txidPlaceholder" />
      </label>
      <label id="licVariosBloque" hidden>
        <span data-i18n="lp.varios">Ya compré (varios TXID)</span>
        <textarea id="licVariosTxids" rows="4" autocomplete="off" spellcheck="false"
          data-i18n-placeholder="lp.variosPrompt"></textarea>
      </label>
      <div class="capital-chips" role="group">
        <button id="licVerificar" class="primary" type="button" data-i18n="lp.verificar">Verificar pago</button>
        <button id="licRecuperar" class="ghost" type="button" hidden data-i18n="lp.recuperar">Recuperar compra</button>
        <button id="licVarios" class="ghost" type="button" data-i18n="lp.varios">Ya compré (varios TXID)</button>
        <button id="licVariosProcesar" class="primary" type="button" hidden data-i18n="lp.verificar">Verificar pago</button>
        <button id="licComprobante" class="ghost" type="button" hidden data-i18n="lp.comprobante">Copiar comprobante</button>
        <a id="licAvisarLic" class="ghost" href="https://t.me/klinario_admin" target="_blank" rel="noopener noreferrer"></a>
        <button id="licCancelar" class="ghost" type="button" hidden data-i18n="lp.cancelar">Cancelar</button>
      </div>
      <p class="empty-note"><a id="licAvisar" href="https://t.me/klinario_admin" target="_blank" rel="noopener noreferrer"></a></p>
      <p id="licMsg" class="empty-note"></p>
      <footer>
        <span class="empty-note" data-i18n="lp.pie">La prueba dura 7 días; al vencer, modo lectura.</span>
        <a id="licAyuda" class="empty-note" href="https://t.me/klinario_admin" target="_blank" rel="noopener noreferrer"></a>
        <button id="licDone" class="ghost" type="button" data-i18n="lp.cerrar">Cerrar</button>
      </footer>
    </div>
  `;
  document.body.appendChild(d);
  traducirDocumento(d);

  const planSel = d.querySelector('#licPlan') as HTMLSelectElement;
  const netSel = d.querySelector('#licNet') as HTMLSelectElement;
  const txidInput = d.querySelector('#licTxid') as HTMLInputElement;
  const txidBloque = d.querySelector('#licTxidBloque') as HTMLElement;
  const addr = d.querySelector('#licAddr') as HTMLElement;
  const monto = d.querySelector('#licMonto') as HTMLElement;
  const montoRaw = d.querySelector('#licMontoRaw') as HTMLElement;
  const comision = d.querySelector('#licComision') as HTMLElement;
  const preview = d.querySelector('#licPreview') as HTMLElement;
  const msg = d.querySelector('#licMsg') as HTMLElement;
  const recuperar = d.querySelector('#licRecuperar') as HTMLButtonElement;
  const cancelar = d.querySelector('#licCancelar') as HTMLButtonElement;
  const codigoEl = d.querySelector('#licCodigo') as HTMLElement;
  const copiarCodigo = d.querySelector('#licCopiarCodigo') as HTMLButtonElement;
  const compartirBtn = d.querySelector('#licCompartir') as HTMLButtonElement;
  const refInput = d.querySelector('#licRef') as HTMLInputElement;
  const refMsg = d.querySelector('#licRefMsg') as HTMLElement;
  const comUsdt = d.querySelector('#licComUsdt') as HTMLElement;
  const comDias = d.querySelector('#licComDias') as HTMLElement;
  const comVacio = d.querySelector('#licComVacio') as HTMLElement;
  const comCargar = d.querySelector('#licComCargar') as HTMLButtonElement;
  const avisoPago = d.querySelector('#licAvisar') as HTMLAnchorElement;
  const avisoLic = d.querySelector('#licAvisarLic') as HTMLAnchorElement;
  const avisoAcum = d.querySelector('#licComPedir') as HTMLAnchorElement;
  const avisoAyuda = d.querySelector('#licAyuda') as HTMLAnchorElement;
  const comprobanteBtn = d.querySelector('#licComprobante') as HTMLButtonElement;
  const verificarBtn = d.querySelector('#licVerificar') as HTMLButtonElement;
  const variosBtn = d.querySelector('#licVarios') as HTMLButtonElement;
  const variosBloque = d.querySelector('#licVariosBloque') as HTMLElement;
  const variosTxids = d.querySelector('#licVariosTxids') as HTMLTextAreaElement;
  const variosProcesar = d.querySelector('#licVariosProcesar') as HTMLButtonElement;
  let abort: AbortController | null = null;
  let ultimoPago: { txid: string; plan: PlanId; net: Net; payer: string } | null = null;

  /** Muestra u oculta el bloque del pago múltiple (textarea en el diálogo). */
  function alternarVarios(visible: boolean): void {
    variosBloque.hidden = !visible;
    variosProcesar.hidden = !visible;
    variosBtn.hidden = visible;
    // Ocultar el botón principal mientras se procesan varios TXID para que
    // no aparezcan dos botones idénticos «Verificar pago» a la vez.
    verificarBtn.hidden = visible;
    // Ocultar el campo de TXID simple cuando se procesan varios, para que
    // no aparezcan dos entradas de TXID a la vez.
    txidBloque.hidden = visible;
    if (visible) {
      variosTxids.value = '';
      variosTxids.focus();
    }
  }

  const close = (ev?: Event) => {
    ev?.preventDefault();
    ev?.stopPropagation();
    abort?.abort();
    alternarVarios(false);
    try { d.close(); } catch { /* ya cerrado */ }
    try { d.remove(); } catch { /* ignore */ }
    dialogo = null;
  };
  d.querySelector('#licClose')?.addEventListener('click', close);
  d.querySelector('#licDone')?.addEventListener('click', close);
  // Cerrar también al tocar el fondo (backdrop).
  d.addEventListener('click', (ev) => {
    if (ev.target === d) close(ev);
  });
  d.querySelector('#licCopiar')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(addr.textContent ?? '');
      const b = d.querySelector('#licCopiar') as HTMLButtonElement;
      b.textContent = t('lp.copiado');
      setTimeout(() => (b.textContent = t('lp.copiarDireccion')), 1200);
    } catch {
      /* clipboard no disponible */
    }
  });

  /**
   * Valida el código que trae el comprador y lo deja en forma canónica. No
   * guarda nada ni otorga días: el código solo se pega en el mensaje del pago.
   */
  function revisarCodigoAjeno(): string | null {
    const valor = refInput.value.trim();
    if (valor === '') {
      refMsg.textContent = '';
      refInput.removeAttribute('aria-invalid');
      if (ultimoPago === null) comprobanteBtn.hidden = true;
      return null;
    }
    const revision = validarCodigo(valor);
    if (!revision.ok) {
      refMsg.textContent = t('lp.codigoInvalido');
      refInput.setAttribute('aria-invalid', 'true');
      return null;
    }
    refInput.value = revision.codigo;
    refInput.removeAttribute('aria-invalid');
    comprobanteBtn.hidden = false;
    refMsg.textContent = t('lp.codigoAnotado', { codigo: revision.codigo });
    return revision.codigo;
  }
  /**
   * Persiste el código que el comprador escribe. No otorga días: solo deja la
   * atribución local preparada para que el vendedor pueda aplicarla. Si
   * IndexedDB falla, `atribuirManual` ya reintenta y deja la intención en
   * localStorage; el comprobante sigue siendo el respaldo final.
   */
  function guardarAtribucionManual(codigo: string): void {
    const ahora = Math.floor(Date.now() / 1000);
    void atribuirManual(codigo, ahora).catch((error: unknown) => {
      console.warn(
        'No se pudo guardar la atribución manual del referido; se reintentará al abrir la licencia.',
        error,
      );
    });
  }

  refInput.addEventListener('change', () => {
    const codigo = revisarCodigoAjeno();
    if (codigo !== null) guardarAtribucionManual(codigo);
  });

  copiarCodigo.addEventListener('click', async () => {
    const valor = codigoEl.textContent?.trim() ?? '';
    if (valor === '' || valor === '—') {
      refMsg.textContent = t('lp.sinCodigo');
      return;
    }
    try {
      await navigator.clipboard.writeText(valor);
      copiarCodigo.textContent = t('lp.copiado');
      setTimeout(() => (copiarCodigo.textContent = t('lp.copiarCodigo')), 1200);
    } catch {
      refMsg.textContent = t('lp.noCopiar');
    }
  });

  /**
   * Compartir el enlace propio. En la PWA usa la hoja del sistema; en la APK,
   * el plugin de Capacitor si está instalado (la WebView no tiene
   * `navigator.share`); si no hay ninguna de las dos, copia.
   */
  compartirBtn.addEventListener('click', async () => {
    const codigo = codigoEl.textContent?.trim() ?? '';
    if (codigo === '' || codigo === '—') {
      refMsg.textContent = t('lp.sinCodigo');
      return;
    }

    let url: string;
    try {
      url = construirEnlace(`${location.origin}${location.pathname}`, codigo);
    } catch {
      refMsg.textContent = t('lp.codigoRoto');
      return;
    }

    const resultado = await compartir({ texto: mensajeCompartir(codigo, url), url });
    if (resultado === 'copiado') refMsg.textContent = t('lp.enlaceCopiado');
    else if (resultado === 'fallido') refMsg.textContent = t('lp.noCompartir');
    // 'compartido' y 'cancelado' no necesitan mensaje: el usuario ya lo sabe.
  });

  /**
   * Carga el acumulado firmado que envía el dueño. Se verifica antes de pintar:
   * un archivo con otro código o con la firma cambiada no se guarda.
   */
  comCargar.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.klrsnap,text/plain';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      refMsg.textContent = t('lp.verificando');
      try {
        const texto = await file.text();
        const ahora = Math.floor(Date.now() / 1000);
        const { registro } = await cargarYAsegurar(ahora);
        const revision = await leerSnapshot(texto, {
          codigo: registro.codigoPropio ?? '',
        });
        if (!revision.ok) {
          const clave =
            revision.motivo === 'firma'
              ? 'rf.errorFirma'
              : revision.motivo === 'codigo_ajeno'
                ? 'rf.errorCodigo'
                : revision.motivo === 'incoherente'
                  ? 'rf.errorIncoherente'
                  : 'rf.errorFormato';
          refMsg.textContent = t(clave);
          return;
        }
        await setMeta(CLAVE_ACUMULADO, acumuladoDe(revision.snapshot));
        refMsg.textContent = t('rf.cargado');
        await actualizarDatos();
      } catch {
        refMsg.textContent = t('rf.errorLeer');
      }
    });
    input.click();
  });

  /** Copia el mensaje que el vendedor necesita para emitir con `--ref`. */
  comprobanteBtn.addEventListener('click', async () => {
    if (ultimoPago === null) {
      comprobanteBtn.hidden = true;
      return;
    }
    const codigo = revisarCodigoAjeno() ?? '';
    if (codigo !== '') guardarAtribucionManual(codigo);
    const texto = comprobantePago({ ...ultimoPago, codigo, hwid: obtenerHwid() });
    try {
      await navigator.clipboard.writeText(texto);
      msg.textContent = t('lp.comprobanteCopiado');
    } catch {
      msg.style.whiteSpace = 'pre-line';
      msg.textContent = texto;
    }
  });

  /**
   * Actualiza los enlaces al dueño de cada flujo. Telegram recibe el borrador
   * codificado en el chat y el usuario toca «Enviar»: sin token de bot en la
   * app no hay (ni debe haber) envío automático.
   */
  function actualizarAvisos(): void {
    const codigo = (codigoEl.textContent ?? '').trim();
    const propio = codigo !== '' && codigo !== '—' ? codigo : '';
    const plan = planSel.value;
    const red = netSel.value;

    avisoPago.textContent = t('rf.avisar', { usuario: `@${USUARIO_COBRO}` });
    avisoPago.href = enlaceAviso(
      textoAviso('pago', {
        codigo: propio,
        plan,
        red,
        txid: txidInput.value.trim(),
        monto: `${precioUsdt(plan as PlanId)} USDT`,
      }),
    );

    avisoLic.textContent = t('rf.avisarImportar', { usuario: `@${USUARIO_COBRO}` });
    avisoLic.href = enlaceAviso(textoAviso('lic', { codigo: propio }));

    avisoAcum.textContent = t('rf.pedirAcumulado');
    avisoAcum.href = enlaceAviso(textoAviso('acumulado', { codigo: propio }));

    avisoAyuda.textContent = t('rf.ayuda');
    avisoAyuda.href = enlaceAviso(textoAviso('soporte', { codigo: propio }));
  }

  /** Pinta el último acumulado verificado, solo si es del código propio. */
  async function pintarAcumulado(codigoPropio: string | undefined): Promise<void> {
    try {
      const guardado = leerAcumulado(await getMeta<unknown>(CLAVE_ACUMULADO));
      if (guardado === null || codigoPropio === undefined || guardado.codigo !== codigoPropio) {
        comUsdt.textContent = '';
        comDias.textContent = '';
        comVacio.hidden = false;
        return;
      }
      comUsdt.textContent = t('rf.usdt', {
        disponible: guardado.saldo.disponible_usdt,
        pendiente: guardado.saldo.pendiente_usdt,
        pagado: guardado.saldo.pagado_usdt,
      });
      comDias.textContent = t('rf.dias', {
        n: guardado.saldo.disponible_dias + guardado.saldo.pendiente_dias,
      });
      comVacio.hidden = true;
    } catch {
      comUsdt.textContent = '';
      comDias.textContent = '';
      comVacio.hidden = false;
    }
  }

  async function actualizarDatos(): Promise<void> {
    const plan = planSel.value as PlanId;
    const net = netSel.value as Net;
    addr.textContent = DIRECCIONES[net];
    monto.textContent = `${precioUsdt(plan)} USDT`;
    montoRaw.textContent = t('lp.unidades', { n: montoEsperado(plan, net).toString() });
    comision.textContent = t(net === 'bep20' ? 'lp.comisionBep20' : 'lp.comisionTrc20');

    const ahora = Math.floor(Date.now() / 1000);

    // La atribución se resuelve aparte de la licencia: si IndexedDB falla,
    // todavía podemos rellenar el campo desde la URL para que el comprador no
    // pierda el código del enlace.
    if (refInput.value.trim() === '') {
      let atribucion = await leerAtribucion(ahora).catch(() => null);
      if (atribucion === null) {
        atribucion = await atribuirDesdeEnlace(location.href, ahora).catch(() => null);
      }

      if (atribucion !== null) {
        refInput.value = atribucion.codigo;
        refMsg.textContent = t('lp.atribuido', { codigo: atribucion.codigo });
      } else {
        const enlace = leerEnlace(location.href);
        if (enlace.codigo !== undefined) {
          refInput.value = enlace.codigo;
          refMsg.textContent = t('lp.atribuido', { codigo: enlace.codigo });
        }
      }
    }

    try {
      const { registro } = await cargarYAsegurar(ahora);
      codigoEl.textContent = registro.codigoPropio ?? '—';
      await pintarAcumulado(registro.codigoPropio);

      const base = Math.max(registro.derecho?.expiresAt ?? 0, ahora);
      const fin = base + PLANES[plan].dias * 86_400;
      preview.textContent = t('lp.quedaraHasta', { fecha: fecha(fin) });
    } catch {
      preview.textContent = '';
    }

    actualizarAvisos();
  }

  planSel.addEventListener('change', () => void actualizarDatos());
  netSel.addEventListener('change', () => void actualizarDatos());
  // El TXID va dentro del borrador: el enlace se arma mientras se escribe.
  txidInput.addEventListener('input', () => actualizarAvisos());
  void actualizarDatos();

  async function verificarYRegistrar(txid: string, plan: PlanId, net: Net): Promise<void> {
    const controlador = new AbortController();
    abort?.abort();
    abort = controlador;
    const { signal } = controlador;
    cancelar.hidden = false;
    msg.textContent = t(net === 'trc20' ? 'lp.esperandoTrc' : 'lp.esperandoBep');

    try {
      // Dentro del `try`: si el almacenamiento rechaza, el `finally` devuelve
      // el botón de cancelar y limpia el abort en vez de dejar «esperando…».
      await setMeta(CLAVE_PENDIENTE, { net, txid, plan } satisfies Pendiente);
      await refrescarRecuperar();

      const pago = await verificarTxid(txid, plan, net, signal);
      if (signal.aborted) {
        if (abort === controlador) msg.textContent = t('lp.cancelada');
        return;
      }
      const ahora = Math.floor(Date.now() / 1000);
      await registrarPago(
        {
          txid: pago.txid,
          at: pago.at,
          amount: pago.amount.toString(),
          net: pago.net,
          from: pago.from,
        },
        plan,
        ahora,
      );
      onCambioActual?.();
      await limpiarPendiente();
      await refrescarRecuperar();

      const esperado = montoEsperado(plan, net);
      const excedente =
        pago.amount > esperado
          ? t('lp.excedente', {
              pagado: formatearUnidades(pago.amount, net),
              esperado: formatearUnidades(esperado, net),
            })
          : '';
      const reg = await cargarYAsegurar(ahora);
      const e = calcularEntitlement(reg.registro, ahora);
      msg.textContent = t('lp.pagado', { fecha: fecha(e.expiresAt) }) + excedente;

      // Los días del referido los suma el vendedor, no la app: si los sumara
      // aquí, un código inventado con checksum válido daría 10 % gratis.
      ultimoPago = { txid: pago.txid, plan, net, payer: pago.from };
      const codigoAjeno = revisarCodigoAjeno();
      if (codigoAjeno !== null) {
        guardarAtribucionManual(codigoAjeno);
        comprobanteBtn.hidden = false;
        msg.textContent += t('lp.enviaComprobante');
      } else {
        comprobanteBtn.hidden = true;
      }

      txidInput.value = '';
      await actualizarDatos();
    } catch (error) {
      if (abort === controlador) {
        // Ocultar de inmediato: la UI no debe quedar en «esperando…» mientras
        // se intenta limpiar el pendiente ni mientras falla el guardado.
        cancelar.hidden = true;
        msg.textContent = signal.aborted
          ? t('lp.cancelada')
          : error instanceof Error
            ? error.message
            : t('lp.errorVerificar');
        // Un TXID ya aplicado en este equipo no se va a recuperar nunca:
        // limpiamos el pendiente para que «Recuperar compra» no quede atascado.
        if (error instanceof ChainError && error.code === 'YA_USADO') {
          // La limpieza tiene su propio manejo: si IndexedDB falla aquí, no
          // puede tapar el mensaje de error ni rechazar el handler sin dueño.
          try {
            await limpiarPendiente();
            await refrescarRecuperar();
          } catch {
            // El pendiente queda para el próximo intento.
          }
        }
      }
    } finally {
      if (abort === controlador) {
        cancelar.hidden = true;
        abort = null;
      }
    }
  }

  async function refrescarRecuperar(): Promise<void> {
    const pendiente = await cargarPendiente();
    recuperar.hidden = pendiente === null;
    if (pendiente) {
      recuperar.title = `Pendiente: ${pendiente.txid.slice(0, 10)}… (${pendiente.net}, ${pendiente.plan})`;
    }
  }
  void refrescarRecuperar();

  d.querySelector('#licVerificar')?.addEventListener('click', () => {
    const txid = txidInput.value.trim();
    if (!txid) {
      msg.textContent = t('lp.pegaTxid');
      return;
    }
    void verificarYRegistrar(txid, planSel.value as PlanId, netSel.value as Net);
  });

  d.querySelector('#licCancelar')?.addEventListener('click', () => {
    abort?.abort();
    alternarVarios(false);
  });

  recuperar.addEventListener('click', async () => {
    const pendiente = await cargarPendiente();
    if (!pendiente) return;
    planSel.value = pendiente.plan;
    netSel.value = pendiente.net;
    txidInput.value = pendiente.txid;
    await actualizarDatos();
    void verificarYRegistrar(pendiente.txid, pendiente.plan, pendiente.net);
  });

  // Pago múltiple: en lugar de `prompt()` (que la WebView de Capacitor puede
  // no mostrar), se despliega un textarea dentro del propio diálogo.
  variosBtn.addEventListener('click', () => alternarVarios(true));

  async function verificarVarios(txids: string[], plan: PlanId, net: Net): Promise<void> {
    const ahora = Math.floor(Date.now() / 1000);

    // Cancelable: el botón «Cancelar» aborta la tanda como en el flujo simple.
    const controlador = new AbortController();
    abort?.abort();
    abort = controlador;
    const { signal } = controlador;
    cancelar.hidden = false;
    msg.textContent = t(net === 'trc20' ? 'lp.esperandoTrc' : 'lp.esperandoBep');

    let ok = 0;
    const errores: string[] = [];
    let ultimoOk: { txid: string; plan: PlanId; net: Net; payer: string } | null = null;
    for (const txid of txids) {
      if (signal.aborted) break;
      try {
        const pago = await verificarTxid(txid, plan, net, signal);
        if (signal.aborted) break;
        await registrarPago(
          {
            txid: pago.txid,
            at: pago.at,
            amount: pago.amount.toString(),
            net: pago.net,
            from: pago.from,
          },
          plan,
          ahora,
        );
        ok += 1;
        ultimoOk = { txid: pago.txid, plan, net, payer: pago.from };
      } catch (error) {
        errores.push(`${txid}: ${error instanceof Error ? error.message : 'error'}`);
      }
    }

    // Igual que en el flujo simple: avisar para que los gates y la vista
    // repinten, y dejar el último pago para poder copiar el comprobante.
    if (ok > 0) {
      onCambioActual?.();
      ultimoPago = ultimoOk;
      comprobanteBtn.hidden = ultimoOk === null;
    }

    msg.textContent = t('lp.activados', { ok, total: txids.length }) +
        (errores.length ? ' ' + errores.join(' | ') : '');
    if (abort === controlador) {
      cancelar.hidden = true;
      abort = null;
    }
    await actualizarDatos();
  }

  variosProcesar.addEventListener('click', () => {
    const txids = variosTxids.value
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (txids.length === 0) {
      msg.textContent = t('lp.pegaTxid');
      return;
    }
    alternarVarios(false);
    void verificarVarios(txids, planSel.value as PlanId, netSel.value as Net);
  });

  dialogo = d;
  return d;
}

/**
 * Abre el diálogo de licencia. `onCambio` se invoca tras cualquier cambio del
 * derecho (pago verificado, pago múltiple o `.lic` importado). El orquestador
 * pasa aquí `refrescarDerecho`, así que no hace falta escuchar eventos globales.
 */
export async function abrirLicencia(onCambio?: () => void): Promise<Entitlement | null> {
  onCambioActual = onCambio ?? null;
  const d = asegurarDialogo();
  const estado = d.querySelector('#licEstado') as HTMLElement;
  try {
    if (!d.open) d.showModal();
  } catch {
    // El navegador puede bloquear showModal si ya hay un modal abierto.
  }
  estado.textContent = t('lp.comprobando');

  try {
    const ahora = Math.floor(Date.now() / 1000);
    const { registro, alterado } = await cargarYAsegurar(ahora);
    const e = calcularEntitlement(registro, ahora);
    if (alterado) {
      estado.textContent = t('lp.relojAtras');
    } else if (e.estado === 'prueba') {
      estado.textContent = t('lp.pruebaDias', { n: e.diasRestantes });
    } else if (e.estado === 'licencia') {
      estado.textContent = t('lp.activaHasta', { fecha: fecha(e.expiresAt) });
    } else {
      estado.textContent = t('lp.lectura');
    }
    return e;
  } catch (error) {
    estado.textContent = error instanceof Error ? error.message : t('lp.noLeer');
    return null;
  }
}

export async function estadoLicencia(): Promise<Entitlement> {
  const ahora = Math.floor(Date.now() / 1000);
  const { registro } = await cargarYAsegurar(ahora);
  return calcularEntitlement(registro, ahora);
}

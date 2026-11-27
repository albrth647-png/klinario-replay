/**
 * UI de licencias: modal con plan, red, dirección, monto exacto y TXID.
 * No toca el motor de replay; solo habilita/deshabilita capacidades a través
 * del derecho de uso persistido en IndexedDB.
 */

import { getMeta, setMeta } from '../data/db';
import { verificarPago } from './chain';
import { DIRECCIONES } from './config';
import {
  aplicarToken,
  calcularEntitlement,
  cargarYAsegurar,
  registrarPago,
  type Entitlement,
} from './entitlement';
import { obtenerHwid } from './hwid';
import { PLANES, montoEsperado, precioUsdt } from './plans';
import { guardarRegistro } from './store';
import { verifyToken } from './token';
import { resumenToken } from './token-resumen';
import type { Net, PlanId } from './types';

const CLAVE_PENDIENTE = 'licensePendiente';

type Pendiente = { net: Net; txid: string; plan: PlanId };

let dialogo: HTMLDialogElement | null = null;

function formatearUnidades(valor: bigint, net: Net): string {
  const decimales = net === 'trc20' ? 6 : 18;
  const base = 10n ** BigInt(decimales);
  const entero = valor / base;
  const resto = valor % base;
  if (resto === 0n) return entero.toString();
  const frac = resto.toString().padStart(decimales, '0').replace(/0+$/, '');
  return `${entero}.${frac}`;
}

function fecha(segundos: number): string {
  return new Date(segundos * 1000).toLocaleString();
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
        <h2>Licencia</h2>
        <button id="licClose" class="icon" type="button" aria-label="Cerrar">
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" /></svg>
        </button>
      </header>
      <div id="licEstado" class="empty-note"></div>
      <label>Plan
        <select id="licPlan">
          ${Object.entries(PLANES)
            .map(([p, v]) => `<option value="${p}">${p} — ${v.meses} mes(es) (${v.dias} días)</option>`)
            .join('')}
        </select>
      </label>
      <label>Red
        <select id="licNet">
          <option value="bep20" selected>BEP-20 (USDT) — recomendada</option>
          <option value="trc20">TRC-20 (USDT)</option>
        </select>
      </label>
      <div class="spec">
        <div>
          <b>Dirección</b>
          <code id="licAddr"></code>
          <button id="licCopiar" class="ghost" type="button">Copiar dirección</button>
        </div>
        <div>
          <b>Monto exacto</b>
          <code id="licMonto"></code>
          <span class="empty-note" id="licMontoRaw"></span>
        </div>
      </div>
      <p id="licComision" class="empty-note"></p>
      <p id="licPreview" class="empty-note"></p>
      <label>TXID
        <input id="licTxid" type="text" placeholder="0x… (BEP-20) o hash de 64 hex (TRC-20)" autocomplete="off" />
      </label>
      <div class="capital-chips" role="group">
        <button id="licVerificar" class="primary" type="button">Verificar pago</button>
        <button id="licRecuperar" class="ghost" type="button" hidden>Recuperar compra</button>
        <button id="licVarios" class="ghost" type="button">Ya compré (varios TXID)</button>
        <button id="licImportar" class="ghost" type="button">Importar .lic</button>
        <button id="licCancelar" class="ghost" type="button" hidden>Cancelar</button>
      </div>
      <p id="licMsg" class="empty-note"></p>
      <footer>
        <span class="empty-note">La prueba dura 7 días; al vencer, modo lectura.</span>
        <button id="licDone" class="ghost" type="button">Cerrar</button>
      </footer>
    </div>
  `;
  document.body.appendChild(d);

  const planSel = d.querySelector('#licPlan') as HTMLSelectElement;
  const netSel = d.querySelector('#licNet') as HTMLSelectElement;
  const txidInput = d.querySelector('#licTxid') as HTMLInputElement;
  const addr = d.querySelector('#licAddr') as HTMLElement;
  const monto = d.querySelector('#licMonto') as HTMLElement;
  const montoRaw = d.querySelector('#licMontoRaw') as HTMLElement;
  const comision = d.querySelector('#licComision') as HTMLElement;
  const preview = d.querySelector('#licPreview') as HTMLElement;
  const msg = d.querySelector('#licMsg') as HTMLElement;
  const recuperar = d.querySelector('#licRecuperar') as HTMLButtonElement;
  const cancelar = d.querySelector('#licCancelar') as HTMLButtonElement;
  let abort: AbortController | null = null;

  const close = (ev?: Event) => {
    ev?.preventDefault();
    ev?.stopPropagation();
    abort?.abort();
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
      b.textContent = 'Copiado';
      setTimeout(() => (b.textContent = 'Copiar dirección'), 1200);
    } catch {
      /* clipboard no disponible */
    }
  });

  async function actualizarDatos(): Promise<void> {
    const plan = planSel.value as PlanId;
    const net = netSel.value as Net;
    addr.textContent = DIRECCIONES[net];
    monto.textContent = `${precioUsdt(plan)} USDT`;
    montoRaw.textContent = `${montoEsperado(plan, net).toString()} unidades mínimas`;
    comision.textContent =
      net === 'bep20'
        ? 'Comisión de red BEP-20: la pagas tú (unos céntimos), no se devuelve. Finalidad en ~1 s.'
        : 'Comisión de red TRC-20: la pagas tú (más alta), no se devuelve. Finalidad en ~1 min.';

    const ahora = Math.floor(Date.now() / 1000);
    try {
      const { registro } = await cargarYAsegurar(ahora);
      const base = Math.max(registro.derecho?.expiresAt ?? 0, ahora);
      const fin = base + PLANES[plan].dias * 86_400;
      preview.textContent = `Quedará activa hasta ${fecha(fin)}.`;
    } catch {
      preview.textContent = '';
    }
  }

  planSel.addEventListener('change', () => void actualizarDatos());
  netSel.addEventListener('change', () => void actualizarDatos());
  void actualizarDatos();

  async function verificarYRegistrar(txid: string, plan: PlanId, net: Net): Promise<void> {
    abort?.abort();
    abort = new AbortController();
    const { signal } = abort;
    cancelar.hidden = false;
    msg.textContent =
      net === 'trc20'
        ? 'Esperando finalidad en TRON (~1 min)…'
        : 'Esperando confirmación en BSC (~1 s)…';

    await setMeta(CLAVE_PENDIENTE, { net, txid, plan } satisfies Pendiente);
    await refrescarRecuperar();

    try {
      const pago = await verificarTxid(txid, plan, net, signal);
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
      await limpiarPendiente();
      await refrescarRecuperar();

      const esperado = montoEsperado(plan, net);
      const excedente = pago.amount > esperado
        ? ` Pagaste ${formatearUnidades(pago.amount, net)} USDT (${formatearUnidades(esperado, net)} esperados); el excedente no se devuelve.`
        : '';
      const reg = await cargarYAsegurar(ahora);
      const e = calcularEntitlement(reg.registro, ahora);
      msg.textContent = `Pago confirmado. Licencia activa hasta ${fecha(e.expiresAt)}.${excedente}`;
      txidInput.value = '';
      await actualizarDatos();
    } catch (error) {
      if (signal.aborted) {
        msg.textContent = 'Verificación cancelada. Puedes recuperar la compra más tarde.';
      } else {
        msg.textContent = error instanceof Error ? error.message : 'Error al verificar';
      }
    } finally {
      cancelar.hidden = true;
      abort = null;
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
      msg.textContent = 'Pega el TXID del pago.';
      return;
    }
    void verificarYRegistrar(txid, planSel.value as PlanId, netSel.value as Net);
  });

  d.querySelector('#licCancelar')?.addEventListener('click', () => abort?.abort());

  recuperar.addEventListener('click', async () => {
    const pendiente = await cargarPendiente();
    if (!pendiente) return;
    planSel.value = pendiente.plan;
    netSel.value = pendiente.net;
    txidInput.value = pendiente.txid;
    await actualizarDatos();
    void verificarYRegistrar(pendiente.txid, pendiente.plan, pendiente.net);
  });

  d.querySelector('#licVarios')?.addEventListener('click', async () => {
    const texto = prompt('Pega los TXID separados por comas o saltos de línea:') ?? '';
    const txids = texto
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (txids.length === 0) return;
    const plan = planSel.value as PlanId;
    const net = netSel.value as Net;
    const ahora = Math.floor(Date.now() / 1000);
    let ok = 0;
    const errores: string[] = [];
    for (const txid of txids) {
      try {
        const pago = await verificarTxid(txid, plan, net);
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
      } catch (error) {
        errores.push(`${txid}: ${error instanceof Error ? error.message : 'error'}`);
      }
    }
    msg.textContent = `Activados ${ok}/${txids.length}.${errores.length ? ' ' + errores.join(' | ') : ''}`;
    await actualizarDatos();
  });

  d.querySelector('#licImportar')?.addEventListener('click', async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.lic,text/plain';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      const texto = await file.text();
      msg.textContent = 'Verificando token…';
      try {
        const payload = await verifyToken(texto.trim(), { hwid: obtenerHwid() });
        const ahora = Math.floor(Date.now() / 1000);
        const { registro } = await cargarYAsegurar(ahora);
        const nuevo = aplicarToken(registro, payload, ahora);
        await guardarRegistro(nuevo);
        const r = resumenToken(payload);
        const equipo = r.portatil ? 'portátil' : r.hwid;
        const pagos = r.pagos === 1 ? '1 pago' : `${r.pagos} pagos`;
        const redes = r.redes.length > 0 ? ` (${r.redes.join(' + ')})` : '';
        msg.textContent =
          `Licencia importada (${r.plan}): emitida ${fecha(r.issuedAt)}, ` +
          `válida desde ${fecha(r.notBefore)}, activa hasta ${fecha(r.expiresAt)}. ` +
          `Equipo: ${equipo}. ${pagos}${redes}.`;
        await actualizarDatos();
      } catch (error) {
        msg.textContent = error instanceof Error ? error.message : 'Token inválido';
      }
    });
    input.click();
  });

  dialogo = d;
  return d;
}

export async function abrirLicencia(): Promise<void> {
  const d = asegurarDialogo();
  const estado = d.querySelector('#licEstado') as HTMLElement;
  try {
    if (!d.open) d.showModal();
  } catch {
    // El navegador puede bloquear showModal si ya hay un modal abierto.
  }
  estado.textContent = 'Comprobando licencia…';

  try {
    const ahora = Math.floor(Date.now() / 1000);
    const { registro, alterado } = await cargarYAsegurar(ahora);
    const e = calcularEntitlement(registro, ahora);
    if (alterado) {
      estado.textContent = 'Aviso: se detectó el reloj hacia atrás; se usó la última fecha conocida.';
    } else if (e.estado === 'prueba') {
      estado.textContent = `Prueba activa: ${e.diasRestantes} días restantes.`;
    } else if (e.estado === 'licencia') {
      estado.textContent = `Licencia activa hasta ${fecha(e.expiresAt)}.`;
    } else {
      estado.textContent = 'Modo lectura: sin replay, sin descarga, sin exportación, sin coach.';
    }
  } catch (error) {
    estado.textContent = error instanceof Error ? error.message : 'No se pudo leer la licencia.';
  }
}

export async function estadoLicencia(): Promise<Entitlement> {
  const ahora = Math.floor(Date.now() / 1000);
  const { registro } = await cargarYAsegurar(ahora);
  return calcularEntitlement(registro, ahora);
}

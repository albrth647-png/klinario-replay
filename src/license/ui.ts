/**
 * UI de licencias: modal con plan, red, dirección, monto exacto y TXID.
 * No toca el motor de replay; solo habilita/deshabilita capacidades a través
 * del derecho de uso persistido en IndexedDB.
 */

import { DIRECCIONES } from './config';
import { PLANES, montoEsperado } from './plans';
import { verificarBep20 } from './chain/bep20';
import { verificarTrc20 } from './chain/trc20';
import { verifyToken } from './token';
import {
  aplicarToken,
  calcularEntitlement,
  cargarYAsegurar,
  registrarPago,
} from './entitlement';
import { cargarRegistro, guardarRegistro } from './store';
import type { Net, PlanId } from './types';

let dialogo: HTMLDialogElement | null = null;

function asegurarDialogo(): HTMLDialogElement {
  if (dialogo && document.body.contains(dialogo)) return dialogo;

  const d = document.createElement('dialog');
  d.id = 'license';
  d.className = 'sheet';
  d.innerHTML = `
    <div class="sheet">
      <header>
        <h2>Licencia</h2>
        <button id="licClose" class="icon" aria-label="Cerrar">
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" /></svg>
        </button>
      </header>
      <div id="licEstado" class="empty-note"></div>
      <label>Plan
        <select id="licPlan">
          ${Object.entries(PLANES)
            .map(([p, d]) => `<option value="${p}">${p} — ${d.meses} mes(es) (${d.dias} días)</option>`)
            .join('')}
        </select>
      </label>
      <label>Red
        <select id="licNet">
          <option value="trc20">TRC-20 (USDT)</option>
          <option value="bep20">BEP-20 (USDT)</option>
        </select>
      </label>
      <div class="spec">
        <div><b>Dirección</b><br /><code id="licAddr"></code></div>
        <div><b>Monto exacto</b><br /><code id="licMonto"></code></div>
      </div>
      <label>TXID
        <input id="licTxid" type="text" placeholder="0x… o txid de TRON" autocomplete="off" />
      </label>
      <div class="capital-chips" role="group">
        <button id="licVerificar" class="primary">Verificar pago</button>
        <button id="licVarios" class="ghost">Ya compré (varios TXID)</button>
        <button id="licImportar" class="ghost">Importar .lic</button>
      </div>
      <p id="licMsg" class="empty-note"></p>
      <footer>
        <span class="empty-note">La prueba dura 7 días; al vencer, modo lectura.</span>
        <button id="licDone" class="ghost">Cerrar</button>
      </footer>
    </div>
  `;
  document.body.appendChild(d);

  const close = () => d.close();
  d.querySelector('#licClose')?.addEventListener('click', close);
  d.querySelector('#licDone')?.addEventListener('click', close);

  const planSel = d.querySelector('#licPlan') as HTMLSelectElement;
  const netSel = d.querySelector('#licNet') as HTMLSelectElement;
  const addr = d.querySelector('#licAddr') as HTMLElement;
  const monto = d.querySelector('#licMonto') as HTMLElement;
  const msg = d.querySelector('#licMsg') as HTMLElement;

  function actualizarDatos() {
    const plan = planSel.value as PlanId;
    const net = netSel.value as Net;
    addr.textContent = DIRECCIONES[net];
    monto.textContent = montoEsperado(plan, net).toString();
  }
  planSel.addEventListener('change', actualizarDatos);
  netSel.addEventListener('change', actualizarDatos);
  actualizarDatos();

  d.querySelector('#licVerificar')?.addEventListener('click', async () => {
    const plan = planSel.value as PlanId;
    const net = netSel.value as Net;
    const txid = (d.querySelector('#licTxid') as HTMLInputElement).value.trim();
    msg.textContent = 'Verificando…';
    try {
      const ahora = Math.floor(Date.now() / 1000);
      const esperado = montoEsperado(plan, net);
      const pago =
        net === 'trc20'
          ? await verificarTrc20(txid, esperado, { fetch })
          : await verificarBep20(txid, esperado, { fetch });
      await registrarPago(pago, plan, ahora);
      const reg = await cargarRegistro(ahora);
      const e = calcularEntitlement(reg, ahora);
      msg.textContent = `Licencia activa hasta ${new Date(e.expiresAt * 1000).toLocaleString()}.`;
    } catch (error) {
      msg.textContent = error instanceof Error ? error.message : 'Error al verificar';
    }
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
    const esperado = montoEsperado(plan, net);
    let ok = 0;
    const errores: string[] = [];
    for (const txid of txids) {
      try {
        const pago =
          net === 'trc20'
            ? await verificarTrc20(txid, esperado, { fetch })
            : await verificarBep20(txid, esperado, { fetch });
        await registrarPago(pago, plan, ahora);
        ok += 1;
      } catch (error) {
        errores.push(`${txid}: ${error instanceof Error ? error.message : 'error'}`);
      }
    }
    msg.textContent = `Activados ${ok}/${txids.length}.${errores.length ? ' ' + errores.join(' | ') : ''}`;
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
        const payload = await verifyToken(texto.trim());
        const ahora = Math.floor(Date.now() / 1000);
        const { registro } = await cargarYAsegurar(ahora);
        const nuevo = aplicarToken(registro, payload, ahora);
        await guardarRegistro(nuevo);
        msg.textContent = `Licencia importada: activa hasta ${new Date(payload.expiresAt * 1000).toLocaleString()}.`;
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
  const ahora = Math.floor(Date.now() / 1000);
  const { registro, alterado } = await cargarYAsegurar(ahora);
  const e = calcularEntitlement(registro, ahora);
  const estado = d.querySelector('#licEstado') as HTMLElement;
  if (alterado) {
    estado.textContent = 'Aviso: se detectó el reloj hacia atrás; se usó la última fecha conocida.';
  } else if (e.estado === 'prueba') {
    estado.textContent = `Prueba activa: ${e.diasRestantes} días restantes.`;
  } else if (e.estado === 'licencia') {
    estado.textContent = `Licencia activa hasta ${new Date(e.expiresAt * 1000).toLocaleString()}.`;
  } else {
    estado.textContent = 'Modo lectura: sin replay, sin descarga, sin exportación, sin coach.';
  }
  d.showModal();
}

export async function estadoLicencia(): Promise<ReturnType<typeof calcularEntitlement>> {
  const ahora = Math.floor(Date.now() / 1000);
  const { registro } = await cargarYAsegurar(ahora);
  return calcularEntitlement(registro, ahora);
}

/**
 * Asistente de MT5: configuración del puente, selección de símbolos y descarga.
 *
 * El puente corre en el PC del usuario; si no está, se avisa y no se toca nada.
 * El símbolo del bróker se canoniza (EURUSD.a → EURUSD) para que la ficha y la
 * caché usen un nombre estable.
 */

import type { Dep } from '../../app/ports';
import * as store from '../../data/db';
import { downloadDataset, IndexedDbM1Store } from '../../data/sources';
import { Mt5DataSource, canonicalSymbol } from '../../data/sources/mt5';
import { num, t } from '../../i18n/t.ts';
import { escapeAttr, escapeHtml } from '../../shared/html';

export function crearMt5(ctx: Dep): { abrir(): void } {
  let mt5Source: Mt5DataSource | null = null;

  function getMt5Source(): Mt5DataSource {
    if (!mt5Source) mt5Source = new Mt5DataSource();
    return mt5Source;
  }

  function showWizard(): void {
    const source = getMt5Source();
    const existing = document.getElementById('mt5Wizard');
    if (existing) existing.remove();

    const dialog = document.createElement('dialog');
    dialog.id = 'mt5Wizard';
    dialog.className = 'sheet';
    dialog.innerHTML = `
    <div class="sheet">
      <header>
        <h2>Conectar MT5</h2>
        <button id="mt5Close" class="icon" aria-label="Cerrar">
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" /></svg>
        </button>
      </header>
      <div id="mt5Content"></div>
    </div>
  `;
    document.body.appendChild(dialog);

    const content = dialog.querySelector('#mt5Content') as HTMLElement;
    const closeBtn = dialog.querySelector('#mt5Close') as HTMLButtonElement;
    closeBtn.addEventListener('click', () => dialog.close());

    renderStep1(content, source, dialog);
    dialog.showModal();
  }

  function renderStep1(
    content: HTMLElement,
    source: Mt5DataSource,
    dialog: HTMLDialogElement,
  ): void {
    const cfg = source.getConfig();
    content.innerHTML = `
    <div class="mt5-step">
      <h3>Paso 1: Configurar puente MT5</h3>
      <p class="empty-note">El puente MT5 corre en tu PC. Arráncalo con: <code>cd mt5-bridge && npm start</code></p>
      <label>URL del puente
        <input id="mt5BridgeUrl" type="text" value="${escapeAttr(cfg?.bridgeUrl ?? 'http://localhost:8080')}" placeholder="http://localhost:8080" />
      </label>
      <label>Servidor MT5
        <input id="mt5Server" type="text" value="${escapeAttr(cfg?.server ?? '')}" placeholder="Weltrade-Real" />
      </label>
      <label>Login
        <input id="mt5Login" type="text" value="" placeholder="12345678" />
      </label>
      <label>Contraseña
        <input id="mt5Password" type="password" value="" placeholder="••••••••" />
      </label>
      <p class="empty-note">Las credenciales se guardan cifradas en este dispositivo (secureStorage). Vuelve a escribirlas si quieres cambiar de cuenta.</p>
      <p class="empty-note">💡 Usa la contraseña de inversor (solo lectura) por seguridad.</p>
      <div class="mt5-actions">
        <button id="mt5Test" class="ghost">Probar conexión</button>
        <button id="mt5Save" class="primary">Guardar y conectar</button>
      </div>
      <div id="mt5Status" class="mt5-status"></div>
    </div>
  `;

    const statusEl = content.querySelector('#mt5Status') as HTMLElement;

    // Probar conexión (solo puente)
    content.querySelector('#mt5Test')?.addEventListener('click', async () => {
      const url = (content.querySelector('#mt5BridgeUrl') as HTMLInputElement).value;
      statusEl.textContent = t('mt5.probando');
      try {
        const res = await fetch(`${url}/api/mt5/status`, { signal: AbortSignal.timeout(3000) });
        if (res.ok) {
          const data = await res.json();
          statusEl.textContent = data.connected
            ? `✅ Puente disponible. Conectado a ${data.server} (login ${data.login})`
            : `✅ Puente disponible. No conectado al broker.`;
          statusEl.style.color = 'var(--up, #4caf50)';
        } else {
          statusEl.textContent = '❌ Puente respondió con error.';
          statusEl.style.color = 'var(--down, #f44336)';
        }
      } catch {
        statusEl.textContent = '❌ No se pudo conectar al puente. ¿Está corriendo?';
        statusEl.style.color = 'var(--down, #f44336)';
      }
    });

    // Guardar y conectar
    content.querySelector('#mt5Save')?.addEventListener('click', async () => {
      const bridgeUrl = (content.querySelector('#mt5BridgeUrl') as HTMLInputElement).value;
      const server = (content.querySelector('#mt5Server') as HTMLInputElement).value;
      const login = (content.querySelector('#mt5Login') as HTMLInputElement).value;
      const password = (content.querySelector('#mt5Password') as HTMLInputElement).value;

      if (!server || !login || !password) {
        statusEl.textContent = t('mt5.faltanCampos');
        statusEl.style.color = 'var(--down, #f44336)';
        return;
      }

      await source.setConfig({ bridgeUrl, server, login, password });
      statusEl.textContent = t('mt5.conectando');
      statusEl.style.color = '';

      const result = await source.connect();
      if (result.ok) {
        statusEl.textContent = `✅ Conectado a ${result.account?.name || server}. Moneda: ${result.account?.currency || 'N/A'}`;
        statusEl.style.color = 'var(--up, #4caf50)';
        // Paso 2: seleccionar símbolos
        setTimeout(() => renderStep2(content, source, dialog), 1500);
      } else {
        statusEl.textContent = `❌ ${result.error}`;
        statusEl.style.color = 'var(--down, #f44336)';
      }
    });
  }

  function renderStep2(
    content: HTMLElement,
    source: Mt5DataSource,
    dialog: HTMLDialogElement,
  ): void {
    content.innerHTML = `
    <div class="mt5-step">
      <h3>Paso 2: Seleccionar símbolos</h3>
      <p class="empty-note">Busca y selecciona los símbolos que quieres descargar.</p>
      <div class="mt5-search">
        <input id="mt5SymbolSearch" type="text" placeholder="Buscar símbolo (ej. EUR, XAU, US30)" />
        <button id="mt5SearchBtn" class="ghost">Buscar</button>
      </div>
      <div id="mt5SymbolList" class="mt5-symbols"></div>
      <div class="mt5-actions">
        <button id="mt5Back" class="ghost">Volver</button>
        <button id="mt5Download" class="primary">Descargar seleccionados</button>
      </div>
      <div id="mt5Status" class="mt5-status"></div>
    </div>
  `;

    const selected = new Set<string>();
    const symbolList = content.querySelector('#mt5SymbolList') as HTMLElement;
    const statusEl = content.querySelector('#mt5Status') as HTMLElement;

    async function doSearch(query: string): Promise<void> {
      statusEl.textContent = t('mt5.buscando');
      const symbols = await source.searchSymbols(query || 'EUR');
      if (symbols.length === 0) {
        symbolList.innerHTML = '<p class="empty-note">No se encontraron símbolos.</p>';
        statusEl.textContent = '';
        return;
      }
      symbolList.innerHTML = symbols
        .map(
          (s) => `
      <label class="mt5-sym-item">
        <input type="checkbox" data-sym="${escapeAttr(s)}" ${selected.has(s) ? 'checked' : ''} />
        <span>${escapeHtml(s)}</span>
      </label>
    `,
        )
        .join('');

      symbolList.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
        cb.addEventListener('change', (e) => {
          const sym = (e.target as HTMLInputElement).dataset.sym!;
          if ((e.target as HTMLInputElement).checked) selected.add(sym);
          else selected.delete(sym);
        });
      });
      statusEl.textContent = `${symbols.length} símbolos encontrados.`;
    }

    // Búsqueda inicial
    void doSearch('EUR');

    content.querySelector('#mt5SearchBtn')?.addEventListener('click', () => {
      const q = (content.querySelector('#mt5SymbolSearch') as HTMLInputElement).value;
      void doSearch(q);
    });

    content.querySelector('#mt5SymbolSearch')?.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') {
        const q = (e.target as HTMLInputElement).value;
        void doSearch(q);
      }
    });

    content.querySelector('#mt5Back')?.addEventListener('click', () => {
      renderStep1(content, source, dialog);
    });

    content.querySelector('#mt5Download')?.addEventListener('click', async () => {
      if (selected.size === 0) {
        statusEl.textContent = t('mt5.eligeUno');
        statusEl.style.color = 'var(--down, #f44336)';
        return;
      }
      renderStep3(content, source, [...selected]);
    });
  }

  function renderStep3(
    content: HTMLElement,
    source: Mt5DataSource,
    symbols: string[],
  ): void {
    const { library, shell } = ctx();
    content.innerHTML = `
    <div class="mt5-step">
      <h3>Paso 3: Descargando datos</h3>
      <p class="empty-note">Descargando M1 de ${symbols.length} símbolo(s)...</p>
      <div id="mt5DownloadList" class="mt5-download-list"></div>
      <div class="mt5-actions">
        <button id="mt5Done" class="primary" disabled>Finalizar</button>
      </div>
    </div>
  `;

    const downloadList = content.querySelector('#mt5DownloadList') as HTMLElement;
    const doneBtn = content.querySelector('#mt5Done') as HTMLButtonElement;

    // Descargar cada símbolo
    void (async () => {
      let completed = 0;
      for (const sym of symbols) {
        const item = document.createElement('div');
        item.className = 'mt5-dl-item';
        item.innerHTML = `<span>${escapeHtml(sym)}</span> <span class="mt5-dl-status">Descargando...</span>`;
        downloadList.appendChild(item);
        const statusSpan = item.querySelector('.mt5-dl-status') as HTMLElement;

        try {
          const canonical = canonicalSymbol(sym);
          const { record } = await downloadDataset({
            source,
            symbol: canonical,
            fetchSymbol: sym,
            days: 30,
            store: new IndexedDbM1Store(),
            onProgress: ({ bars }) => {
              statusSpan.textContent = t('mt5.velas', { n: num(bars) });
            },
          });
          await store.saveDataset(record);
          // Ficha del activo según el bróker: tick, clase, moneda...
          try {
            const spec = await source.spec(sym);
            await store.saveInstrument(spec);
          } catch {
            // La ficha se infiere después si falla; no bloquea la descarga.
          }
          statusSpan.textContent = t('mt5.listo', { n: num(record.count) });
          statusSpan.style.color = 'var(--up, #4caf50)';
        } catch (e) {
          statusSpan.textContent = `❌ ${e instanceof Error ? e.message : String(e)}`;
          statusSpan.style.color = 'var(--down, #f44336)';
        }
        completed++;
        if (completed === symbols.length) {
          doneBtn.disabled = false;
        }
      }
    })();

    doneBtn.addEventListener('click', () => {
      content.closest('dialog')?.close();
      void library.render();
      shell.toast(t('mt5.guardado'));
    });
  }

  function abrir(): void {
    // Fase 2: el puente MT5 es de Arsenal; sin el permiso firmado ni se abre.
    if (!ctx().entitlement.permisos().mt5) {
      ctx().shell.toast(t('lectura.mt5'));
      return;
    }
    showWizard();
  }

  return { abrir };
}

#!/usr/bin/env python3
"""Paso 2: sonda runtime del ticket del dock con tipos y trailing (Playwright).

Sirve klinario-replay/dist por HTTP local, importa el CSV de prueba por #file,
abre el panel de operaciones, pone una orden limite de compra 10 pips bajo el
ultimo cierre con trailing de 200 ticks y la envia. Verifica que el panel se
cierra sin error (orden aceptada) y toma captura. La orden limite queda
pendiente, asi que no depende del diario/abiertas.

Uso:
    cd klinario-replay && npm run build
    python3 tests/e2e/paso2-ticket-probe.py [csv] [puerto]

Sale 0 si la orden limite fue aceptada sin errores de consola propios.
"""
import json
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parents[2]
DIST = RAIZ / "dist"
CSV = Path(sys.argv[1]) if len(sys.argv) > 1 else RAIZ / ".tmp-datos" / "EURUSD_M1.csv"
PUERTO = int(sys.argv[2]) if len(sys.argv) > 2 else 8751
CAPTURA = RAIZ / ".tmp-datos" / "paso2-ticket.png"


def servir() -> ThreadingHTTPServer:
    handler = partial(SimpleHTTPRequestHandler, directory=str(DIST))
    httpd = ThreadingHTTPServer(("127.0.0.1", PUERTO), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def main() -> int:
    if not (DIST / "index.html").exists():
        print("FALTA dist/: corre primero `npm run build`", file=sys.stderr)
        return 1
    if not CSV.exists():
        print(f"FALTA el CSV de prueba: {CSV}", file=sys.stderr)
        return 1

    httpd = servir()
    url = f"http://127.0.0.1:{PUERTO}/index.html"
    errores: list[str] = []
    resultado: dict = {"sonda_corrio": False}
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            page.on("console", lambda m: errores.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: errores.append(str(e)))
            page.goto(url)
            page.wait_for_timeout(2500)

            page.set_input_files("#file", str(CSV))
            page.wait_for_timeout(3000)
            page.evaluate(
                """() => {
                  const btns = [...document.querySelectorAll('button, a')];
                  const chartBtn = btns.find(
                    (b) => b.textContent.trim() === 'Chart' || b.textContent.trim() === 'Gráfico',
                  );
                  if (chartBtn) chartBtn.click();
                }"""
            )
            page.wait_for_timeout(2500)

            # Abrir el ticket y poner orden limite de compra + trailing.
            apertura = page.evaluate(
                """() => {
                  const tradeBtn = document.querySelector('[data-dock="trade"]');
                  if (tradeBtn) tradeBtn.click();
                  const type = document.getElementById('dpType');
                  const entryEl = document.getElementById('dpEntry');
                  const entry = parseFloat((entryEl?.textContent || '').replace(',', '.'));
                  const target = Math.round((entry - 0.0010) * 100000) / 100000;
                  if (type) {
                    type.value = 'limit';
                    type.dispatchEvent(new Event('change', {bubbles:true}));
                  }
                  const price = document.getElementById('dpPrice');
                  if (price) {
                    price.value = String(target);
                    price.dispatchEvent(new Event('input', {bubbles:true}));
                  }
                  const trail = document.getElementById('dpTrailTicks');
                  if (trail) {
                    trail.value = '200';
                    trail.dispatchEvent(new Event('input', {bubbles:true}));
                  }
                  const lots = document.getElementById('dpLots');
                  if (lots) {
                    lots.value = '0.01';
                    lots.dispatchEvent(new Event('input', {bubbles:true}));
                  }
                  const submit = document.getElementById('dpSubmit');
                  return {
                    hayPanel: !!type,
                    entry,
                    target,
                    submitHabilitado: submit ? !submit.disabled : false,
                    error: document.getElementById('dpError')?.textContent || '',
                  };
                }"""
            )
            resultado["apertura"] = apertura
            page.wait_for_timeout(800)

            page.evaluate("() => document.getElementById('dpSubmit')?.click()")
            page.wait_for_timeout(2000)

            estado = page.evaluate(
                """() => ({
                  panelOculto: document.getElementById('tradePanel')?.hidden ?? null,
                  error: document.getElementById('dpError')?.textContent || '',
                })"""
            )
            resultado["tras_envio"] = estado

            # Cerrar el modal de acceso si tapa la captura.
            page.evaluate(
                """() => {
                  const btns = [...document.querySelectorAll('button')];
                  const ahora = btns.find((b) => /Ahora no|Not now/i.test(b.textContent || ''));
                  if (ahora) ahora.click();
                  return !!ahora;
                }"""
            )
            page.wait_for_timeout(1000)
            CAPTURA.parent.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(CAPTURA))
            resultado["captura"] = str(CAPTURA)

            resultado["orden_aceptada"] = bool(
                apertura.get("submitHabilitado") and estado.get("panelOculto") is True
            )
            resultado["sonda_corrio"] = True
            browser.close()
    finally:
        httpd.shutdown()

    propios = [e for e in errores if "klinario-saas" not in e]
    resultado["erroresConsola"] = propios[:5]
    print(json.dumps(resultado, ensure_ascii=False, indent=1))
    return 0 if resultado.get("orden_aceptada") and not propios else 1


if __name__ == "__main__":
    raise SystemExit(main())

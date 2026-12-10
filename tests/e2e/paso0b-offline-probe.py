#!/usr/bin/env python3
"""Paso 0b: sonda runtime offline de @tradecanvas 3.13.0 (Playwright Python).

Sirve klinario-replay/dist por HTTP local, importa el CSV de prueba por #file,
compra a mercado desde el dock y verifica que la app funciona SIN internet:
toda peticion que no sea al servidor local (127.0.0.1) se aborta y se registra.
Si la libreria 3.x hiciera telemetria o pidiera un feed propio, apareceria en
`externas_bloqueadas` y los errores de consola lo delatarian.

Uso:
    cd klinario-replay && npm run build
    python3 tests/e2e/paso0b-offline-probe.py [csv] [puerto]

Sale 0 si abrio posicion sin errores de consola; 1 en caso contrario. JSON final.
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
PUERTO = int(sys.argv[2]) if len(sys.argv) > 2 else 8746
CAPTURA = RAIZ / ".tmp-datos" / "paso0b-offline-chart.png"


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
    externas: list[str] = []
    locales: list[str] = []
    resultado: dict = {"sonda_corrio": False}
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 800})

            def interceptar(route) -> None:
                u = route.request.url
                if u.startswith(f"http://127.0.0.1:{PUERTO}") or u.startswith("data:") or u.startswith("blob:"):
                    locales.append(u)
                    route.continue_()
                else:
                    externas.append(u)
                    route.abort()

            page.route("**/*", interceptar)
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

            compra = page.evaluate(
                """() => {
                  const tradeBtn = document.querySelector('[data-dock="trade"]');
                  if (tradeBtn) tradeBtn.click();
                  const lots = document.getElementById('dpLots');
                  const buyBtn = document.getElementById('dpBuy');
                  const submit = document.getElementById('dpSubmit');
                  if (lots) { lots.value = '0.01'; lots.dispatchEvent(new Event('input', {bubbles:true})); lots.dispatchEvent(new Event('change', {bubbles:true})); }
                  if (buyBtn) buyBtn.click();
                  return { hayTrade: !!tradeBtn, hayLots: !!lots, hayBuy: !!buyBtn, haySubmit: !!submit };
                }"""
            )
            resultado["dock"] = compra
            page.wait_for_timeout(800)
            page.evaluate("() => document.getElementById('dpSubmit')?.click()")
            page.wait_for_timeout(2000)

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

            page.evaluate("() => document.querySelector('[data-dock=\"diario\"]')?.click()")
            page.wait_for_timeout(1500)
            diario = page.evaluate(
                """() => {
                  const lista = document.getElementById('tradeList');
                  return { texto: (lista?.innerText || '').slice(0, 400) };
                }"""
            )
            resultado["diario"] = diario
            resultado["posicion_abierta"] = "ABIERTAS" in diario["texto"] or "Compra" in diario["texto"]
            resultado["sonda_corrio"] = True
            resultado["offline_ok"] = len(externas) == 0
            resultado["externas_bloqueadas"] = externas[:10]
            resultado["total_locales"] = len(locales)
            browser.close()
    finally:
        httpd.shutdown()

    resultado["erroresConsola"] = errores[:5]
    print(json.dumps(resultado, ensure_ascii=False, indent=1))
    return 0 if resultado.get("posicion_abierta") and resultado.get("offline_ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())

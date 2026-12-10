#!/usr/bin/env python3
"""Paso 1: sonda runtime del chart nativo (Playwright Python ya instalado).

Sirve klinario-replay/dist por HTTP local, importa el CSV de prueba por #file,
compra a mercado desde el dock y toma una captura del grafico con la posicion
abierta para verificar visualmente que setTradingConfig no rompe el pintado
(etiqueta de posicion, botones de linea y flechas son canvas de la libreria).

Uso:
    cd klinario-replay && npm run build
    python3 tests/e2e/paso1-chart-probe.py [csv] [puerto]

Sale 0 si la sonda corrio y abrio posicion; 1 en caso contrario. JSON final.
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
PUERTO = int(sys.argv[2]) if len(sys.argv) > 2 else 8737
CAPTURA = RAIZ / ".tmp-datos" / "paso1-chart.png"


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

            # Compra a mercado desde el dock con lote minimo (sin SL/TP:
            # la posicion queda abierta y su etiqueta debe pintarse).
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

            # El modal de acceso puede tapar el grafico: cerrarlo con
            # «Ahora no» para que la captura muestre la etiqueta nativa.
            page.evaluate(
                """() => {
                  const btns = [...document.querySelectorAll('button')];
                  const ahora = btns.find((b) => /Ahora no|Not now/i.test(b.textContent || ''));
                  if (ahora) ahora.click();
                  return !!ahora;
                }"""
            )
            page.wait_for_timeout(1000)

            estado = page.evaluate(
                """() => ({
                  badge: document.getElementById('opsBadge')?.textContent ?? null,
                  canvases: document.querySelectorAll('#tcw-chart-container canvas, canvas').length,
                  textoCompra: /Comprar|Buy/i.test(document.body.innerText),
                })"""
            )
            resultado["estado_tras_compra"] = estado

            CAPTURA.parent.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(CAPTURA))
            resultado["captura"] = str(CAPTURA)

            # Abrir el diario: la posicion abierta debe listar su P&L flotante.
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
            browser.close()
    finally:
        httpd.shutdown()

    resultado["erroresConsola"] = errores[:5]
    print(json.dumps(resultado, ensure_ascii=False, indent=1))
    return 0 if resultado.get("posicion_abierta") else 1


if __name__ == "__main__":
    raise SystemExit(main())

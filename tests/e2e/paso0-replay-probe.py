#!/usr/bin/env python3
"""Paso 0: sonda de replay real con Playwright (Python, ya instalado).

Sirve klinario-replay/dist por HTTP local, importa el CSV de prueba por #file,
entra al gráfico, abre el replay desde el botón de la cabecera (#btnReplay),
compra a mercado desde el dock con un SL cercano y avanza el replay. Si el
chart alimenta `setMarkPrice` al PaperExecutionAdapter durante el replay,
el SL se dispara solo y el diario registra la operación cerrada (reason
stopLoss). Si no se dispara, queda documentado el hueco para el Paso 1
(alimentar el adapter desde el handler `replayStep`).

Uso:
    cd klinario-replay && npm run build
    python3 tests/e2e/paso0-replay-probe.py [csv] [puerto]

Sale con código 0 si la sonda se ejecutó (haya o no disparo; el JSON lo
dice), 1 si la sonda misma no pudo correr. Imprime resumen JSON.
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
PUERTO = int(sys.argv[2]) if len(sys.argv) > 2 else 8736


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

            # Abrir replay desde el dock (misma ruta: chart.replayDesdeVisible).
            # El botón de cabecera #btnReplay no es visible en este viewport.
            page.evaluate("() => document.querySelector('[data-dock=\"replay\"]')?.click()")
            page.wait_for_timeout(1500)
            en_replay = page.evaluate(
                "() => /Replay mode/i.test(document.body.innerText)"
            )
            resultado["replay_activo_tras_click"] = en_replay

            # Comprar desde el dock con SL cercano (1.0990): el CSV de prueba
            # oscila ~1.0996-1.1002, así que el SL está a ~6-12 pips y se toca
            # pronto si el motor recibe el precio del replay.
            compra = page.evaluate(
                """() => {
                  const tradeBtn = document.querySelector('[data-dock="trade"]');
                  if (tradeBtn) tradeBtn.click();
                  const sl = document.getElementById('dpSl');
                  const lots = document.getElementById('dpLots');
                  const buyBtn = document.getElementById('dpBuy');
                  const submit = document.getElementById('dpSubmit');
                  if (sl) { sl.value = '1.0990'; sl.dispatchEvent(new Event('input', {bubbles:true})); sl.dispatchEvent(new Event('change', {bubbles:true})); }
                  if (lots) { lots.value = '0.01'; lots.dispatchEvent(new Event('input', {bubbles:true})); lots.dispatchEvent(new Event('change', {bubbles:true})); }
                  if (buyBtn) buyBtn.click();
                  return { hayTrade: !!tradeBtn, haySl: !!sl, hayBuy: !!buyBtn, haySubmit: !!submit };
                }"""
            )
            resultado["dock"] = compra
            page.wait_for_timeout(800)
            # dpSubmit confirma el lado elegido; si no hay side elegido, no envía.
            page.evaluate("() => document.getElementById('dpSubmit')?.click()")
            page.wait_for_timeout(800)

            # Avanzar el replay: click en Play/Pause de la barra del widget si existe.
            page.evaluate(
                """() => {
                  const btns = [...document.querySelectorAll('button')];
                  const play = btns.find((b) => /play|reproducir/i.test(b.getAttribute('aria-label') || b.title || b.textContent || ''));
                  if (play) play.click();
                  return !!play;
                }"""
            )
            page.wait_for_timeout(6000)

            estado = page.evaluate(
                """() => {
                  const txt = document.body.innerText;
                  return {
                    badge: document.getElementById('opsBadge')?.textContent ?? null,
                    badgeHidden: document.getElementById('opsBadge')?.hidden ?? null,
                    textoDiario: /stop|pérdida|perdida|SL/i.test(txt),
                  };
                }"""
            )
            # Abrir el diario para leer el reason registrado (tag de la operación).
            page.evaluate("""() => {
              const ops = document.getElementById('ops');
              const btn = [...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label')||'').toLowerCase().includes('diario') || /diario/i.test(b.textContent||''));
              const dockBtn = document.querySelector('[data-dock="diario"]');
              (dockBtn || btn)?.click();
            }""")
            page.wait_for_timeout(1500)
            diario = page.evaluate(
                """() => {
                  const lista = document.getElementById('tradeList');
                  const tags = [...document.querySelectorAll('#tradeList .tag')].map(e => e.textContent.trim());
                  return {
                    tags: tags.slice(0, 5),
                    texto: (lista?.innerText || '').slice(0, 500),
                  };
                }"""
            )
            resultado["diario"] = diario
            resultado["estado_tras_avanzar"] = estado
            resultado["sonda_corrio"] = True
            browser.close()
    finally:
        httpd.shutdown()

    resultado["erroresConsola"] = errores[:5]
    print(json.dumps(resultado, ensure_ascii=False, indent=1))
    return 0 if resultado["sonda_corrio"] else 1


if __name__ == "__main__":
    raise SystemExit(main())

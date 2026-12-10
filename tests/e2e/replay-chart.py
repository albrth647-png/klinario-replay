#!/usr/bin/env python3
"""T4-3/T4-4: integracion real chart/importador con Playwright (Python, ya instalado).

Sirve klinario-replay/dist por HTTP local, importa un CSV real por el input
#file de la app, navega a la vista del grafico y verifica el canvas real y la
barra de replay. No usa jsdom: el chart dibuja en canvas, solo un navegador
real lo ejercita.

Uso:
    cd klinario-replay && npm run build
    python3 tests/e2e/replay-chart.py [csv] [puerto]

Sale con codigo 1 si algo falla; imprime un resumen JSON.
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
PUERTO = int(sys.argv[2]) if len(sys.argv) > 2 else 8735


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
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            page.on("console", lambda m: errores.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: errores.append(str(e)))
            page.goto(url)
            page.wait_for_timeout(2500)

            # T4-4: importacion con parseo real por el input de la app.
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

            info = page.evaluate(
                """() => {
                  const cvs = [...document.querySelectorAll('canvas')];
                  const chartCanvas = cvs.find(
                    (c) => String(c.parentElement?.className).includes('tcw-chart-container'),
                  );
                  return {
                    symbol: document.getElementById('sym')?.textContent ?? null,
                    emptyHidden: document.getElementById('empty')?.hidden ?? null,
                    chartCanvas: chartCanvas ? [chartCanvas.width, chartCanvas.height] : null,
                    hasReplayBar: /Replay mode/i.test(document.body.innerText),
                    textHead: document.body.innerText.slice(0, 200),
                  };
                }"""
            )
            browser.close()
    finally:
        httpd.shutdown()

    ok = (
        info["symbol"] == "EURUSD"
        and info["emptyHidden"] is True
        and info["chartCanvas"] is not None
        and info["chartCanvas"][0] > 100
        and info["chartCanvas"][1] > 100
        and info["hasReplayBar"]
        and not errores
    )
    print(json.dumps({"ok": ok, **info, "erroresConsola": errores[:5]}, ensure_ascii=False, indent=1))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())

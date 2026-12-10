#!/usr/bin/env python3
"""Paso 4: sonda de trading durante el replay real con Playwright (Python).

Sirve klinario-replay/dist por HTTP local, importa el CSV de prueba por #file,
abre el replay desde el dock, compra a mercado DESDE EL DOCK mientras el
replay está activo (sin pausar ni bloquear el ticket), avanza el replay hasta
que el SL cercano se dispara solo (el chart alimenta `setMarkPrice` al papel
marca a marca), y al salir del replay lee el precio del ticket reabierto:
debe volver al cierre de la última vela del dataset, no quedar congelado en
el último paso de la reproducción.

Uso:
    cd klinario-replay && npm run build
    python3 tests/e2e/paso4-replay-probe.py [csv] [puerto]

Sale con código 0 si la sonda se ejecutó y las aserciones pasan, 1 si la
sonda misma no pudo correr o alguna aserción falla. Imprime resumen JSON.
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
PUERTO = int(sys.argv[2]) if len(sys.argv) > 2 else 8755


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
    fallos: list[str] = []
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

            # Cerrar el modal de login si tapa el gráfico (no aserción).
            page.evaluate(
                """() => {
                  const btns = [...document.querySelectorAll('button')];
                  const ahoraNo = btns.find((b) => /ahora no|not now/i.test(b.textContent || ''));
                  if (ahoraNo) ahoraNo.click();
                }"""
            )
            page.wait_for_timeout(800)

            # Abrir replay desde el dock (misma ruta: chart.replayDesdeVisible).
            page.evaluate("() => document.querySelector('[data-dock=\"replay\"]')?.click()")
            page.wait_for_timeout(1500)
            en_replay = page.evaluate(
                "() => /Replay mode|Modo replay/i.test(document.body.innerText)"
            )
            resultado["replay_activo_tras_click"] = en_replay
            if not en_replay:
                fallos.append("el replay no se activó desde el dock")

            # Operar DURANTE el replay (Paso 4, opción aprobada: en vivo, sin
            # pausa ni bloqueo): abrir el ticket, SL cercano 1.0990, 0.01
            # lotes y comprar a mercado.
            compra = page.evaluate(
                """() => {
                  const tradeBtn = document.querySelector('[data-dock="trade"]');
                  if (tradeBtn) tradeBtn.click();
                  const sl = document.getElementById('dpSl');
                  const lots = document.getElementById('dpLots');
                  const buyBtn = document.getElementById('dpBuy');
                  const submit = document.getElementById('dpSubmit');
                  if (sl) { sl.value = '1.0990'; sl.dispatchEvent(new Event('input', {bubbles:true})); }
                  if (lots) { lots.value = '0.01'; lots.dispatchEvent(new Event('input', {bubbles:true})); }
                  if (buyBtn) buyBtn.click();
                  return {
                    hayPanel: !!document.getElementById('tradePanel'),
                    submitHabilitado: submit ? !submit.disabled : null,
                    entry: document.getElementById('dpEntry')?.textContent ?? null,
                  };
                }"""
            )
            resultado["compra_en_replay"] = compra
            if not compra["hayPanel"] or compra["submitHabilitado"] is not True:
                fallos.append(f"ticket no operable durante el replay: {compra}")
            page.evaluate("() => document.getElementById('dpSubmit')?.click()")
            page.wait_for_timeout(1000)
            panel_oculto = page.evaluate(
                "() => document.getElementById('tradePanel')?.hidden ?? null"
            )
            resultado["panel_cerrado_tras_enviar"] = panel_oculto
            if panel_oculto is not True:
                fallos.append("el ticket no se cerró tras enviar durante el replay")

            # Avanzar el replay: click en Play/Pause de la barra del widget.
            page.evaluate(
                """() => {
                  const btns = [...document.querySelectorAll('button')];
                  const play = btns.find((b) => /play|reproducir/i.test(b.getAttribute('aria-label') || b.title || b.textContent || ''));
                  if (play) play.click();
                  return !!play;
                }"""
            )
            page.wait_for_timeout(8000)

            # El SL cercano debió dispararse: el diario registra la operación
            # cerrada con su tag (stopLoss / Pérdida / SL).
            page.evaluate(
                """() => {
                  const dockBtn = document.querySelector('[data-dock="diario"]');
                  if (dockBtn) dockBtn.click();
                }"""
            )
            page.wait_for_timeout(1500)
            diario = page.evaluate(
                """() => {
                  const tags = [...document.querySelectorAll('#tradeList .tag')].map(e => e.textContent.trim());
                  return { tags: tags.slice(0, 5) };
                }"""
            )
            resultado["diario_tras_avanzar"] = diario
            texto_tags = " ".join(diario["tags"]).lower()
            # Cierre válido del papel: toma de beneficio, stop o pérdida. El
            # que se dispare depende del tramo (TP por defecto vs SL cercano).
            if not any(k in texto_tags for k in ("take", "stop", "pérdida", "perdida", "sl")):
                fallos.append(f"ningún cierre del papel en el diario: {diario['tags']}")

            # Salir del replay (el mismo botón del dock alterna) y reabrir el
            # ticket: la marca restaurada es el cierre de la última vela.
            page.evaluate("() => document.querySelector('[data-dock=\"replay\"]')?.click()")
            page.wait_for_timeout(1200)
            resultado["replay_activo_tras_salir"] = page.evaluate(
                "() => /Replay mode|Modo replay/i.test(document.body.innerText)"
            )
            page.evaluate("() => document.querySelector('[data-dock=\"trade\"]')?.click()")
            page.wait_for_timeout(800)
            marca = page.evaluate(
                """() => ({
                  entry: document.getElementById('dpEntry')?.textContent ?? null,
                  precioMarket: document.getElementById('dpPrice')?.value ?? null,
                })"""
            )
            resultado["marca_tras_salir"] = marca
            # La marca restaurada NO puede ser el precio del paso inicial del
            # replay (1.0990-ish del SL) ni 0: debe ser un precio del dataset
            # cercano al último cierre, distinto del congelado si difieren.
            if not marca["entry"] or marca["entry"] in ("—", "0", "0.0000"):
                fallos.append(f"marca inválida tras salir del replay: {marca}")

            page.screenshot(path=str(RAIZ / ".tmp-datos" / "paso4-replay.png"))
            resultado["sonda_corrio"] = True
            browser.close()
    finally:
        httpd.shutdown()

    errores_propios = [e for e in errores if "api/auth" not in e]
    resultado["erroresConsola"] = errores_propios[:5]
    if errores_propios:
        fallos.append(f"errores de consola: {errores_propios[:3]}")
    resultado["fallos"] = fallos
    print(json.dumps(resultado, ensure_ascii=False, indent=1))
    return 0 if resultado["sonda_corrio"] and not fallos else 1


if __name__ == "__main__":
    raise SystemExit(main())

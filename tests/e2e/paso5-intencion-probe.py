#!/usr/bin/env python3
"""Paso 5: sonda de diario con intención real con Playwright (Python).

Sirve klinario-replay/dist por HTTP local, importa el CSV de prueba por #file
y prueba VARIANTES contra errores (regla de oro):

  A) Con intención: ticket del dock con setup/invalidación/nota a mercado
     y TP a 1 tick, abierto DURANTE el replay (Paso 4); al avanzar el replay
     el papel cierra solo por takeProfit. El diario debe guardar la
     operación cerrada con su línea de intención y verse la tarjeta nueva
     de R total junto a R medio.
  B) Sin intención: otra operación igual sin escribir nada en los campos
     nuevos (el replay sigue activo). Debe guardarse sin línea de intención
     (no bloquea operar ni arrastra la de A).
  C) Recarga de página con la misma sesión: lo guardado en IndexedDB local
     debe seguir ahí (todo local, sin red).

Sale con código 0 si la sonda corrió y las aserciones pasan, 1 si no.
Imprime resumen JSON. 0 errores de consola exigidos (fuera /api/auth).

Uso:
    cd klinario-replay && npm run build
    python3 tests/e2e/paso5-intencion-probe.py [csv] [puerto]
"""
import json
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parents[2]
DIST = RAIZ / "dist"
CSV = Path(sys.argv[1]) if len(sys.argv) > 1 else RAIZ / ".tmp-datos" / "EURUSD_M1.csv"
PUERTO = int(sys.argv[2]) if len(sys.argv) > 2 else 8757
SETUP = "Ruptura con retest Paso5"
INVALIDACION = "Cierre bajo el mínimo Paso5"
NOTA = "Sin FOMO Paso5"


def servir() -> ThreadingHTTPServer:
    handler = partial(SimpleHTTPRequestHandler, directory=str(DIST))
    httpd = ThreadingHTTPServer(("127.0.0.1", PUERTO), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def abrir_ticket_con(page, con_intencion: bool) -> dict:
    return page.evaluate(
        """(conIntencion) => {
          const tradeBtn = document.querySelector('[data-dock="trade"]');
          if (tradeBtn) tradeBtn.click();
          const lots = document.getElementById('dpLots');
          const buyBtn = document.getElementById('dpBuy');
          const submit = document.getElementById('dpSubmit');
          if (lots) { lots.value = '0.01'; lots.dispatchEvent(new Event('input', {bubbles:true})); }
          if (buyBtn) buyBtn.click();
          // TP a 1 tick sobre la marca: al avanzar el replay el papel cierra
          // solo por takeProfit (la etiqueta de posición es canvas: no hay
          // botón DOM de cierre manual fiable para la sonda).
          const entry = Number((document.getElementById('dpEntry')?.textContent || '').replace(',', '.'));
          const tp = document.getElementById('dpTp');
          if (tp && entry > 0) {
            tp.value = (entry + 0.0001).toFixed(4);
            tp.dispatchEvent(new Event('input', {bubbles:true}));
          }
          const set = (id, v) => {
            const el = document.getElementById(id);
            if (el) { el.value = v; el.dispatchEvent(new Event('input', {bubbles:true})); }
          };
          if (conIntencion) {
            set('dpSetup', 'Ruptura con retest Paso5');
            set('dpInvalidacion', 'Cierre bajo el mínimo Paso5');
            set('dpNota', 'Sin FOMO Paso5');
          }
          return {
            haySetup: !!document.getElementById('dpSetup'),
            hayInvalidacion: !!document.getElementById('dpInvalidacion'),
            hayNota: !!document.getElementById('dpNota'),
            submitHabilitado: submit ? !submit.disabled : null,
            entry: document.getElementById('dpEntry')?.textContent ?? null,
          };
        }""",
        con_intencion,
    )


def leer_diario(page) -> dict:
    return page.evaluate(
        """() => {
          const stats = [...document.querySelectorAll('#stats > div')];
          const cards = {};
          for (const c of stats) {
            const label = c.querySelector('span')?.textContent?.trim() ?? '';
            const value = c.querySelector('strong')?.textContent?.trim() ?? '';
            if (label) cards[label] = value;
          }
          const trades = [...document.querySelectorAll('#tradeList .trade')].map((a) => ({
            tag: a.querySelector('.tag')?.textContent?.trim() ?? '',
            intent: a.querySelector('.intent')?.textContent?.trim() ?? '',
          }));
          return { cards, trades };
        }"""
    )


def abrir_diario(page) -> dict:
    page.evaluate("() => document.querySelector('[data-dock=\"diario\"]')?.click()")
    page.wait_for_timeout(1200)
    return leer_diario(page)


def cerradas(diario: dict) -> list:
    return [t for t in diario["trades"] if t["tag"].lower() not in ("abierta", "open")]


def enviar_y_esperar_cierre(page, min_cerradas: int, timeout_s: int = 40) -> dict:
    """Envía la orden del ticket y, con el replay avanzando, espera a que el
    papel cierre por TP y el diario lo registre. Devuelve el diario leído."""
    page.evaluate("() => document.getElementById('dpSubmit')?.click()")
    page.wait_for_timeout(1200)
    # Replay activo (si no lo está, activarlo desde el dock, Paso 4).
    en_replay = page.evaluate("() => /Replay mode|Modo replay/i.test(document.body.innerText)")
    if not en_replay:
        page.evaluate("() => document.querySelector('[data-dock=\"replay\"]')?.click()")
        page.wait_for_timeout(1500)
    # Play solo si la barra del replay lo pide (si ya reproduce, el botón es Pause).
    page.evaluate(
        """() => {
          const btns = [...document.querySelectorAll('button')];
          const play = btns.find((b) => {
            const l = (b.getAttribute('aria-label') || b.title || b.textContent || '').toLowerCase();
            return /(^|\\b)play(\\b|$)|reproducir/i.test(l) && !/pause|pausa/i.test(l);
          });
          if (play) play.click();
        }"""
    )
    fin = time.time() + timeout_s
    diario = leer_diario(page)
    while time.time() < fin:
        diario = abrir_diario(page)
        if len(cerradas(diario)) >= min_cerradas:
            return diario
        page.evaluate("() => document.getElementById('opsClose')?.click()")
        page.wait_for_timeout(800)
    return diario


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
            ctx = browser.new_context(viewport={"width": 1280, "height": 800})
            page = ctx.new_page()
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
            page.evaluate(
                """() => {
                  const btns = [...document.querySelectorAll('button')];
                  const ahoraNo = btns.find((b) => /ahora no|not now/i.test(b.textContent || ''));
                  if (ahoraNo) ahoraNo.click();
                }"""
            )
            page.wait_for_timeout(800)

            # Activar el replay ANTES de operar (flujo Paso 4).
            page.evaluate("() => document.querySelector('[data-dock=\"replay\"]')?.click()")
            page.wait_for_timeout(1500)
            en_replay = page.evaluate("() => /Replay mode|Modo replay/i.test(document.body.innerText)")
            resultado["replay_activo"] = en_replay
            if not en_replay:
                fallos.append("el replay no se activó desde el dock")

            # ── Variante A: con intención ────────────────────────────────
            ticket_a = abrir_ticket_con(page, True)
            resultado["ticket_con_intencion"] = ticket_a
            if not (ticket_a["haySetup"] and ticket_a["hayInvalidacion"] and ticket_a["hayNota"]):
                fallos.append(f"faltan campos de intención en el ticket: {ticket_a}")
            if ticket_a["submitHabilitado"] is not True:
                fallos.append(f"submit no habilitado con intención: {ticket_a}")
            diario_a = enviar_y_esperar_cierre(page, min_cerradas=1)
            resultado["diario_con_intencion"] = diario_a
            if len(cerradas(diario_a)) < 1:
                fallos.append(f"la operación con intención no cerró en el diario: {diario_a['trades']}")
            intents_a = [t["intent"] for t in diario_a["trades"] if t["intent"]]
            if not any(SETUP in i for i in intents_a):
                fallos.append(f"setup no llegó al diario: {diario_a['trades']}")
            if not any(INVALIDACION in i for i in intents_a):
                fallos.append(f"invalidación no llegó al diario: {diario_a['trades']}")
            if not any(NOTA in i for i in intents_a):
                fallos.append(f"nota no llegó al diario: {diario_a['trades']}")
            cards_a = diario_a["cards"]
            # El navegador headless va en inglés: «Total R»/«Avg R».
            if "R total" not in cards_a and "Total R" not in cards_a:
                fallos.append(f"falta tarjeta R total: {list(cards_a)}")
            if "R medio" not in cards_a and "Avg R" not in cards_a:
                fallos.append(f"falta tarjeta R medio: {list(cards_a)}")
            page.screenshot(path=str(RAIZ / ".tmp-datos" / "paso5-diario-intencion.png"))

            # ── Variante B: sin intención (no debe arrastrar la de A) ────
            page.evaluate("() => document.getElementById('opsClose')?.click()")
            page.wait_for_timeout(600)
            ticket_b = abrir_ticket_con(page, False)
            resultado["ticket_sin_intencion"] = ticket_b
            if ticket_b["submitHabilitado"] is not True:
                fallos.append(f"submit bloqueado sin intención: {ticket_b}")
            diario_b = enviar_y_esperar_cierre(page, min_cerradas=2)
            resultado["diario_sin_intencion"] = diario_b
            total_cerradas = len(cerradas(diario_b))
            con_intent = [t for t in diario_b["trades"] if t["intent"]]
            if total_cerradas < 2:
                fallos.append(f"esperaba >=2 operaciones cerradas, hay {total_cerradas}: {diario_b['trades']}")
            if len(con_intent) != 1:
                fallos.append(f"la operación sin intención no debe llevar intención: {diario_b['trades']}")
            page.screenshot(path=str(RAIZ / ".tmp-datos" / "paso5-diario-sin-intencion.png"))

            # ── Variante C: recarga → IndexedDB local lo conserva ────────
            page.reload()
            page.wait_for_timeout(2500)
            page.evaluate(
                """() => {
                  const btns = [...document.querySelectorAll('button')];
                  const ahoraNo = btns.find((b) => /ahora no|not now/i.test(b.textContent || ''));
                  if (ahoraNo) ahoraNo.click();
                }"""
            )
            page.wait_for_timeout(800)
            diario_c = abrir_diario(page)
            resultado["diario_tras_recarga"] = diario_c
            intents_c = [t["intent"] for t in diario_c["trades"] if t["intent"]]
            if not any(SETUP in i for i in intents_c):
                fallos.append(f"la intención no sobrevivió a la recarga (local): {diario_c['trades']}")
            if "R total" not in diario_c["cards"] and "Total R" not in diario_c["cards"]:
                fallos.append(f"tarjeta R total ausente tras recarga: {list(diario_c['cards'])}")
            page.screenshot(path=str(RAIZ / ".tmp-datos" / "paso5-diario-recarga.png"))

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

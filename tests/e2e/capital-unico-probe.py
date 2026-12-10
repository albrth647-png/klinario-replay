#!/usr/bin/env python3
"""Sonda del fix de capital único / margen (Paso 3 corregido).

Sirve klinario-replay/dist por HTTP local, importa un XAUUSD_M1.csv
sintético (~2650) por #file y prueba contra el build real:

  A) Con capital $1.000 y riesgo 1% con SL 20 ticks, el lote que pide el
     riesgo (50 uds) no cabe: el ticket debe topoarlo a lo que deja el
     margen libre (~37 uds) y AVISAR en español («Lote ajustado por
     margen libre») ANTES de enviar. Al Comprar, la orden DEBE entrar
     (sin «Not enough free margin»).
  B) Subir el capital en el propio ticket (change) debe reflejarse en
     caliente en la cuenta simulada mostrada y en el diario, sin
     recargar el activo: el diario muestra el mismo número.
  C) Con capital ínfimo ($10), ni el mínimo cabe: el botón Comprar debe
     quedar deshabilitado con el aviso «Sin margen suficiente… Sube el
     capital.» visible ANTES de enviar (sin rechazo del papel).

Sale con código 0 si la sonda corrió y las aserciones pasan, 1 si no.
Imprime resumen JSON. 0 errores de consola exigidos (fuera /api/auth).
La sonda no se commitea.

Uso:
    cd klinario-replay && npm run build
    python3 tests/e2e/capital-unico-probe.py [puerto]
"""
import json
import random
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parents[2]
DIST = RAIZ / "dist"
CSV = RAIZ / ".tmp-datos" / "XAUUSD_M1.csv"
PUERTO = int(sys.argv[1]) if len(sys.argv) > 1 else 8761


def generar_csv() -> None:
    """XAUUSD sintético alrededor de 2650 (1500 velas M1)."""
    if CSV.exists():
        return
    CSV.parent.mkdir(parents=True, exist_ok=True)
    rng = random.Random(42)
    precio = 2650.0
    lineas = ["Date,Open,High,Low,Close,Volume"]
    import datetime as dt

    t = dt.datetime(2026, 1, 1, 0, 0)
    for i in range(1500):
        o = precio
        drift = rng.uniform(-1.5, 1.6)
        c = o + drift
        h = max(o, c) + rng.uniform(0, 0.8)
        low = min(o, c) - rng.uniform(0, 0.8)
        lineas.append(
            f"{t.strftime('%Y-%m-%d %H:%M:%S')},{o:.2f},{h:.2f},{low:.2f},{c:.2f},{100+i % 50}"
        )
        precio = c
        t += dt.timedelta(minutes=1)
    CSV.write_text("\r\n".join(lineas) + "\r\n")


def servir():
    handler = partial(SimpleHTTPRequestHandler, directory=str(DIST))
    httpd = ThreadingHTTPServer(("127.0.0.1", PUERTO), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def ticket_stats(page) -> dict:
    return page.evaluate(
        """() => ({
          capital: document.getElementById('dpCapital')?.value ?? null,
          lots: document.getElementById('dpLots')?.value ?? null,
          lotInfo: document.getElementById('dpLotInfo')?.textContent?.trim() ?? null,
          lotInfoVisible: !!document.getElementById('dpLotInfo') && !document.getElementById('dpLotInfo').hidden,
          submitDisabled: document.getElementById('dpSubmit')?.disabled ?? null,
          submitText: document.getElementById('dpSubmit')?.textContent?.trim() ?? null,
          error: document.getElementById('dpError')?.textContent?.trim() ?? null,
          errorOn: document.getElementById('dpError')?.classList.contains('on') ?? null,
          entry: document.getElementById('dpEntry')?.textContent?.trim() ?? null,
          accBalance: document.getElementById('dpAccBalance')?.textContent?.trim() ?? null,
          accFree: document.getElementById('dpAccFree')?.textContent?.trim() ?? null,
        })"""
    )


def abrir_ticket(page) -> dict:
    page.evaluate("() => document.querySelector('[data-dock=\"trade\"]')?.click()")
    page.wait_for_timeout(1200)
    return ticket_stats(page)


def fijar_capital_ticket(page, valor: str) -> None:
    """Escribe el capital y dispara 'change' (así escucha el listener)."""
    page.evaluate(
        """(v) => {
          const el = document.getElementById('dpCapital');
          if (el) { el.focus(); el.value = v; el.dispatchEvent(new Event('change', {bubbles:true})); }
        }""",
        valor,
    )
    page.wait_for_timeout(1200)


def leer_diario_stats(page) -> dict:
    page.evaluate("() => document.querySelector('[data-dock=\"diario\"]')?.click()")
    page.wait_for_timeout(1200)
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
          }));
          return { cards, trades };
        }"""
    )


def main() -> int:
    if not (DIST / "index.html").exists():
        print("FALTA dist/: corre primero `npm run build`", file=sys.stderr)
        return 1
    generar_csv()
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

            # ── A: tope por margen con capital $1.000 ───────────────────
            ta = abrir_ticket(page)
            resultado["A_ticket_inicial"] = ta
            aviso = (ta["lotInfo"] or "")
            # El headless puede ir en inglés; el aviso puede venir en EN.
            es_aviso_margen = ("margen libre" in aviso.lower()) or ("free margin" in aviso.lower())
            if not es_aviso_margen:
                fallos.append(f"A: falta aviso de ajuste por margen en dpLotInfo: {ta}")
            try:
                lots_a = float(ta["lots"])
            except (TypeError, ValueError):
                lots_a = 0.0
                fallos.append(f"A: dpLots no numérico: {ta}")
            # 50 uds necesitan ~$1.325; topado debe quedar < 50 y > 0.
            if not (0 < lots_a < 50):
                fallos.append(f"A: lote no topado como se esperaba (0<lots<50): lots={lots_a} {ta}")
            if ta["submitDisabled"] is not False:
                fallos.append(f"A: Comprar debería estar habilitado tras el tope: {ta}")
            page.screenshot(path=str(RAIZ / ".tmp-datos" / "paso3-margen-xau.png"))

            # Comprar: debe entrar SIN rechazo de margen del papel.
            page.evaluate(
                """() => {
                  const buy = document.getElementById('dpBuy');
                  if (buy) buy.click();
                }"""
            )
            page.wait_for_timeout(600)
            page.evaluate("() => document.getElementById('dpSubmit')?.click()")
            page.wait_for_timeout(2000)
            tb = ticket_stats(page)
            resultado["A_tras_comprar"] = tb
            # OJO: tras entrar, el margen libre queda ~$0 y el ticket pinta
            # su bloqueo PREVENTIVO («the minimum needs… Raise the capital.»).
            # El rechazo del papel dice otra cosa: «the order needs…, the
            # account has…». Solo esa segunda firma es fallo.
            err_texto = (tb["error"] or "")
            if "the order needs" in err_texto or "the account has" in err_texto:
                fallos.append(f"A: el papel rechazó por margen pese al tope: {tb}")
            # Y la prueba dura: la posición quedó ABIERTA en el diario.
            diario_a = leer_diario_stats(page)
            resultado["A_diario_tras_comprar"] = diario_a
            abiertas_a = [t for t in diario_a["trades"] if t["tag"].lower() in ("abierta", "open")]
            if len(abiertas_a) < 1:
                fallos.append(f"A: no quedó ninguna posición abierta tras comprar: {diario_a['trades']}")
            page.evaluate("() => document.getElementById('opsClose')?.click()")
            page.wait_for_timeout(400)

            # ── B: subir capital en el ticket se sincroniza ─────────────
            # Reabrir el ticket (puede haberse cerrado al enviar).
            page.evaluate("() => document.querySelector('[data-dock=\"trade\"]')?.click()")
            page.wait_for_timeout(1000)
            fijar_capital_ticket(page, "5000")
            tcap = ticket_stats(page)
            resultado["B_ticket_capital5000"] = tcap
            bal = (tcap["accBalance"] or "").replace(",", "").replace("$", "").strip()
            # El saldo mostrado debe reflejar ~5000 (delta aplicado al papel).
            try:
                bal_num = float(bal)
            except ValueError:
                bal_num = -1.0
            if abs(bal_num - 5000) > 1.0:
                fallos.append(f"B: saldo de cuenta no refleja 5000 en caliente: {tcap}")
            if not ((tcap["capital"] or "").replace(".", "").replace(",", "").strip() in ("5000", "5000.0", "5000.00")):
                # No es fallo duro si el campo conserva el texto tecleado;
                # el dato duro es el saldo de cuenta + diario.
                resultado["B_capital_campo"] = tcap["capital"]

            diario_b = leer_diario_stats(page)
            resultado["B_diario"] = diario_b
            cards = diario_b["cards"]
            # Tarjeta de capital del diario: «Capital» (ES) / «Capital» (EN).
            valor_capital = None
            for k, v in cards.items():
                if k.lower().startswith("capital"):
                    valor_capital = v
                    break
            if valor_capital is None:
                fallos.append(f"B: falta tarjeta Capital en el diario: {list(cards)}")
            else:
                num = valor_capital.replace(",", "").replace("$", "").replace("USD", "").strip()
                try:
                    num_cap = float(num)
                except ValueError:
                    num_cap = -1.0
                if abs(num_cap - 5000) > 1.0:
                    fallos.append(f"B: el diario no muestra 5000: {valor_capital} {cards}")
            page.screenshot(path=str(RAIZ / ".tmp-datos" / "paso3-capital-sincronizado.png"))

            # ── C: capital ínfimo → bloqueo ANTES de enviar ─────────────
            page.evaluate("() => document.getElementById('opsClose')?.click()")
            page.wait_for_timeout(400)
            page.evaluate("() => document.querySelector('[data-dock=\"trade\"]')?.click()")
            page.wait_for_timeout(1000)
            fijar_capital_ticket(page, "10")
            tc = ticket_stats(page)
            resultado["C_ticket_capital10"] = tc
            aviso_c = (tc["lotInfo"] or "").lower()
            es_bloqueo = ("sin margen" in aviso_c) or ("not enough free margin" in aviso_c) or ("sube el capital" in aviso_c) or ("raise the capital" in aviso_c)
            if not es_bloqueo:
                fallos.append(f"C: falta aviso de bloqueo sin margen con $10: {tc}")
            if tc["submitDisabled"] is not True:
                fallos.append(f"C: Comprar debería estar deshabilitado sin margen: {tc}")
            page.screenshot(path=str(RAIZ / ".tmp-datos" / "paso3-sin-margen.png"))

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

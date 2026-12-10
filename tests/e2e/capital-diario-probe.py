#!/usr/bin/env python3
"""Sonda del flujo reportado por el usuario contra el servidor DEV.

Sirve `npm run dev` (Vite, código fuente vivo — sin dist/ ni service
worker) y reproduce EXACTAMENTE su flujo:

  1. Importar XAUUSD_M1.csv (~2650) por #file.
  2. Abrir el DIARIO desde la barra flotante y pulsar el chip de
     capital $10.000 (data-capital="10000") — NO tocar el ticket.
  3. Cerrar el diario y abrir Operar desde la barra flotante.
  4. Leer el ticket: el campo Capital debe mostrar 10000, la cuenta
     simulada debe mostrar saldo ~$10.000 y margen libre ~$10.000.
  5. Comprar: la orden debe ENTRAR (posición abierta en el diario)
     sin la firma del papel «the order needs…, the account has…».

Si el ticket muestra 1000 o el papel rechaza con «account has 1000»,
hay un cable roto entre el chip del diario y el papel en runtime dev.

Uso:
    cd klinario-replay
    npm run dev -- --port 5173   (en otra terminal)
    python3 tests/e2e/capital-diario-probe.py [puerto]

La sonda no se commitea.
"""
import json
import sys
import time

from playwright.sync_api import sync_playwright

PUERTO = int(sys.argv[1]) if len(sys.argv) > 1 else 5173
URL = f"http://127.0.0.1:{PUERTO}/"
CSV = "klinario-replay/.tmp-datos/XAUUSD_M1.csv"
import os

CSV = os.path.join(os.path.dirname(__file__), "..", "..", ".tmp-datos", "XAUUSD_M1.csv")


def ticket(page):
    return page.evaluate(
        """() => ({
          capital: document.getElementById('dpCapital')?.value ?? null,
          lots: document.getElementById('dpLots')?.value ?? null,
          lotInfo: document.getElementById('dpLotInfo')?.textContent?.trim() ?? null,
          submitDisabled: document.getElementById('dpSubmit')?.disabled ?? null,
          error: document.getElementById('dpError')?.textContent?.trim() ?? null,
          accBalance: document.getElementById('dpAccBalance')?.textContent?.trim() ?? null,
          accFree: document.getElementById('dpAccFree')?.textContent?.trim() ?? null,
          entry: document.getElementById('dpEntry')?.textContent?.trim() ?? null,
        })"""
    )


def money(texto):
    if texto is None:
        return None
    limpio = texto.replace("$", "").replace(",", "").strip()
    try:
        return float(limpio)
    except ValueError:
        return None


def main() -> int:
    errores = []
    fallos = []
    resultado = {"sonda_corrio": False}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1280, "height": 800})
        page = ctx.new_page()
        page.on("console", lambda m: errores.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errores.append(str(e)))
        page.goto(URL)
        page.wait_for_timeout(3000)

        page.set_input_files("#file", CSV)
        page.wait_for_timeout(3500)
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

        # ── Abrir el diario y pulsar el chip $10.000 ──────────────────
        page.evaluate("() => document.querySelector('[data-dock=\"diario\"]')?.click()")
        page.wait_for_timeout(1500)
        chip = page.evaluate(
            """() => {
              const btn = document.querySelector('[data-capital="10000"]');
              if (!btn) return 'NO_EXISTE';
              const antes = btn.className;
              btn.click();
              return antes;
            }"""
        )
        resultado["chip10000_antes"] = chip
        if chip == "NO_EXISTE":
            fallos.append("no existe el chip data-capital=10000 en el diario")
        page.wait_for_timeout(1500)

        diario_tras_chip = page.evaluate(
            """() => {
              const chip = document.querySelector('[data-capital="10000"]');
              const stats = [...document.querySelectorAll('#stats > div')];
              const cards = {};
              for (const c of stats) {
                const label = c.querySelector('span')?.textContent?.trim() ?? '';
                const value = c.querySelector('strong')?.textContent?.trim() ?? '';
                if (label) cards[label] = value;
              }
              return {
                chipClase: chip?.className ?? null,
                cards,
              };
            }"""
        )
        resultado["diario_tras_chip"] = diario_tras_chip
        valor_cap = None
        for k, v in diario_tras_chip["cards"].items():
            if k.lower().startswith("capital"):
                valor_cap = money(v)
                break
        if valor_cap != 10000.0:
            fallos.append(f"el diario no muestra $10.000 tras el chip: {diario_tras_chip['cards']}")
        page.screenshot(path="klinario-replay/.tmp-datos/diario-chip-10000.png")

        # ── Cerrar diario y abrir Operar desde la barra flotante ──────
        page.evaluate("() => document.getElementById('opsClose')?.click()")
        page.wait_for_timeout(600)
        page.evaluate("() => document.querySelector('[data-dock=\"trade\"]')?.click()")
        page.wait_for_timeout(1500)
        t = ticket(page)
        resultado["ticket_tras_chip"] = t
        page.screenshot(path="klinario-replay/.tmp-datos/ticket-tras-chip.png")

        try:
            cap_ticket = float((t["capital"] or "").replace(",", ""))
        except ValueError:
            cap_ticket = None
        if cap_ticket != 10000.0:
            fallos.append(f"el ticket NO muestra el capital del diario (10000): {t}")
        saldo = money(t["accBalance"])
        if saldo is None or abs(saldo - 10000.0) > 1.0:
            fallos.append(f"la cuenta simulada del ticket no muestra ~$10.000: {t['accBalance']}")
        libre = money(t["accFree"])
        if libre is None or libre < 9000:
            fallos.append(f"el margen libre del ticket no refleja $10.000: {t['accFree']}")

        # ── Comprar: debe entrar sin rechazo del papel ─────────────────
        if t["submitDisabled"] is True:
            fallos.append(f"Comprar deshabilitado pese a capital $10.000: {t}")
        page.evaluate("() => document.getElementById('dpBuy')?.click()")
        page.wait_for_timeout(500)
        page.evaluate("() => document.getElementById('dpSubmit')?.click()")
        page.wait_for_timeout(2000)
        tras = ticket(page)
        resultado["ticket_tras_comprar"] = tras
        err = tras["error"] or ""
        if "the order needs" in err or "the account has" in err:
            fallos.append(f"el papel rechazó por margen con capital $10.000 elegido: {tras}")

        # Prueba dura: posición abierta en el diario.
        page.evaluate("() => document.querySelector('[data-dock=\"diario\"]')?.click()")
        page.wait_for_timeout(1500)
        trades = page.evaluate(
            """() => [...document.querySelectorAll('#tradeList .trade')].map((a) => ({
              tag: a.querySelector('.tag')?.textContent?.trim() ?? '',
            }))"""
        )
        resultado["diario_trades"] = trades
        abiertas = [x for x in trades if x["tag"].lower() in ("abierta", "open")]
        if len(abiertas) < 1:
            fallos.append(f"no quedó posición abierta tras comprar con $10.000: {trades}")
        page.screenshot(path="klinario-replay/.tmp-datos/diario-tras-compra-chip.png")

        resultado["sonda_corrio"] = True
        browser.close()

    errores_propios = [e for e in errores if "api/auth" not in e]
    resultado["erroresConsola"] = errores_propios[:5]
    if errores_propios:
        fallos.append(f"errores de consola: {errores_propios[:3]}")
    resultado["fallos"] = fallos
    print(json.dumps(resultado, ensure_ascii=False, indent=1))
    return 0 if resultado["sonda_corrio"] and not fallos else 1


if __name__ == "__main__":
    raise SystemExit(main())

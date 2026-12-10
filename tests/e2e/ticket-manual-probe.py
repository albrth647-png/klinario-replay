#!/usr/bin/env python3
"""Sonda del reporte vigente contra NUESTRO servidor (dev o build).

Reproduce el flujo del usuario:
  1. Importar XAUUSD_M1.csv por #file.
  2. Abrir Operar: SL/TP deben nacer VACÍOS (nada de R:R fijo 1:2.00).
  3. Teclear lotaje alto (5.00): debe quedarse 5.00 (sin recorte por
     margen) y mostrar solo un AVISO si no cabe; Comprar habilitado.
  4. Enviar SIN SL/TP: debe entrar posición abierta en el diario.
  5. Poner SL/TP a mano (10 y 30 ticks): Riesgo/Beneficio/R:R deben
     reflejar 1:3, no 1:2 fijo.
  6. La X de cierre: dentro del panel, >=40px, clicable.

Uso:
    python3 tests/e2e/ticket-manual-probe.py [puerto]

La sonda no se commitea.
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

PUERTO = int(sys.argv[1]) if len(sys.argv) > 1 else 5173
URL = f"http://127.0.0.1:{PUERTO}/"
CSV = os.path.join(os.path.dirname(__file__), "..", "..", ".tmp-datos", "XAUUSD_M1.csv")
SALIDAS = os.path.join(os.path.dirname(__file__), "..", "..", ".tmp-datos")


def ticket(page):
    return page.evaluate(
        """() => ({
          capital: document.getElementById('dpCapital')?.value ?? null,
          lots: document.getElementById('dpLots')?.value ?? null,
          lotInfo: document.getElementById('dpLotInfo')?.textContent?.trim() ?? null,
          sl: document.getElementById('dpSl')?.value ?? null,
          tp: document.getElementById('dpTp')?.value ?? null,
          risk: document.getElementById('dpRiskOut')?.textContent?.trim() ?? null,
          reward: document.getElementById('dpRewardOut')?.textContent?.trim() ?? null,
          rr: document.getElementById('dpRr')?.textContent?.trim() ?? null,
          submitDisabled: document.getElementById('dpSubmit')?.disabled ?? null,
          error: document.getElementById('dpError')?.textContent?.trim() ?? null,
          entry: document.getElementById('dpEntry')?.textContent?.trim() ?? null,
        })"""
    )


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

        page.evaluate("() => document.querySelector('[data-dock=\"trade\"]')?.click()")
        page.wait_for_timeout(1500)
        t0 = ticket(page)
        resultado["ticket_al_abrir"] = t0
        page.screenshot(path=os.path.join(SALIDAS, "ticket-manual-abierto.png"))

        # ── 2. SL/TP vacíos al abrir (R:R sin fijar) ────────────────────
        if t0["sl"]:
            fallos.append(f"SL nació con valor impuesto ({t0['sl']!r}), debía nacer vacío")
        if t0["tp"]:
            fallos.append(f"TP nació con valor impuesto ({t0['tp']!r}), debía nacer vacío")
        if t0["rr"] and "2.00" in t0["rr"]:
            fallos.append(f"R:R fijo 1:2.00 al abrir sin SL/TP: {t0['rr']!r}")

        # ── 3. Lotaje alto tecleado: sin recorte, solo aviso ────────────
        page.evaluate(
            """() => {
              const el = document.getElementById('dpLots');
              el.value = '5';
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
            }"""
        )
        page.wait_for_timeout(800)
        t1 = ticket(page)
        resultado["ticket_lote5"] = t1
        try:
            lote_valor = float((t1["lots"] or "").replace(",", "."))
        except ValueError:
            lote_valor = None
        if lote_valor != 5.0:
            fallos.append(f"el lotaje 5 fue recortado/cambiado a {t1['lots']!r} (tope por margen vivo)")
        if t1["submitDisabled"] is True:
            fallos.append(f"Comprar deshabilitado por lotaje alto: {t1}")
        page.screenshot(path=os.path.join(SALIDAS, "ticket-manual-lote5.png"))

        # ── 4. Enviar SIN SL/TP: debe entrar posición abierta ───────────
        page.evaluate("() => document.getElementById('dpBuy')?.click()")
        page.wait_for_timeout(400)
        page.evaluate("() => document.getElementById('dpSubmit')?.click()")
        page.wait_for_timeout(2000)
        t2 = ticket(page)
        resultado["ticket_tras_enviar_sin_niveles"] = t2
        if t2["error"] and ("stop" in t2["error"].lower() or "niveles" in t2["error"].lower()):
            fallos.append(f"enviar sin SL/TP rechazado por niveles: {t2['error']!r}")
        page.evaluate("() => document.querySelector('[data-dock=\"diario\"]')?.click()")
        page.wait_for_timeout(1500)
        trades = page.evaluate(
            """() => [...document.querySelectorAll('#tradeList .trade')].map((a) => ({
              tag: a.querySelector('.tag')?.textContent?.trim() ?? '',
            }))"""
        )
        resultado["diario_tras_enviar_sin_niveles"] = trades
        abiertas = [x for x in trades if x["tag"].lower() in ("abierta", "open")]
        if len(abiertas) < 1:
            fallos.append(f"sin posición abierta tras enviar sin SL/TP: {trades}")
        page.screenshot(path=os.path.join(SALIDAS, "ticket-manual-sin-niveles.png"))

        # ── 5. SL/TP a mano (10/30 ticks): R:R debe ser ~1:3, no 1:2 ─────
        page.evaluate("() => document.getElementById('opsClose')?.click()")
        page.wait_for_timeout(600)
        page.evaluate("() => document.querySelector('[data-dock=\"trade\"]')?.click()")
        page.wait_for_timeout(1200)
        niveles = page.evaluate(
            """() => {
              const entryEl = document.getElementById('dpEntry');
              const m = (entryEl?.textContent || '').match(/[\\d.,]+/);
              const entry = m ? parseFloat(m[0].replace(',', '')) : NaN;
              const paso = 0.01; // XAUUSD tickSize en la ficha
              const sl = document.getElementById('dpSl');
              const tp = document.getElementById('dpTp');
              sl.value = String((entry - 10 * paso).toFixed(2));
              sl.dispatchEvent(new Event('input', { bubbles: true }));
              tp.value = String((entry + 30 * paso).toFixed(2));
              tp.dispatchEvent(new Event('input', { bubbles: true }));
              return { entry, sl: sl.value, tp: tp.value };
            }"""
        )
        page.wait_for_timeout(900)
        t3 = ticket(page)
        resultado["niveles_puestos"] = niveles
        resultado["ticket_con_niveles"] = t3
        rr = (t3["rr"] or "").replace(" ", "")
        if "3.00" not in rr:
            fallos.append(f"con SL a 10 y TP a 30 ticks el R:R debía ser ~1:3.00 y es {t3['rr']!r}")
        page.screenshot(path=os.path.join(SALIDAS, "ticket-manual-con-niveles.png"))

        # ── 6. La X: dentro del panel, grande y clicable ────────────────
        x = page.evaluate(
            """() => {
              const panel = document.querySelector('.trade-panel');
              const btn = document.getElementById('dpClose');
              if (!panel || !btn) return null;
              const p = panel.getBoundingClientRect();
              const b = btn.getBoundingClientRect();
              return {
                dentro: b.left >= p.left && b.right <= p.right + 0.5 && b.top >= p.top - 0.5,
                ancho: b.width, alto: b.height,
                panel: { left: p.left, right: p.right },
                boton: { left: b.left, right: b.right },
              };
            }"""
        )
        resultado["x_cierre"] = x
        if not x or not x["dentro"]:
            fallos.append(f"la X queda fuera/media oculta del panel: {x}")
        elif x["ancho"] < 40 or x["alto"] < 40:
            fallos.append(f"la X es pequeña para pulsar ({x['ancho']}x{x['alto']}): {x}")
        page.evaluate("() => document.getElementById('dpClose')?.click()")
        page.wait_for_timeout(700)
        visible = page.evaluate(
            "() => !document.querySelector('.trade-panel')?.hidden"
        )
        resultado["panel_visible_tras_x"] = visible
        if visible:
            fallos.append("pulsar la X no cerró el panel de operaciones")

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

#!/usr/bin/env python3
"""Paso 3: sonda runtime de la cuenta simulada en el dock (Playwright).

Sirve klinario-replay/dist por HTTP local, importa el CSV de prueba por #file,
abre el panel de operaciones y verifica la sección Cuenta: saldo visible (el
capital del diario, 1000 por defecto), equity y margen en reposo. Después pide
una orden a mercado de 100 lotes (10.000.000 unidades: jamás cabe en 1000 con
apalancamiento 100) y comprueba que el papel la rechaza y el panel muestra el
error sin cerrar. Toma captura con el panel abierto.

Uso:
    cd klinario-replay && npm run build
    python3 tests/e2e/paso3-cuenta-probe.py [csv] [puerto]

Sale 0 si la sección muestra saldo 1000, la orden enorme es rechazada con
error visible y no hay errores de consola propios.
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
PUERTO = int(sys.argv[2]) if len(sys.argv) > 2 else 8754
CAPTURA = RAIZ / ".tmp-datos" / "paso3-cuenta-vivo.png"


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
            # Altura pequeña a proposito: el panel debe caber sin scroll.
            page = browser.new_page(viewport={"width": 1280, "height": 640})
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

            # Abrir el panel y leer la sección Cuenta en reposo.
            cuenta_inicial = page.evaluate(
                """() => {
                  const tradeBtn = document.querySelector('[data-dock="trade"]');
                  if (tradeBtn) tradeBtn.click();
                  const txt = (id) => document.getElementById(id)?.textContent?.trim() ?? null;
                  return {
                    haySeccion: !!document.querySelector('.trade-account'),
                    saldo: txt('dpAccBalance'),
                    equity: txt('dpAccEquity'),
                    pnl: txt('dpAccPnl'),
                    margenUsado: txt('dpAccMargin'),
                    margenLibre: txt('dpAccFree'),
                    nivel: txt('dpAccLevel'),
                  };
                }"""
            )
            resultado["cuenta_reposo"] = cuenta_inicial
            page.wait_for_timeout(800)

            # Orden imposible: 100 lotes a mercado jamás cabe en el margen.
            rechazo = page.evaluate(
                """() => {
                  const lots = document.getElementById('dpLots');
                  if (lots) {
                    lots.value = '100';
                    lots.dispatchEvent(new Event('input', {bubbles:true}));
                  }
                  const submit = document.getElementById('dpSubmit');
                  return { submitHabilitado: submit ? !submit.disabled : false };
                }"""
            )
            resultado["orden_enorme"] = rechazo
            page.wait_for_timeout(500)

            page.evaluate("() => document.getElementById('dpSubmit')?.click()")
            page.wait_for_timeout(2000)

            estado = page.evaluate(
                """() => {
                  const panel = document.getElementById('tradePanel');
                  const r = panel?.getBoundingClientRect();
                  const dentro = r ? (r.top >= -1 && r.bottom <= window.innerHeight + 1) : false;
                  const submit = document.getElementById('dpSubmit')?.getBoundingClientRect();
                  const submitVisible = submit ? (submit.top >= 0 && submit.bottom <= window.innerHeight) : false;
                  const cuenta = document.querySelector('.trade-account')?.getBoundingClientRect();
                  const cuentaVisible = cuenta ? (cuenta.top >= 0 && cuenta.bottom <= window.innerHeight) : false;
                  return {
                    panelOculto: panel?.hidden ?? null,
                    error: document.getElementById('dpError')?.textContent || '',
                    saldo: document.getElementById('dpAccBalance')?.textContent?.trim() ?? null,
                    panelDentro: dentro,
                    submitVisible,
                    cuentaVisible,
                    necesitaScroll: panel ? panel.scrollHeight > panel.clientHeight + 1 : null,
                    scrollHeight: panel?.scrollHeight ?? null,
                    clientHeight: panel?.clientHeight ?? null,
                    exceso: panel ? panel.scrollHeight - panel.clientHeight : null,
                    panelTop: r?.top ?? null,
                    panelBottom: r?.bottom ?? null,
                    altoViewport: window.innerHeight,
                  };
                }"""
            )
            resultado["tras_rechazo"] = estado

            # Cerrar el modal de acceso si tapa la captura (el panel queda abierto).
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

            digitos = "".join(ch for ch in (cuenta_inicial.get("saldo") or "") if ch.isdigit())
            saldo_ok = digitos in ("1000", "100000")
            err = (estado.get("error") or "").lower()
            rechazada = estado.get("panelOculto") is False and bool(err)
            resultado["saldo_es_1000"] = saldo_ok
            resultado["orden_rechazada"] = bool(rechazada)
            resultado["todo_visible"] = bool(
                estado.get("panelDentro")
                and estado.get("submitVisible")
                and estado.get("cuentaVisible")
                and not estado.get("necesitaScroll")
            )
            resultado["sonda_corrio"] = True
            # Orden real que cabe: 0,10 lotes a mercado. Al aceptarse el
            # panel se cierra y la cuenta queda con margen usado (en vivo).
            orden_real = page.evaluate(
                """() => {
                  const lots = document.getElementById('dpLots');
                  if (lots) {
                    lots.value = '0.10';
                    lots.dispatchEvent(new Event('input', {bubbles:true}));
                  }
                  return true;
                }"""
            )
            page.wait_for_timeout(500)
            page.evaluate("() => document.getElementById('dpSubmit')?.click()")
            page.wait_for_timeout(2000)
            cuenta_viva = page.evaluate(
                """() => {
                  const txt = (id) => document.getElementById(id)?.textContent?.trim() ?? null;
                  return {
                    panelOculto: document.getElementById('tradePanel')?.hidden ?? null,
                    error: document.getElementById('dpError')?.textContent || '',
                    margenUsado: txt('dpAccMargin'),
                    nivel: txt('dpAccLevel'),
                  };
                }"""
            )
            resultado["tras_orden_real"] = cuenta_viva
            # Reabrir: la cuenta debe verse ya ocupada (evento en vivo).
            reapertura = page.evaluate(
                """() => {
                  const tradeBtn = document.querySelector('[data-dock="trade"]');
                  if (tradeBtn) tradeBtn.click();
                  const txt = (id) => document.getElementById(id)?.textContent?.trim() ?? null;
                  return {
                    margenUsado: txt('dpAccMargin'),
                    margenLibre: txt('dpAccFree'),
                    nivel: txt('dpAccLevel'),
                    pnl: txt('dpAccPnl'),
                  };
                }"""
            )
            resultado["cuenta_en_vivo"] = reapertura
            page.wait_for_timeout(800)
            browser.close()
    finally:
        httpd.shutdown()

    propios = [e for e in errores if "klinario-saas" not in e]
    resultado["erroresConsola"] = propios[:5]
    print(json.dumps(resultado, ensure_ascii=False, indent=1))
    return 0 if saldo_ok and rechazada and resultado.get("todo_visible") and not propios else 1


if __name__ == "__main__":
    raise SystemExit(main())

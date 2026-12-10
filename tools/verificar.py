#!/usr/bin/env python3
"""Suite E2E de Klinario Replay (fases 0-5 del refactor).

Genera sus propios CSV deterministas (no usa datos privados), los importa en la
app y comprueba las invariantes que ninguna fase puede romper:

  1. Conteo de velas en las 17 temporalidades.
  2. Máximo y mínimo global de la serie.
  3. P&L de una operación cerrada = (salida - entrada) * cantidad.
  4. Detección de formato, zona horaria y calidad (duplicados, huecos, inválidas).

Uso:
    python3 tools/verificar.py --url http://127.0.0.1:4187

Requiere Playwright de Python y la app servida (dist/).
"""

from __future__ import annotations

import argparse
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from playwright.sync_api import sync_playwright

TF_MINUTOS = {
    "1m": 1, "3m": 3, "5m": 5, "10m": 10, "15m": 15, "30m": 30, "45m": 45,
    "1h": 60, "2h": 120, "3h": 180, "4h": 240, "6h": 360, "8h": 480, "12h": 720,
}
VELAS = 40_320  # 28 días exactos de M1, divisible por todas las temporalidades intradía
# Símbolo con marcado: el nombre del archivo se convierte en símbolo, así que si
# un `innerHTML` lo interpola sin escapar, se inyecta una etiqueta real.
PAYLOAD = "KLINARIO <IMG SRC=X ONERROR=ALERT(1)>"
FALLOS: list[str] = []


def comprobar(nombre: str, real, esperado) -> None:
    if real == esperado:
        print(f"  ok   {nombre}: {real}")
    else:
        FALLOS.append(f"{nombre}: esperado {esperado}, obtenido {real}")
        print(f"  FALLO {nombre}: esperado {esperado}, obtenido {real}")


def serie(n: int) -> list[tuple[int, float, float, float, float, float]]:
    filas, previo = [], 1000.0
    for i in range(n):
        ts = 1704067200 + i * 60  # 2024-01-01 00:00 UTC (lunes)
        cierre = 1000 + (i % 240) * 0.25 + (i // 240) * 0.5
        apertura = previo
        alto = max(apertura, cierre) + 0.5
        bajo = min(apertura, cierre) - 0.5
        filas.append((ts, apertura, alto, bajo, cierre, float(100 + i % 7)))
        previo = cierre
    return filas


def escribir_principal(ruta: Path) -> None:
    with ruta.open("w", encoding="utf-8") as f:
        f.write("time,open,high,low,close,volume\n")
        for ts, o, h, l, c, v in serie(VELAS):
            fecha = datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            f.write(f"{fecha},{o:.2f},{h:.2f},{l:.2f},{c:.2f},{v:.0f}\n")


def escribir_mt5(ruta: Path) -> None:
    """Archivo estilo MT5 con un duplicado, un hueco y una vela inválida."""
    filas = serie(500)
    del filas[200]
    filas.insert(100, filas[100])
    filas[300] = (filas[300][0], filas[300][1], filas[300][3] - 1, filas[300][3], filas[300][4], filas[300][5])
    with ruta.open("w", encoding="utf-8") as f:
        f.write("<DATE>;<TIME>;<OPEN>;<HIGH>;<LOW>;<CLOSE>;<TICKVOL>\n")
        for ts, o, h, l, c, v in filas:
            fecha, hora = datetime.fromtimestamp(ts, timezone.utc).strftime("%Y.%m.%d %H:%M").split(" ")
            f.write(f"{fecha};{hora};{o:.2f};{h:.2f};{l:.2f};{c:.2f};{v:.0f}\n")


def escribir_offset(ruta: Path) -> None:
    """Fechas con offset explícito: 10:00+02:00 debe guardarse como 08:00 UTC."""
    with ruta.open("w", encoding="utf-8") as f:
        f.write("time,open,high,low,close,volume\n")
        for i in range(12):
            precio = 100 + i
            f.write(f"2024-01-01T{10 + i // 60:02d}:{i:02d}:00+02:00,{precio},{precio + 1},{precio - 1},{precio + 0.5},10\n")


def escribir_xss(ruta: Path) -> None:
    """CSV mínimo cuyo nombre de archivo lleva el payload de XSS."""
    with ruta.open("w", encoding="utf-8") as f:
        f.write("time,open,high,low,close,volume\n")
        for i in range(60):
            precio = 100 + i * 0.1
            f.write(f"2024-01-01T00:{i:02d}:00Z,{precio},{precio + 1},{precio - 1},{precio + 0.5},10\n")


def esperar(pg, js: str, timeout: float = 120.0, arg=None):
    fin = time.time() + timeout
    while time.time() < fin:
        try:
            valor = pg.evaluate(js, arg) if arg is not None else pg.evaluate(js)
            if valor:
                return valor
        except Exception:
            pass
        pg.wait_for_timeout(250)
    raise AssertionError("tiempo de espera agotado")


def importar(pg, ruta: Path, total: int) -> None:
    """Importa y espera a que la app cargue el activo en caliente (sin recarga)."""
    pg.set_input_files("#file", str(ruta))
    esperar(pg, "() => !!(window.__fxr && window.__fxr.store)")
    esperar(pg, f"async () => (await window.__fxr.store.listDatasets()).length >= {total}")
    # La importación guarda y después activa el dataset; no hay recarga de página.
    esperar(pg, "() => !!(window.__fxr && window.__fxr.chart && document.querySelector('#chart canvas'))")
    esperar(pg, f"async () => (await window.__fxr.store.listDatasets()).length >= {total}")
    pg.wait_for_timeout(700)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:4187")
    ap.add_argument("--dir", default="")
    args = ap.parse_args()

    print(f"Klinario Replay · suite E2E · {urlparse(args.url).netloc}")
    carpeta = Path(args.dir) if args.dir else Path(tempfile.mkdtemp(prefix="klinario-suite-"))
    carpeta.mkdir(parents=True, exist_ok=True)
    principal, mt5 = carpeta / "Klinario-Vol-Suite.csv", carpeta / "Klinario-Suite-MT5.csv"
    offset = carpeta / "Klinario-Suite-Offset.csv"
    escribir_principal(principal)
    escribir_mt5(mt5)
    escribir_offset(offset)

    with sync_playwright() as p:
        navegador = p.chromium.launch(args=["--no-sandbox"])
        ctx = navegador.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        pg = ctx.new_page()
        errores: list[str] = []
        pg.on("pageerror", lambda e: errores.append(str(e)))
        # Las violaciones de CSP no siempre llegan como `pageerror`: se recogen
        # con su propio evento, antes de cualquier script de la app.
        pg.add_init_script(
            "window.__csp = [];"
            "document.addEventListener('securitypolicyviolation', (e) => {"
            "  window.__csp.push(e.violatedDirective + ' ' + e.blockedURI);"
            "});"
        )
        # La API __fxr solo se publica con ?e2e=1 (nunca en producción normal).
        partes = urlparse(args.url)
        query = dict(parse_qsl(partes.query))
        query["e2e"] = "1"
        destino = urlunparse(partes._replace(query=urlencode(query)))
        pg.goto(destino)
        # La app arranca en el hero; el selector de archivos vive en la vista gráfico.
        pg.evaluate("() => { window.location.hash = '#grafico'; }")
        pg.wait_for_selector("#btnPick", state="visible")
        # El primer arranque registra el service worker y se recarga al tomar el
        # control; si se suelta el archivo en esa ventana, la importación se pierde.
        pg.wait_for_timeout(2000)
        importar(pg, principal, 1)

        print("\n1) Importación")
        comprobar("velas M1", pg.evaluate("() => window.__fxr.chart.getData().length"), VELAS)
        comprobar("símbolo", pg.evaluate("() => document.getElementById('sym').textContent").strip(), "KLINARIO VOL SUITE")

        print("\n2) Temporalidades")
        esperados = {tf: VELAS // m for tf, m in TF_MINUTOS.items()}
        esperados.update({"1d": 28, "1w": 4, "1M": 1})
        for tf, esperado in esperados.items():
            real = pg.evaluate("async tf => { await window.__fxr.widget.setTimeframe(tf); await new Promise(r => setTimeout(r, 250)); return window.__fxr.chart.getData().length; }", tf)
            comprobar(tf, real, esperado)
        pg.evaluate("async () => { await window.__fxr.widget.setTimeframe('1m'); }")

        print("\n3) Precios")
        datos = pg.evaluate("() => { const d = window.__fxr.chart.getData(); return { max: Math.max(...d.map(b => b.high)), min: Math.min(...d.map(b => b.low)) }; }")
        alto = max(h for _, _, h, _, _, _ in serie(VELAS))
        bajo = min(l for _, _, _, l, _, _ in serie(VELAS))
        comprobar("máximo global", round(datos["max"], 2), round(alto, 2))
        comprobar("mínimo global", round(datos["min"], 2), round(bajo, 2))

        print("\n4) Operación a coste cero")
        pg.click("#btnReplay")
        pg.wait_for_timeout(500)
        for _ in range(3):
            pg.click('button[data-act="stepForward"]')
            pg.wait_for_timeout(80)
        pg.evaluate("async () => { const c = window.__fxr.chart, s = c.getData(); c.placeOrderIntent({ side: 'buy', type: 'market', price: s.at(-1).close, quantity: 1 }); await new Promise(r => setTimeout(r, 400)); }")
        for _ in range(5):
            pg.click('button[data-act="stepForward"]')
            pg.wait_for_timeout(80)
        pg.evaluate("async () => { const c = window.__fxr.chart; c.closePositionIntent(c.getPositions()[0].id); await new Promise(r => setTimeout(r, 700)); }")
        trade = pg.evaluate("async () => (await window.__fxr.store.listTrades()).at(-1)")
        comprobar("P&L", round(trade["pnl"], 2), round((trade["exit"] - trade["entry"]) * trade["quantity"], 2))

        print("\n5) Reimportar y calidad")
        importar(pg, mt5, 2)
        metas = pg.evaluate("async () => (await window.__fxr.store.listDatasets()).map(d => ({ symbol: d.symbol, count: d.count, source: d.source, timezone: d.timezone, quality: d.quality }))")
        fila = next(d for d in metas if "MT5" in d["symbol"])
        comprobar("formato", fila["source"], "MT5")
        comprobar("zona", fila["timezone"], "sin zona (UTC asumido)")
        comprobar("velas", fila["count"], 499)
        comprobar("duplicados", fila["quality"]["duplicates"], 1)
        comprobar("huecos", fila["quality"]["gaps"], 1)
        comprobar("velas inválidas", fila["quality"]["invalid"], 1)

        print("\n6) Zona horaria con offset")
        importar(pg, offset, 3)
        filas = pg.evaluate("async () => (await window.__fxr.store.listDatasets()).map(d => ({ symbol: d.symbol, from: d.from, timezone: d.timezone, quality: d.quality }))")
        fila = next(d for d in filas if "OFFSET" in d["symbol"])
        comprobar("zona detectada", fila["timezone"], "UTC+02:00")
        comprobar("hora convertida", datetime.fromtimestamp(fila["from"] / 1000, timezone.utc).isoformat(), "2024-01-01T08:00:00+00:00")
        comprobar("velas válidas", fila["quality"]["invalid"], 0)

        print("\n7) Descarga de datos")
        pg.click("#btnLib")
        pg.wait_for_selector("#lib", state="visible")
        pg.click("#libDownload")
        pg.wait_for_selector("#download", state="visible")
        comprobar("diálogo de descarga", pg.is_visible("#download"), True)
        comprobar("fuentes disponibles", "Binance" in pg.inner_text("#dlSources") and "FXAbsolute" in pg.inner_text("#dlSources"), True)
        comprobar("aviso de licencia", bool(pg.inner_text("#dlLicense").strip()), True)
        comprobar("progreso oculto al abrir", pg.is_hidden("#dlProgress"), True)
        pg.click('[data-source="fxabsolute"]')
        pg.fill("#dlQuery", "eur")
        pg.click('#dlForm button[type="submit"]')
        pg.wait_for_timeout(400)
        comprobar("búsqueda de activos", "EURUSD" in pg.inner_text("#dlResults"), True)
        pg.click("#dlClose")
        pg.wait_for_timeout(300)

        print("\n8) Símbolo malicioso")
        malicioso = carpeta / f"{PAYLOAD}.csv"
        escribir_xss(malicioso)
        importar(pg, malicioso, 4)
        pg.click("#btnLib")
        pg.wait_for_selector("#lib", state="visible")
        comprobar("símbolo literal en la biblioteca", PAYLOAD in pg.inner_text("#libList"), True)
        comprobar(
            "biblioteca sin etiquetas inyectadas",
            pg.evaluate("() => document.querySelectorAll('#libList img').length"),
            0,
        )
        pg.evaluate(
            "payload => { const b = [...document.querySelectorAll('#libList .lib-main')]"
            ".find(x => x.textContent.includes(payload)); b.click(); }",
            PAYLOAD,
        )
        esperar(
            pg,
            "p => document.querySelector('#sym').textContent.trim() === p",
            arg=PAYLOAD,
        )
        esperar(pg, "() => !!(window.__fxr && window.__fxr.chart && document.querySelector('#chart canvas'))")
        comprobar("símbolo en la cabecera", pg.inner_text("#sym").strip(), PAYLOAD)
        comprobar(
            "sin etiquetas en la cabecera",
            pg.evaluate("() => document.querySelectorAll('img[onerror]').length"),
            0,
        )

        pg.click("#btnOps")
        pg.wait_for_selector("#ops", state="visible")
        pg.wait_for_timeout(400)
        comprobar("símbolo literal en el diario", PAYLOAD in pg.inner_text("#instrument"), True)
        comprobar(
            "diario sin etiquetas inyectadas",
            pg.evaluate("() => document.querySelectorAll('#instrument img, #stats img, #tradeList img').length"),
            0,
        )
        pg.click("#opsClose")

        pg.click("#btnMas")
        pg.click('#masMenu button[data-view="ajustes"]')
        pg.wait_for_selector("#view-ajustes", state="visible")
        pg.click("#btnOpenReferidos")
        pg.wait_for_selector("#referidos", state="visible")
        comprobar(
            "referidos sin etiquetas inyectadas",
            pg.evaluate("() => document.querySelectorAll('#referidos img').length"),
            0,
        )
        pg.click("#refCerrar")

        pg.keyboard.press("Control+k")
        pg.wait_for_timeout(400)
        comprobar("símbolo literal en el buscador", PAYLOAD in pg.inner_text("#cmdkList"), True)
        comprobar(
            "buscador sin etiquetas inyectadas",
            pg.evaluate("() => document.querySelectorAll('#cmdkList img').length"),
            0,
        )
        pg.keyboard.press("Escape")
        pg.wait_for_timeout(200)

        print("\n9) Cambio de activo sin recargar")
        # Si la app recargara la página, esta marca desaparecería.
        pg.evaluate("() => { window.__sinRecarga = 'vivo'; }")
        esperar(pg, "async () => (await window.__fxr.store.listDatasets()).length >= 4")
        antes = pg.evaluate("() => document.querySelectorAll('#chart canvas').length")
        comprobar("canvas antes de rotar", antes >= 1, True)
        simbolos = pg.evaluate(
            "async () => (await window.__fxr.store.listDatasets()).map(d => d.symbol)"
        )
        activo = pg.inner_text("#sym").strip()
        objetivo = [s for s in simbolos if s != activo][:3]
        comprobar("activos para rotar", len(objetivo), 3)
        for symbol in objetivo:
            pg.click("#btnLib")
            pg.wait_for_selector("#lib", state="visible")
            pg.evaluate(
                "sym => { const b = [...document.querySelectorAll('#libList .lib-main')]"
                ".find(x => x.textContent.includes(sym)); b.click(); }",
                symbol,
            )
            esperar(
                pg,
                "sym => document.querySelector('#sym').textContent.trim() === sym",
                arg=symbol,
            )
            esperar(pg, "() => window.__fxr.chart.getData().length > 0")
            comprobar(
                f"canvas tras {symbol}",
                pg.evaluate("() => document.querySelectorAll('#chart canvas').length"),
                antes,
            )
            comprobar("sin recarga", pg.evaluate("() => window.__sinRecarga"), "vivo")

        # Coach: panel visible y con veredicto al abrir el diario (derecho de prueba).
        pg.click("#btnOps")
        pg.wait_for_selector("#ops", state="visible")
        pg.wait_for_timeout(400)
        # El coach es del plan de pago: en prueba debe quedar oculto (gate real).
        comprobar(
            "panel del coach oculto en prueba",
            pg.evaluate("() => document.querySelector('#coachPanel').hidden"),
            True,
        )
        comprobar(
            "panel del coach existe",
            pg.evaluate("() => !!document.querySelector('#coachPanel #coachEstado')"),
            True,
        )

        # Cambiar la sesión rehace el chart en caliente (antes: recarga).
        pg.select_option("select[data-spec='session']", "equity-us")
        esperar(
            pg,
            "async () => (await window.__fxr.store.loadInstrument("
            "document.querySelector('#sym').textContent.trim())).session === 'equity'",
        )
        pg.wait_for_timeout(800)
        comprobar(
            "canvas tras cambiar sesión",
            pg.evaluate("() => document.querySelectorAll('#chart canvas').length"),
            antes,
        )
        comprobar("sesión sin recarga", pg.evaluate("() => window.__sinRecarga"), "vivo")
        pg.click("#opsClose")

        print("\n10) Cerrar los diálogos dinámicos")
        pg.click("#btnLib")
        pg.wait_for_selector("#libMt5", state="visible")
        pg.click("#libMt5")
        pg.wait_for_selector("#mt5Wizard")
        comprobar("MT5 abre", pg.is_visible("#mt5Wizard"), True)
        pg.click("#mt5Close")
        pg.wait_for_timeout(300)
        # El <dialog> lleva class="sheet"; sin la regla `:not([open])` queda
        # visible aunque `open` sea false. Esta comprobación lo impide volver.
        comprobar("MT5 cierra", pg.is_visible("#mt5Wizard"), False)

        pg.click("#btnMas")
        pg.click('#masMenu button[data-view="ajustes"]')
        pg.wait_for_selector("#view-ajustes", state="visible")
        pg.click("#btnOpenReferidos")
        pg.wait_for_selector("dialog#referidos")
        comprobar("referidos abre", pg.is_visible("dialog#referidos"), True)
        pg.keyboard.press("Escape")
        pg.wait_for_timeout(300)
        comprobar("referidos cierra", pg.is_visible("dialog#referidos"), False)

        comprobar(
            "CSP declarada",
            bool(pg.evaluate("() => !!document.querySelector('meta[http-equiv=\"Content-Security-Policy\"]')")),
            True,
        )
        violaciones = pg.evaluate("() => window.__csp || []")
        comprobar("violaciones CSP", len(violaciones), 0)
        if violaciones:
            print("   ", violaciones[:3])
        comprobar("errores de consola", len(errores), 0)
        if errores:
            print("   ", errores[:3])
        navegador.close()

    print(f"\n{'FALLO' if FALLOS else 'TODO OK'} · {len(FALLOS)} comprobaciones fallidas")
    for fallo in FALLOS:
        print(" -", fallo)
    return 1 if FALLOS else 0


if __name__ == "__main__":
    raise SystemExit(main())

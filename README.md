# Klinario Replay

Replay manual de mercados y diario de operaciones para Android. 100 % local: no hay
cuentas, no hay servidores y no se envía nada a internet.

La app no opera sola. Tú colocas la entrada, el stop loss y el take profit, avanzas
vela a vela y el diario registra el resultado.

## Qué incluye

- **Replay barra a barra** con velocidad, avance, retroceso y salto a una barra.
- **17 temporalidades** (`1m, 3m, 5m, 10m, 15m, 30m, 45m, 1h, 2h, 3h, 4h, 6h, 8h, 12h, 1d, 1w, 1M`)
  construidas desde el archivo base, con semanas que empiezan en lunes y meses de 28 a 31 días.
- **Cualquier mercado**: forex, índices, cripto, acciones, futuros, materias primas e índices sintéticos.
  La app infiere la ficha del activo (clase, tick, multiplicador, lote mínimo, sesión y divisa).
- **Importación de CSV y `.csv.gz`**: detecta separador, formato (MT5, TradingView, Binance o genérico) y zona horaria, y avisa de huecos, duplicados y velas inválidas. Se admiten fechas epoch, ISO y `dd.mm.aaaa`.
  No se incluye ningún histórico: los datos son tuyos y se quedan en tu móvil.
- **Diario de operaciones**: operaciones abiertas con P&L en vivo, cerradas con resultado,
  capital inicial seleccionable (50 a 10.000 USD), equity, rentabilidad, aciertos, profit factor,
  R medio y mejor racha.
- **Exportación del diario a JSON**.

## Instalación

El APK se publica en **Releases**. En el móvil se instala desde el archivo descargado
(Android pedirá permitir la instalación desde esa fuente).

## Desarrollo

La suite de verificación comprueba las 17 temporalidades, los precios, el P&L y la detección de
formatos sobre datos generados (no necesita tus históricos):

```bash
npm run build
python3 -m http.server 4187 --directory dist &
python3 tools/verificar.py --url http://127.0.0.1:4187
```

## Desarrollo

```bash
npm install
npm run dev      # desarrollo
npm run build    # dist/
```

El APK se genera con el workflow **APK Android** (`.github/workflows/apk.yml`), que se
lanza a mano desde la pestaña Actions.

## Licencias

La app es gratuita durante 7 días (prueba completa). Al vencer, pasa a modo lectura:
sin replay, sin descarga, sin exportación y sin coach. Para seguir usándola se
paga una licencia en USDT (TRC-20 o BEP-20) a las direcciones fijas de la app;
el pago se verifica on-chain y la licencia se guarda en el dispositivo. No hay
servidor ni cuentas.

Direcciones de cobro (no cambian nunca):

- TRC-20: `TKfYKV9XQAzNDUBAHPzawYvb9fnTpnoJzi`
- BEP-20: `0xe44B1391AbbcDF7579265B93AaA024810a5ECdcb` (recomendada: comisión más baja)

Hay que enviar el **monto exacto** del plan. La comisión de red la paga quien envía y
no se devuelve; un pago por debajo del monto se rechaza y un excedente tampoco se
reembolsa. Cada TXID se acepta una sola vez por equipo (se normaliza a minúsculas y se
compara con o sin prefijo de red), así que un error de copiado no genera dos licencias.

## Aviso

Los resultados son **simulados** y se calculan con datos históricos aportados por el
usuario. No son asesoramiento financiero ni garantizan resultados futuros. Operar en
mercados reales implica riesgo de pérdida.

© Todos los derechos reservados.

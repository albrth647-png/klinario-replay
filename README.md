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
- **Importación de CSV y `.csv.gz`** con las columnas de fecha, apertura, máximo, mínimo, cierre y volumen.
  No se incluye ningún histórico: los datos son tuyos y se quedan en tu móvil.
- **Diario de operaciones**: operaciones abiertas con P&L en vivo, cerradas con resultado,
  capital inicial seleccionable (50 a 10.000 USD), equity, rentabilidad, aciertos, profit factor,
  R medio y mejor racha.
- **Exportación del diario a JSON**.

## Instalación

El APK se publica en **Releases**. En el móvil se instala desde el archivo descargado
(Android pedirá permitir la instalación desde esa fuente).

## Desarrollo

```bash
npm install
npm run dev      # desarrollo
npm run build    # dist/
```

El APK se genera con el workflow **APK Android** (`.github/workflows/apk.yml`), que se
lanza a mano desde la pestaña Actions.

## Aviso

Los resultados son **simulados** y se calculan con datos históricos aportados por el
usuario. No son asesoramiento financiero ni garantizan resultados futuros. Operar en
mercados reales implica riesgo de pérdida.

© Todos los derechos reservados.

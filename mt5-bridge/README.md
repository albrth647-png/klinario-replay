# MT5 Bridge — Puente local para Klinario Replay

Servidor Node.js que envuelve el cliente MT5 (WebSocket a broker) como REST API.
Permite a Klinario Replay descargar velas M1 del broker del usuario.

## Instalación

```bash
cd mt5-bridge
npm install
```

## Compilar el cliente MT5

```bash
npm run compile
```

Esto compila `mt5-client.ts` a `dist/mt5-client.mjs`.

## Arrancar el puente

```bash
npm start
```

El puente corre en `http://localhost:8080` por defecto.
Configurable con la variable de entorno `MT5_BRIDGE_PORT`.

## Endpoints

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/api/mt5/status` | Estado de conexión |
| POST | `/api/mt5/connect` | Conectar al broker `{ serverName, login, password }` |
| POST | `/api/mt5/disconnect` | Desconectar |
| GET | `/api/mt5/symbols?q=EUR` | Buscar símbolos |
| GET | `/api/mt5/candles?symbol=EURUSD&interval=1m&limit=300` | Descargar velas |
| GET | `/api/mt5/discover?server=Weltrade-Real` | Descubrir servidores del broker |

## EA (Expert Advisor)

El archivo `ExportHistory.mq5` exporta velas M1 históricas a CSV.
Copia en MT5 → MQL5/Experts, compila, arrastra al gráfico.

## Uso desde Klinario Replay

1. Arranca el puente: `npm start`
2. Abre Klinario Replay en el navegador
3. Biblioteca → "Conectar MT5"
4. Introduce servidor, login, contraseña
5. Selecciona símbolos y descarga

## Notas

- La contraseña se guarda en `mt5-config.json` (texto plano). Usa contraseña de inversor.
- El puente solo funciona en red local. Para móvil, usa un puente en la nube.
- El endpoint `/api/mt5/candles` solo da velas recientes (limitadas por el broker).
  Para historia completa, usa el EA `ExportHistory.mq5`.
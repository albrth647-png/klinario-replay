// ============================================================
// MT5 Bridge Server — Klinario Replay
// Expone el cliente MT5 (WebSocket a broker) como REST para el navegador.
// Uso: node mt5-bridge/server.mjs
// Puerto por defecto: 8080 (configurable con MT5_BRIDGE_PORT)
// ============================================================

import http from 'node:http';
import { URL } from 'node:url';

// Importar el cliente MT5 adaptado (ESM).
// Nota: mt5-client.ts es TypeScript; lo compilamos on-the-fly con tsx
// o lo convertimos a .mjs. Por simplicidad, usamos import dinámico
// con tsx si está disponible, o fallback a require con ts-node.
//
// Para evitar dependencias, este servidor es un proxy mínimo que delega
// al cliente MT5 compilado. En producción, compilar mt5-client.ts a .mjs
// con: npx tsc mt5-bridge/mt5-client.ts --module esnext --target es2022 --outDir mt5-bridge/dist

const PORT = parseInt(process.env.MT5_BRIDGE_PORT || '8080', 10);

// Estado en memoria del puente.
let mt5Module = null;
let connectedClient = null;

async function loadMt5Module() {
  if (mt5Module) return mt5Module;
  try {
    // Intentar cargar el módulo compilado.
    mt5Module = await import('./dist/mt5-client.mjs');
    return mt5Module;
  } catch {
    // Fallback: intentar con tsx.
    try {
      const { register } = await import('tsx/esm');
      register();
      mt5Module = await import('./mt5-client.ts');
      return mt5Module;
    } catch {
      return null;
    }
  }
}

function corsOrigin(req) {
  // El puente es solo para red local: solo se aceptan orígenes localhost/127.0.0.1
  // (y 'null' para archivos abiertos con file://). Cualquier otro origen se rechaza.
  const origin = req.headers.origin || '';
  if (origin === 'null' || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    return origin === 'null' ? 'null' : origin;
  }
  return '';
}

let currentOrigin = '';
function sendJson(res, status, data) {
  const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
  if (currentOrigin) {
    headers['Access-Control-Allow-Origin'] = currentOrigin;
    headers['Vary'] = 'Origin';
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try { resolve(JSON.parse(body)); }
      catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const origin = corsOrigin(req);
  currentOrigin = origin;
  // CORS preflight.
  if (req.method === 'OPTIONS') {
    const headers = { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
    if (origin) { headers['Access-Control-Allow-Origin'] = origin; headers['Vary'] = 'Origin'; }
    res.writeHead(204, headers);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;

  try {
    const mod = await loadMt5Module();

    // GET /api/mt5/status
    if (path === '/api/mt5/status' && req.method === 'GET') {
      if (!mod) return sendJson(res, 500, { error: 'Módulo MT5 no disponible. Compila mt5-client.ts primero.' });
      const cfg = await mod.getDirectConfig();
      const client = mod.peekClient();
      sendJson(res, 200, {
        configured: cfg !== null,
        connected: client?.state === 'connected',
        server: cfg?.serverName ?? '',
        login: cfg?.login ?? 0,
        state: client?.state ?? 'disconnected',
        account: client?.account ? {
          currency: client.account.currency,
          balance: client.account.balance,
          equity: client.account.equity,
          name: client.account.name,
        } : null,
      });
      return;
    }

    // POST /api/mt5/connect
    if (path === '/api/mt5/connect' && req.method === 'POST') {
      if (!mod) return sendJson(res, 500, { error: 'Módulo MT5 no disponible.' });
      const body = await readBody(req);
      const { serverName, login, password } = body;
      if (!serverName || !login || !password) {
        return sendJson(res, 400, { error: 'serverName, login y password son requeridos.' });
      }

      // Descubrir servidores.
      let host, port;
      try {
        const found = await mod.discoverServers(serverName);
        const match = found.find((s) => s.name.toLowerCase() === serverName.toLowerCase()) ?? found[0];
        if (!match || !match.ips || match.ips.length === 0) {
          return sendJson(res, 400, { error: `No se encontró el servidor "${serverName}".` });
        }
        const [ip, p] = match.ips[0].split(':');
        host = ip;
        port = parseInt(p, 10) || 443;
      } catch (e) {
        return sendJson(res, 400, { error: `Error descubriendo servidores: ${e.message}` });
      }

      await mod.saveDirectConfig({ serverName, host, port, login: parseInt(login, 10), password, allowBots: false });

      try {
        const client = await mod.getConnectedClient();
        const acc = client.account;
        sendJson(res, 200, {
          ok: true,
          server: client.serverName || serverName,
          login: parseInt(login, 10),
          account: {
            currency: acc?.currency ?? '',
            balance: acc?.balance ?? 0,
            equity: acc?.equity ?? 0,
            name: acc?.name ?? '',
          },
        });
      } catch (e) {
        await mod.clearDirectConfig();
        sendJson(res, 400, { error: e.message });
      }
      return;
    }

    // POST /api/mt5/disconnect
    if (path === '/api/mt5/disconnect' && req.method === 'POST') {
      if (!mod) return sendJson(res, 500, { error: 'Módulo MT5 no disponible.' });
      await mod.clearDirectConfig();
      sendJson(res, 200, { ok: true });
      return;
    }

    // GET /api/mt5/symbols?q=...
    if (path === '/api/mt5/symbols' && req.method === 'GET') {
      if (!mod) return sendJson(res, 500, { error: 'Módulo MT5 no disponible.' });
      const q = url.searchParams.get('q') || '';
      try {
        const client = await mod.getConnectedClient();
        const symbols = await client.searchSymbols(q, 60);
        sendJson(res, 200, { symbols: symbols.map((s) => s.name) });
      } catch (e) {
        sendJson(res, 400, { error: e.message });
      }
      return;
    }

    // GET /api/mt5/candles?symbol=EURUSD&interval=1m&limit=300
    if (path === '/api/mt5/candles' && req.method === 'GET') {
      if (!mod) return sendJson(res, 500, { error: 'Módulo MT5 no disponible.' });
      const symbol = url.searchParams.get('symbol');
      const interval = url.searchParams.get('interval') || '1m';
      const limit = parseInt(url.searchParams.get('limit') || '300', 10);
      if (!symbol) return sendJson(res, 400, { error: 'symbol requerido.' });

      const TF_MAP = {
        '1m': 'M1', '5m': 'M5', '15m': 'M15', '30m': 'M30',
        '1h': 'H1', '4h': 'H4', '1d': 'D1',
      };
      const tf = TF_MAP[interval] || 'M1';
      const TF_SECONDS = { M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400 };
      const secs = TF_SECONDS[tf] || 60;
      // Ventana explícita si el cliente la pide (scroll hacia atrás); si no,
      // las últimas `limit` velas hasta ahora.
      const toParam = Number(url.searchParams.get('to'));
      const fromParam = Number(url.searchParams.get('from'));
      const to = Number.isFinite(toParam) && toParam > 0
        ? Math.floor(toParam / 1000)
        : Math.floor(Date.now() / 1000);
      const from = Number.isFinite(fromParam) && fromParam > 0
        ? Math.floor(fromParam / 1000)
        : to - Math.min(Math.max(limit, 10), 1500) * secs;

      try {
        const client = await mod.getConnectedClient();
        const raw = await client.getCandles(symbol, tf, from, to);
        const candles = raw.map((k) => ({
          time: k.time * 1000, // segundos → ms
          open: k.open,
          high: k.high,
          low: k.low,
          close: k.close,
          volume: k.tickVolume || 0,
        }));
        sendJson(res, 200, { candles, source: 'mt5-bridge' });
      } catch (e) {
        sendJson(res, 400, { error: e.message });
      }
      return;
    }

    // GET /api/mt5/spec?symbol=EURUSD.a
    if (path === '/api/mt5/spec' && req.method === 'GET') {
      if (!mod) return sendJson(res, 500, { error: 'Módulo MT5 no disponible.' });
      const symbol = url.searchParams.get('symbol');
      if (!symbol) return sendJson(res, 400, { error: 'symbol requerido.' });
      try {
        const client = await mod.getConnectedClient();
        await client.ensureSymbols();
        let info = client.symbolsByName.get(symbol.toUpperCase());
        if (!info) {
          const found = await client.searchSymbols(symbol, 1);
          info = found[0] ?? null;
        }
        if (!info) return sendJson(res, 404, { error: 'Símbolo no encontrado en el broker.' });
        // Canonizar: quitar sufijo tras punto o una letra minúscula final.
        let canonical = symbol.split('.')[0].trim();
        if (/^[A-Za-z]{6,}[a-z]$/.test(canonical)) canonical = canonical.slice(0, -1);
        canonical = canonical.toUpperCase();
        sendJson(res, 200, {
          symbol: info.name,
          canonical,
          digits: info.digits,
          description: info.description,
        });
      } catch (e) {
        sendJson(res, 400, { error: e.message });
      }
      return;
    }

    // GET /api/mt5/discover?server=Weltrade-Real
    if (path === '/api/mt5/discover' && req.method === 'GET') {
      if (!mod) return sendJson(res, 500, { error: 'Módulo MT5 no disponible.' });
      const serverName = url.searchParams.get('server') || '';
      try {
        const found = await mod.discoverServers(serverName);
        sendJson(res, 200, { servers: found });
      } catch (e) {
        sendJson(res, 400, { error: e.message });
      }
      return;
    }

    // 404
    sendJson(res, 404, { error: 'Endpoint no encontrado.' });
  } catch (e) {
    sendJson(res, 500, { error: e.message || 'Error interno del puente.' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`MT5 Bridge Server corriendo en http://localhost:${PORT}`);
  console.log('Endpoints:');
  console.log('  GET  /api/mt5/status');
  console.log('  POST /api/mt5/connect    { serverName, login, password }');
  console.log('  POST /api/mt5/disconnect');
  console.log('  GET  /api/mt5/symbols?q=EUR');
  console.log('  GET  /api/mt5/candles?symbol=EURUSD&interval=1m&limit=300');
  console.log('  GET  /api/mt5/discover?server=Weltrade-Real');
});

server.on('error', (e) => {
  console.error('Error del servidor:', e.message);
  process.exit(1);
});
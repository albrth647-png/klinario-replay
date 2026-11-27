// ============================================================
// Cliente MT5 directo (WebTerminal sobre WebSocket) — SOLO SERVIDOR
// Conecta a la cuenta REAL del broker (Weltrade-Real, etc.)
// Validado en vivo: auth AES cmd 0 + heartbeat cmd 51 OK
// contra 23.106.54.141 (Weltrade-Real) — ver docs/MT5-PROTO.md
// ============================================================

import WebSocket from 'ws'
import fs from 'fs'
import path from 'path'
import {
  STATIC_KEY, encodeFrame, FrameAssembler, decodeFrameAuto, buildLoginPayload, buildOpPayload,
  buildCandlesPayload, parseQuotes, parseCandles, parsePositions, parseHistory,
  parseAccount, parseSymbols, parseTradeEvent, TIMEFRAMES,
  TRADE_ACTION, TRADE_TYPE, RETCODE_OK, retcodeText,
} from './mt5-protocol'
import type { Quote, Candle, Position, Deal, BrokerOrder, SymbolInfo, AccountInfo, TradeResult, RawResponse } from './mt5-protocol'
import fs from 'fs'
import path from 'path'

// Configuración simple en archivo JSON (sin Prisma ni crypto).
const CONFIG_FILE = path.join(process.cwd(), 'mt5-config.json');

function readConfigFile(): any {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function writeConfigFile(data: any): void {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2), { mode: 0o600 });
  try { fs.chmodSync(CONFIG_FILE, 0o600); } catch { /* ignore */ }
}

function deleteConfigFile(): void {
  try { fs.unlinkSync(CONFIG_FILE); } catch { /* ignore */ }
}

export type ConnState = 'disconnected' | 'connecting' | 'connected' | 'error'

export type LiveStatus = {
  state: ConnState
  server: string
  host: string
  login: number
  currency: string
  name: string
  broker: string
  balance: number
  equity: number
  error?: string
  connectedAt?: number
}

type Pending = {
  resolve: (r: RawResponse) => void
  reject: (e: Error) => void
  timer: ReturnType<typeof setTimeout>
}

const HEARTBEAT_MS = 4000
const REQ_TIMEOUT_MS = 20000

function toBuffer(data: unknown): Buffer {
  if (Buffer.isBuffer(data)) return data
  if (Array.isArray(data)) return Buffer.concat(data.map((d) => toBuffer(d)))
  if (data instanceof ArrayBuffer) return Buffer.from(data)
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  return Buffer.from(String(data), 'utf8')
}

export type ServerCandidate = { host: string; port: number }

export class Mt5DirectClient {
  private ws: WebSocket | null = null
  private sessionKey: Buffer | null = null
  private assembler = new FrameAssembler()
  private host: string
  private port: number
  private login: number
  private password: string
  private pending = new Map<number, Pending[]>() // cmdId -> waiters (cola)
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  private reconnectDelay = 3000

  state: ConnState = 'disconnected'
  lastError = ''
  serverName = ''
  build = 0
  account: AccountInfo | null = null
  connectedAt = 0
  /** candidatos para failover/reconexión (host actual primero) */
  candidates: ServerCandidate[] = []

  get connectedHost(): string { return this.host }
  get connectedPort(): number { return this.port }

  // símbolos del broker: symbolId -> info
  symbols = new Map<number, SymbolInfo>()
  symbolsByName = new Map<string, SymbolInfo>()
  private symbolsFetchedAt = 0
  // suscripciones activas (symbolId)
  private subscribed = new Set<number>()
  // última cotización por symbolId (precios reales)
  quotes = new Map<number, Quote & { name: string; digits: number; bidReal: number; askReal: number }>()
  // eventos de trade en vivo (para posiciones push)
  lastTradeEvent: TradeResult | null = null
  tradeEventWaiters: Array<{ resolve: (t: TradeResult) => void; timer: ReturnType<typeof setTimeout> }> = []

  constructor(opts: { host: string; port?: number; login: number; password: string; serverName?: string }) {
    this.host = opts.host
    this.port = opts.port ?? 443
    this.login = opts.login
    this.password = opts.password
    this.serverName = opts.serverName ?? ''
  }

  // ---------- conexión ----------

  /**
   * Conexión con FAILOVER multi-servidor — FIX "un solo servidor probado".
   * Prueba cada candidato en orden (auth+login completos) y se queda con
   * el primero que valide credenciales. candidates vacío = solo host actual.
   */
  async connect(candidates?: ServerCandidate[]): Promise<void> {
    if (this.state === 'connecting' || this.state === 'connected') return
    this.state = 'connecting'
    this.lastError = ''
    if (candidates && candidates.length > 0) this.candidates = candidates
    // el host actual va primero (si venía funcionando, es el preferido)
    const current = { host: this.host, port: this.port }
    const list = [current, ...this.candidates.filter((c) => !(c.host === current.host && c.port === current.port))]
    const errors: string[] = []
    for (const cand of list) {
      try {
        this.host = cand.host
        this.port = cand.port
        await this.openSocket()
        await this.authChannel()
        await this.loginAccount()
        this.state = 'connected'
        this.connectedAt = Date.now()
        this.reconnectDelay = 3000
        this.startHeartbeat()
        // re-suscribir tras reconexión
        if (this.subscribed.size > 0) {
          const ids = [...this.subscribed]
          await this.request(7, this.buildSubscribePayload(ids), 10000).catch(() => {})
        }
        return
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        errors.push(`${cand.host}:${cand.port} → ${msg}`)
        this.cleanupSocket()
        this.sessionKey = null
        this.assembler.reset()
        // credenciales rechazadas de forma limpia: no insistir con más servidores
        if (msg.includes('login o contraseña incorrectos') || msg.includes('login rechazado')) throw new Error(errors.join(' | '))
      }
    }
    this.state = 'error'
    this.lastError = errors.join(' | ')
    throw new Error(this.lastError)
  }

  private openSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = `wss://${this.host}:${this.port}/terminal`
      const ws = new WebSocket(url, {
        rejectUnauthorized: false, // el cert del broker no coincide con la IP; canal cifrado propio encima
        headers: { Origin: `https://${this.host}` },
        handshakeTimeout: 15000,
        perMessageDeflate: false,
      })
      ws.binaryType = 'arraybuffer'
      this.ws = ws
      const to = setTimeout(() => { ws.terminate(); reject(new Error('timeout conectando al servidor MT5')) }, 20000)
      ws.on('open', () => { clearTimeout(to); resolve() })
      ws.on('error', (err) => { clearTimeout(to); reject(new Error(`WS: ${err.message}`)) })
      ws.on('message', (data) => this.onMessage(toBuffer(data)))
      ws.on('close', () => this.onClose())
    })
  }

  // cmd 0: auth del canal con clave estática -> clave de sesión
  // FIX race: el waiter se registra ANTES de enviar (la respuesta puede
  // llegar antes de que la promesa se registre)
  private async authChannel(): Promise<void> {
    const waiter = this.waitFor(0, 15000)
    const frame = encodeFrame(0, Buffer.alloc(64), STATIC_KEY)
    this.ws!.send(frame)
    const res = await waiter
    if (res.resCode !== 0) throw new Error(`auth rechazada (res=${res.resCode})`)
    if (res.body.length < 98) throw new Error('auth: respuesta corta')
    // body: [sub_tag_1:1][sub_tag_2:1][token 64][session_key 32]
    this.sessionKey = Buffer.from(res.body.subarray(res.body.length - 32))
  }

  // cmd 28: login con credenciales de la cuenta
  private async loginAccount(): Promise<void> {
    const payload = buildLoginPayload(this.login, this.password, this.host)
    const res = await this.request(28, payload, 20000)
    if (res.resCode !== 0) {
      if (res.resCode === 1) throw new Error('login o contraseña incorrectos')
      throw new Error(`login rechazado (res=${res.resCode})`)
    }
    if (res.body.length >= 168) {
      // respuesta Dc: [raw 160B][account_id u64]
      const accId = res.body.readBigUInt64LE(res.body.length - 8)
      if (accId !== BigInt(this.login)) {
        // el servidor confirma otra cuenta; no debería pasar
        console.warn(`[MT5] login: account_id=${accId} != login=${this.login}`)
      }
    }
    // refrescar info de cuenta
    await this.refreshAccount().catch(() => {})
  }

  private async fetchBuild(): Promise<void> {
    // opcional: leer build del HTML del webterminal
    try {
      const res = await fetch(`https://${this.host}:${this.port}/terminal`, {
        signal: AbortSignal.timeout(8000),
        // @ts-expect-error agent no tipado
        rejectUnauthorized: false,
      })
      const html = await res.text()
      const m = html.match(/"build"\s*:\s*(\d+)/)
      if (m) this.build = parseInt(m[1], 10)
      const nm = html.match(/"name"\s*:\s*"([^"]+)"/)
      if (nm && !this.serverName) this.serverName = nm[1]
    } catch { /* no crítico */ }
  }

  private startHeartbeat() {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(async () => {
      if (this.state !== 'connected' || !this.ws) return
      try {
        await this.request(51, Buffer.alloc(0), 8000)
      } catch {
        // heartbeat falló -> reconectar
        this.cleanupSocket()
        try { this.ws?.close() } catch { /* noop */ }
      }
    }, HEARTBEAT_MS)
    // no bloquear el proceso al salir
    this.heartbeatTimer.unref?.()
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null }
  }

  private onClose() {
    this.stopHeartbeat()
    this.sessionKey = null
    this.ws = null
    // rechazar pendientes
    for (const queue of this.pending.values()) {
      for (const p of queue) { clearTimeout(p.timer); p.reject(new Error('conexión cerrada')) }
    }
    this.pending.clear()
    if (this.disposed) { this.state = 'disconnected'; return }
    if (this.state !== 'error') this.state = 'connecting'
    // reconexión automática
    if (!this.reconnectTimer) {
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null
        this.reconnectDelay = Math.min(this.reconnectDelay * 1.5, 30000)
        this.connect().catch(() => {})
      }, this.reconnectDelay)
      this.reconnectTimer.unref?.()
    }
  }

  private cleanupSocket() {
    this.stopHeartbeat()
    if (this.ws) {
      try { this.ws.removeAllListeners(); this.ws.terminate() } catch { /* noop */ }
      this.ws = null
    }
  }

  dispose() {
    this.disposed = true
    this.cleanupSocket()
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null }
    this.state = 'disconnected'
  }

  // ---------- transporte ----------

  private onMessage(data: Buffer) {
    // FIX frames partidos: reensamblar el stream antes de descifrar
    const encFrames = this.assembler.push(toBuffer(data))
    for (const enc of encFrames) {
      // FIX race auth: por frame, clave de sesión con fallback a estática
      const fr = decodeFrameAuto(enc, this.sessionKey)
      if (!fr) {
        if (process.env.MT5_DEBUG) console.error(`[MT5DBG] frame indecifrable (${enc.length}B)`)
        continue
      }
      this.dispatch(fr)
    }
  }

  private dispatch(fr: RawResponse) {
    if (process.env.MT5_DEBUG) {
      console.error(`[MT5DBG] frame cmd=${fr.cmdId} res=${fr.resCode} len=${fr.body.length}`)
    }
    const queue = this.pending.get(fr.cmdId)
    if (queue && queue.length > 0) {
      const p = queue.shift()!
      clearTimeout(p.timer)
      if (queue.length === 0) this.pending.delete(fr.cmdId)
      p.resolve(fr)
      return
    }
    // pushes del servidor
    if (fr.cmdId === 8) {
      // cotizaciones en vivo
      const qs = parseQuotes(fr.body)
      for (const q of qs) {
        const info = this.symbols.get(q.symbolId)
        const digits = info?.digits ?? 5
        const div = Math.pow(10, digits)
        this.quotes.set(q.symbolId, {
          ...q,
          name: info?.name ?? String(q.symbolId),
          digits,
          bidReal: q.bid / div,
          askReal: q.ask / div,
        })
      }
    } else if (fr.cmdId === 19) {
      const t = parseTradeEvent(fr.body)
      if (t) {
        this.lastTradeEvent = t
        for (const w of this.tradeEventWaiters) { clearTimeout(w.timer); w.resolve(t) }
        this.tradeEventWaiters = []
      }
    } else if (fr.cmdId === 15) {
      // notificación de sistema post-login (4B)
    } else if (fr.cmdId === 10) {
      // push de transacciones: balance/posiciones cambiaron
    }
  }

  private waitFor(cmdId: number, timeoutMs: number): Promise<RawResponse> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const queue = this.pending.get(cmdId)
        if (queue) {
          const i = queue.findIndex((x) => x.timer === timer)
          if (i >= 0) queue.splice(i, 1)
          if (queue.length === 0) this.pending.delete(cmdId)
        }
        reject(new Error(`timeout esperando respuesta cmd ${cmdId}`))
      }, timeoutMs)
      const entry = { resolve, reject, timer }
      const q = this.pending.get(cmdId) ?? []
      q.push(entry)
      this.pending.set(cmdId, q)
    })
  }

  async request(cmdId: number, payload: Buffer, timeoutMs = REQ_TIMEOUT_MS): Promise<RawResponse> {
    if (!this.ws || !this.sessionKey) {
      throw new Error('no conectado al servidor MT5')
    }
    const waiter = this.waitFor(cmdId, timeoutMs)
    this.ws.send(encodeFrame(cmdId, payload, this.sessionKey))
    return waiter
  }

  // ---------- API de trading ----------

  async refreshAccount(): Promise<AccountInfo> {
    const res = await this.request(3, Buffer.alloc(0))
    if (res.resCode !== 0) throw new Error(`cuenta denegada (res=${res.resCode})`)
    this.account = parseAccount(res.body)
    return this.account
  }

  async ensureSymbols(force = false): Promise<void> {
    if (!force && this.symbols.size > 0 && Date.now() - this.symbolsFetchedAt < 10 * 60 * 1000) return
    const res = await this.request(34, Buffer.alloc(0), 30000)
    if (res.resCode !== 0) throw new Error(`símbolos denegados (res=${res.resCode})`)
    const list = parseSymbols(res.body)
    this.symbols.clear()
    this.symbolsByName.clear()
    for (const s of list) {
      this.symbols.set(s.symbolId, s)
      this.symbolsByName.set(s.name.toUpperCase(), s)
    }
    this.symbolsFetchedAt = Date.now()
  }

  async searchSymbols(query: string, limit = 30): Promise<SymbolInfo[]> {
    await this.ensureSymbols()
    const q = query.trim().toUpperCase()
    const all = [...this.symbolsByName.values()]
    if (!q) return all.slice(0, limit)
    return all.filter((s) => s.name.toUpperCase().includes(q) || s.description.toUpperCase().includes(q)).slice(0, limit)
  }

  private buildSubscribePayload(ids: number[]): Buffer {
    const b = Buffer.alloc(4 + ids.length * 4)
    b.writeUInt32LE(ids.length, 0)
    ids.forEach((id, i) => b.writeUInt32LE(id, 4 + i * 4))
    return b
  }

  async subscribeSymbols(names: string[]): Promise<void> {
    await this.ensureSymbols()
    const newIds: number[] = []
    for (const n of names) {
      const s = this.symbolsByName.get(n.toUpperCase())
      if (s && !this.subscribed.has(s.symbolId)) { this.subscribed.add(s.symbolId); newIds.push(s.symbolId) }
    }
    // pedir snapshot de símbolos también garantiza prices; suscribir delta
    if (newIds.length > 0) {
      await this.request(7, this.buildSubscribePayload([...this.subscribed]), 15000)
    }
  }

  getQuote(name: string): { bid: number; ask: number; time: number; digits: number } | null {
    const s = this.symbolsByName.get(name.toUpperCase())
    if (!s) return null
    const q = this.quotes.get(s.symbolId)
    if (!q) return null
    return { bid: q.bidReal, ask: q.askReal, time: q.time, digits: s.digits }
  }

  async getCandles(symbol: string, tf: string, from: number, to: number): Promise<Candle[]> {
    await this.ensureSymbols()
    const tfVal = TIMEFRAMES[tf.toUpperCase()]
    if (!tfVal) throw new Error(`timeframe inválido: ${tf}`)
    const res = await this.request(11, buildCandlesPayload(symbol, tfVal, from, to), 25000)
    if (res.resCode !== 0) throw new Error(`velas denegadas (res=${res.resCode})`)
    return parseCandles(res.body)
  }

  async getPositionsAndOrders(): Promise<{ positions: Position[]; orders: BrokerOrder[] }> {
    const res = await this.request(4, Buffer.alloc(0))
    if (res.resCode !== 0) throw new Error(`posiciones denegadas (res=${res.resCode})`)
    return parsePositions(res.body)
  }

  async getHistory(from: number, to: number): Promise<{ deals: Deal[]; orders: BrokerOrder[] }> {
    const b = Buffer.alloc(8)
    b.writeUInt32LE(from, 0)
    b.writeUInt32LE(to, 4)
    const res = await this.request(5, b, 30000)
    if (res.resCode !== 0) throw new Error(`historial denegado (res=${res.resCode})`)
    return parseHistory(res.body)
  }

  private async waitForTradeEvent(timeoutMs = 20000): Promise<TradeResult> {
    if (this.tradeEventWaiters.length > 0) {
      // reutilizar: puede llegar antes
    }
    return new Promise<TradeResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.tradeEventWaiters.findIndex((w) => w.timer === timer)
        if (i >= 0) this.tradeEventWaiters.splice(i, 1)
        reject(new Error('timeout esperando resultado de la orden'))
      }, timeoutMs)
      this.tradeEventWaiters.push({ resolve, timer })
      timer.unref?.()
    })
  }

  async sendOrder(op: Parameters<typeof buildOpPayload>[0]): Promise<TradeResult> {
    // 1. enviar cmd 12; respuesta inmediata 4B retcode
    const res = await this.request(12, buildOpPayload(op), 15000)
    if (res.resCode !== 0) throw new Error(`orden rechazada: ${retcodeText(res.resCode)}`)
    if (res.body.length >= 4) {
      const ret = res.body.readUInt32LE(0)
      if (ret !== 0 && ret !== RETCODE_OK && ret !== 10002) {
        throw new Error(`orden rechazada: ${retcodeText(ret)}`)
      }
    }
    // 2. esperar TRADE_EVENT (cmd 19) con resultado real
    const ev = await this.waitForTradeEvent(25000)
    if (ev.retcode !== RETCODE_OK) {
      throw new Error(`orden fallida: ${retcodeText(ev.retcode)}`)
    }
    return ev
  }

  async marketOrder(side: 'buy' | 'sell', symbol: string, lots: number, sl?: number, tp?: number, comment?: string): Promise<TradeResult> {
    await this.ensureSymbols()
    const info = this.symbolsByName.get(symbol.toUpperCase())
    const digits = info?.digits ?? 5
    const q = this.getQuote(symbol)
    const price = side === 'buy' ? (q?.ask ?? 0) : (q?.bid ?? 0)
    return this.sendOrder({
      action: TRADE_ACTION.MARKET,
      symbol,
      volumeLots: lots,
      digits,
      type: side === 'buy' ? TRADE_TYPE.BUY : TRADE_TYPE.SELL,
      filling: TRADE_ACTION.MARKET, // el doc usa filling implícito; FOK por defecto
      price,
      sl: sl ?? 0,
      tp: tp ?? 0,
      comment,
    })
  }

  async closePosition(positionId: number, symbol: string, lots: number, buy: boolean): Promise<TradeResult> {
    await this.ensureSymbols()
    const digits = this.symbolsByName.get(symbol.toUpperCase())?.digits ?? 5
    const q = this.getQuote(symbol)
    // cerrar = orden de mercado en dirección contraria
    const side = buy ? 'sell' : 'buy'
    const price = side === 'buy' ? (q?.ask ?? 0) : (q?.bid ?? 0)
    return this.sendOrder({
      action: TRADE_ACTION.MARKET,
      symbol,
      volumeLots: lots,
      digits,
      type: side === 'buy' ? TRADE_TYPE.BUY : TRADE_TYPE.SELL,
      price,
      positionId,
    })
  }

  async modifyPositionStops(symbol: string, lots: number, type: 'buy' | 'sell', orderTicket: number, sl: number, tp: number): Promise<TradeResult> {
    await this.ensureSymbols()
    const digits = this.symbolsByName.get(symbol.toUpperCase())?.digits ?? 5
    const q = this.getQuote(symbol)
    const price = type === 'buy' ? (q?.bid ?? 0) : (q?.ask ?? 0)
    return this.sendOrder({
      action: TRADE_ACTION.MODIFY_DEAL,
      symbol,
      volumeLots: lots,
      digits,
      type: type === 'buy' ? TRADE_TYPE.BUY : TRADE_TYPE.SELL,
      filling: 2, // RETURN según doc
      price,
      sl,
      tp,
      orderTicket, // el doc usa order ticket en offset 228 (trade_position) para MODIFY_DEAL
      positionId: orderTicket,
    })
  }
}

// ============================================================
// Gestor global (sobrevive al hot-reload) + config persistida
// ============================================================

type Manager = {
  client: Mt5DirectClient | null
  key: string // host:port:login
}
const g = globalThis as unknown as { __mt5Manager?: Manager }
function mgr(): Manager {
  if (!g.__mt5Manager) g.__mt5Manager = { client: null, key: '' }
  return g.__mt5Manager
}

export type DirectConfig = {
  serverName: string
  host: string
  port: number
  login: number
  password: string
  allowBots: boolean
}

export async function getDirectConfig(): Promise<DirectConfig | null> {
  const row = readConfigFile();
  if (!row || !row.password || !row.host || !row.login) return null;
  return {
    serverName: row.serverName ?? '',
    host: row.host,
    port: row.port ?? 443,
    login: parseInt(row.login, 10) || 0,
    password: row.password,
    allowBots: row.allowBots ?? false,
  };
}

export async function saveDirectConfig(cfg: { serverName: string; host: string; port: number; login: number; password: string; allowBots?: boolean }) {
  writeConfigFile({
    serverName: cfg.serverName,
    host: cfg.host,
    port: cfg.port,
    login: String(cfg.login),
    password: cfg.password,
    allowBots: cfg.allowBots ?? false,
  });
}

export async function clearDirectConfig() {
  deleteConfigFile();
  const m = mgr();
  m.client?.dispose();
  m.client = null;
  m.key = '';
}

// conecta (o reutiliza) el cliente global
export async function getConnectedClient(): Promise<Mt5DirectClient> {
  const cfg = await getDirectConfig()
  if (!cfg) throw new Error('no hay cuenta real configurada')
  const m = mgr()
  const key = `${cfg.host}:${cfg.port}:${cfg.login}`
  if (m.client && m.key === key && m.client.state === 'connected') return m.client
  if (m.client && m.key !== key) { m.client.dispose(); m.client = null }
  if (!m.client) {
    m.client = new Mt5DirectClient({ host: cfg.host, port: cfg.port, login: cfg.login, password: cfg.password, serverName: cfg.serverName })
    m.key = key
  }
  if (m.client.state !== 'connected') {
    await m.client.fetchBuild().catch(() => {})
    // FAILOVER: descubrir IPs del servidor del broker y probarlas todas en orden
    const candidates: ServerCandidate[] = [{ host: cfg.host, port: cfg.port }]
    if (cfg.serverName) {
      try {
        const found = await discoverServers(cfg.serverName)
        const match = found.find((s) => s.name.toLowerCase() === cfg.serverName.toLowerCase())
        for (const s of (match ? [match] : found)) {
          for (const access of s.ips) {
            const [ip, p] = access.split(':')
            if (ip) candidates.push({ host: ip, port: parseInt(p, 10) || 443 })
          }
        }
      } catch { /* sin discovery: host guardado */ }
    }
    m.client.candidates = candidates
    await m.client.connect(candidates)
    // el host ganador pasa a ser la config guardada (self-healing)
    if (m.client.connectedHost !== cfg.host || m.client.connectedPort !== cfg.port) {
      await saveDirectConfig({ serverName: cfg.serverName, host: m.client.connectedHost, port: m.client.connectedPort, login: cfg.login, password: cfg.password, allowBots: cfg.allowBots }).catch(() => {})
    }
    // Config ya guardada en connect() — no hace falta actualizar DB.
  }
  return m.client
}

export function peekClient(): Mt5DirectClient | null {
  return mgr().client
}

export async function getLiveStatus(): Promise<LiveStatus> {
  const cfg = await getDirectConfig()
  const client = peekClient()
  const base: LiveStatus = {
    state: 'disconnected',
    server: cfg?.serverName ?? '',
    host: cfg?.host ?? '',
    login: cfg?.login ?? 0,
    currency: '', name: '', broker: '', balance: 0, equity: 0,
  }
  if (!cfg) return base
  if (!client) return { ...base, state: 'disconnected' }
  const acc = client.account
  return {
    state: client.state,
    server: client.serverName || cfg.serverName,
    host: cfg.host,
    login: cfg.login,
    currency: acc?.currency ?? '',
    name: acc?.name ?? '',
    broker: 'MT5 directo',
    balance: acc?.balance ?? 0,
    equity: acc?.equity ?? 0,
    error: client.lastError || undefined,
    connectedAt: client.connectedAt || undefined,
  }
}

// ---------- descubrimiento de servidores del broker ----------

export type DiscoveredServer = { name: string; ips: string[]; demo: boolean }

export async function discoverServers(company: string): Promise<DiscoveredServer[]> {
  const q = encodeURIComponent(company)
  const urls = [
    `https://search.mtapi.io/Search?company=${q}&mt5=true`,
    `http://search.mtapi.io/Search?company=${q}&mt5=true`,
  ]
  for (const u of urls) {
    try {
      const res = await fetch(u, { signal: AbortSignal.timeout(12000) })
      if (!res.ok) continue
      const text = await res.text()
      const data = JSON.parse(text) as {
        result?: Array<{ results?: Array<{ name: string; is_demo?: number; access?: string[] }> }>
      } | Array<{ name: string; is_demo?: number; access?: string[] }>
      // formato anidado: {result: [{company, results: [...]}]} — y plano como fallback
      const flat: Array<{ name: string; is_demo?: number; access?: string[] }> = Array.isArray(data)
        ? data
        : (data.result ?? []).flatMap((gr) => gr.results ?? [])
      return flat
        .filter((s) => s.name && Array.isArray(s.access) && s.access.length > 0)
        .map((s) => ({ name: s.name, ips: s.access!, demo: Boolean(s.is_demo) }))
    } catch { /* siguiente */ }
  }
  return []
}

// ============================================================
// Protocolo binario MT5 (WebTerminal) — capa pura
// Especificación validada en vivo contra servidores Weltrade
// (handshake AES + heartbeat OK en Weltrade-Real / Weltrade-Demo)
// Referencias: docs/MT5-REA-NOTES.md, docs/MT5-PROTO.md
// ============================================================

import crypto from 'crypto'

// Clave AES estática de autenticación (pre-login) — constante de MetaQuotes
export const STATIC_KEY = Buffer.from(
  '02de02a1a65cc794684fcbea1ecb0fd74ae657e43662c11eee885d2fd64f4964',
  'hex'
)
const ZERO_IV = Buffer.alloc(16)

// ---- AES-256-CBC (IV cero, PKCS7) ----

export function aesEncrypt(key: Buffer, plaintext: Buffer): Buffer {
  const padLen = 16 - (plaintext.length % 16)
  const padded = Buffer.concat([plaintext, Buffer.alloc(padLen, padLen)])
  const cipher = crypto.createCipheriv('aes-256-cbc', key, ZERO_IV)
  cipher.setAutoPadding(false)
  return Buffer.concat([cipher.update(padded), cipher.final()])
}

export function aesDecrypt(key: Buffer, ciphertext: Buffer): Buffer {
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, ZERO_IV)
  decipher.setAutoPadding(false)
  const pt = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  if (pt.length > 0) {
    const padLen = pt[pt.length - 1]
    if (padLen >= 1 && padLen <= 16 && pt.subarray(pt.length - padLen).every((b) => b === padLen)) {
      return pt.subarray(0, pt.length - padLen)
    }
  }
  return pt
}

// ---- Framing WS: [len:u32 LE][version=1:u32 LE][cifrado] ----

export function encodeFrame(cmdId: number, payload: Buffer, key: Buffer): Buffer {
  const rnd = crypto.randomBytes(2)
  const cmd = Buffer.concat([rnd, writeU16(cmdId), payload])
  const enc = aesEncrypt(key, cmd)
  const head = Buffer.alloc(8)
  head.writeUInt32LE(enc.length, 0)
  head.writeUInt32LE(1, 4)
  return Buffer.concat([head, enc])
}

export type RawResponse = { tag: number; cmdId: number; resCode: number; body: Buffer }

/**
 * Reensamblador de frames WS — FIX "frames partidos".
 * El servidor puede fragmentar un frame lógico entre mensajes WS (o
 * concatenar varios en uno): acumulamos bytes y extraemos por [len][ver].
 */
export class FrameAssembler {
  private buf: Buffer = Buffer.alloc(0)
  private static MAX = 64 * 1024 * 1024

  push(data: Buffer): Buffer[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, data]) : Buffer.from(data)
    const frames: Buffer[] = []
    let off = 0
    for (;;) {
      if (off + 8 > this.buf.length) break
      const len = this.buf.readUInt32LE(off)
      if (len <= 0 || len > FrameAssembler.MAX) {
        // stream corrupto: descartar y resincronizar
        this.buf = Buffer.alloc(0)
        break
      }
      if (off + 8 + len > this.buf.length) break // frame incompleto: esperar más bytes
      frames.push(this.buf.subarray(off + 8, off + 8 + len))
      off += 8 + len
    }
    if (off > 0) this.buf = this.buf.subarray(off)
    if (this.buf.length > FrameAssembler.MAX) this.buf = Buffer.alloc(0)
    return frames
  }

  reset() { this.buf = Buffer.alloc(0) }
}

/** Descifra UN frame con una clave; null si el padding no valida (clave incorrecta) */
function tryDecodeFrame(enc: Buffer, key: Buffer): RawResponse | null {
  try {
    const dec = aesDecrypt(key, enc)
    if (dec.length < 5) return null
    const cmdId = dec.readUInt16LE(2)
    const resCode = dec[4]
    // saneo: cmd_id conocidos < 64, res_code 0..5 — un frame con clave errónea
    // produce PKCS7 falso con probabilidad ~0.4% y aquí además exige coherencia
    if (cmdId > 512 || resCode > 5) return null
    return { tag: dec.readUInt16LE(0), cmdId, resCode, body: dec.subarray(5) }
  } catch {
    return null
  }
}

/**
 * FIX "race en authChannel": el servidor puede mandar en el MISMO lote
 * la respuesta de auth (clave estática) y frames de sesión (clave de sesión).
 * Probamos clave de sesión primero y, si no valida, la estática — por frame.
 */
export function decodeFrameAuto(enc: Buffer, sessionKey: Buffer | null): RawResponse | null {
  if (sessionKey) {
    const r = tryDecodeFrame(enc, sessionKey)
    if (r) return r
    return tryDecodeFrame(enc, STATIC_KEY)
  }
  return tryDecodeFrame(enc, STATIC_KEY)
}

export function decodeFrames(msg: Buffer, key: Buffer): RawResponse[] {
  const out: RawResponse[] = []
  const assembler = new FrameAssembler()
  for (const enc of assembler.push(msg)) {
    const fr = tryDecodeFrame(enc, key)
    if (fr) out.push(fr)
  }
  return out
}

// ---- Escritura de primitivas ----

function writeU16(v: number): Buffer {
  const b = Buffer.alloc(2)
  b.writeUInt16LE(v & 0xffff, 0)
  return b
}
export { writeU16 }

export function writeU32(v: number): Buffer {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(v >>> 0, 0)
  return b
}
export function writeI32(v: number): Buffer {
  const b = Buffer.alloc(4)
  b.writeInt32LE(v | 0, 0)
  return b
}
export function writeI64(v: number | bigint): Buffer {
  const b = Buffer.alloc(8)
  b.writeBigInt64LE(BigInt(v), 0)
  return b
}
export function writeU64(v: number | bigint): Buffer {
  const b = Buffer.alloc(8)
  b.writeBigUInt64LE(BigInt(v) & 0xffffffffffffffffn, 0)
  return b
}
export function writeF64(v: number): Buffer {
  const b = Buffer.alloc(8)
  b.writeDoubleLE(v, 0)
  return b
}
export function writeUtf16(v: string, size: number): Buffer {
  const b = Buffer.alloc(size)
  Buffer.from(v, 'utf16le').copy(b, 0, 0, Math.min(size, v.length * 2))
  return b
}

// ---- Lectura secuencial ----

export class Reader {
  buf: Buffer
  off = 0
  constructor(buf: Buffer) {
    this.buf = buf
  }
  i8() { const v = this.buf.readInt8(this.off); this.off += 1; return v }
  u8() { const v = this.buf.readUInt8(this.off); this.off += 1; return v }
  i16() { const v = this.buf.readInt16LE(this.off); this.off += 2; return v }
  u16() { const v = this.buf.readUInt16LE(this.off); this.off += 2; return v }
  i32() { const v = this.buf.readInt32LE(this.off); this.off += 4; return v }
  u32() { const v = this.buf.readUInt32LE(this.off); this.off += 4; return v }
  i64() { const v = this.buf.readBigInt64LE(this.off); this.off += 8; return Number(v) }
  u64() { const v = this.buf.readBigUInt64LE(this.off); this.off += 8; return Number(v) }
  f64() { const v = this.buf.readDoubleLE(this.off); this.off += 8; return v }
  bytes(n: number) { const v = this.buf.subarray(this.off, this.off + n); this.off += n; return v }
  utf16(n: number) {
    const raw = this.bytes(n)
    const end = raw.indexOf(0)
    const stop = end === -1 ? raw.length : end - (end % 2)
    return raw.subarray(0, stop).toString('utf16le')
  }
  get remaining() { return this.buf.length - this.off }
}

// ---- Payloads de comandos ----

// cmd 28 LOGIN: 912B — password UTF-16 @4, ip UTF-16 @480 (len en CARACTERES @476), login u64 @736
export function buildLoginPayload(login: number, password: string, host: string): Buffer {
  const h = Buffer.alloc(912)
  const pw = Buffer.from(password, 'utf16le')
  pw.copy(h, 4, 0, Math.min(64, pw.length))
  const ip = Buffer.from(host, 'utf16le')
  h.writeUInt32LE(host.length, 476) // longitud en caracteres, no bytes (verificado diferencial vs implementación de referencia)
  ip.copy(h, 480, 0, Math.min(256, ip.length))
  h.writeBigUInt64LE(BigInt(login), 736)
  return h
}

// cmd 12 TRADE: Op de 248B (offsets verificados)
export const TRADE_ACTION = { MARKET: 3, PENDING: 5, MODIFY_DEAL: 6, MODIFY_ORDER: 7, CANCEL: 8 } as const
export const TRADE_TYPE = { BUY: 0, SELL: 1, BUY_LIMIT: 2, SELL_LIMIT: 3, BUY_STOP: 4, SELL_STOP: 5, BUY_STOP_LIMIT: 6, SELL_STOP_LIMIT: 7 } as const
export const FILLING = { FOK: 0, IOC: 1, RETURN: 2 } as const

export type TradeOp = {
  action: number // TRADE_ACTION
  symbol: string
  volumeLots: number
  digits: number
  orderTicket?: number // para MODIFY_ORDER (off 84) / CANCEL
  type: number // TRADE_TYPE
  filling?: number
  flags?: number
  price?: number // ask para buy, bid para sell; limit/stop para pendientes
  trigger?: number // para stop-limit
  sl?: number
  tp?: number
  deviation?: number
  comment?: string
  positionId?: number // para close/modify (off 228)
}

export function buildOpPayload(op: TradeOp): Buffer {
  const b = Buffer.alloc(248)
  b.writeUInt32LE(0, 0) // action_id
  b.writeUInt32LE(op.action, 4)
  writeUtf16(op.symbol, 64).copy(b, 8)
  b.writeBigUInt64LE(BigInt(Math.round(op.volumeLots * 1e8)), 72) // lots × 1e8
  b.writeUInt32LE(op.digits, 80)
  b.writeBigUInt64LE(BigInt(op.orderTicket ?? 0), 84)
  b.writeUInt32LE(op.type, 92)
  b.writeUInt32LE(op.filling ?? FILLING.FOK, 96)
  b.writeUInt32LE(0, 100) // GTC
  b.writeUInt32LE(op.flags ?? 2, 104)
  b.writeUInt32LE(0, 108) // reason
  b.writeDoubleLE(op.price ?? 0, 112)
  b.writeDoubleLE(op.trigger ?? 0, 120)
  b.writeDoubleLE(op.sl ?? 0, 128)
  b.writeDoubleLE(op.tp ?? 0, 136)
  b.writeUInt32LE(op.deviation ?? 0, 144)
  b.writeDoubleLE(0, 148)
  b.writeDoubleLE(0, 156)
  writeUtf16(op.comment ?? '', 64).copy(b, 164)
  b.writeBigUInt64LE(BigInt(op.positionId ?? 0), 228)
  b.writeBigUInt64LE(0n, 236)
  b.writeUInt32LE(0, 244)
  return b
}

// cmd 11 CANDLES: [symbol UTF-16 64B][timeframe u16][from i32][to i32]
export function buildCandlesPayload(symbol: string, timeframe: number, from: number, to: number): Buffer {
  return Buffer.concat([writeUtf16(symbol, 64), writeU16(timeframe), writeI32(from), writeI32(to)])
}

export const TIMEFRAMES: Record<string, number> = {
  M1: 1, M2: 2, M3: 3, M4: 4, M5: 5, M6: 6, M10: 10, M12: 12, M15: 15, M20: 20, M30: 30,
  H1: 16385, H2: 16386, H3: 16387, H4: 16388, H6: 16390, H8: 16392, H12: 16396,
  D1: 16408, W1: 32769, MN1: 49153,
}

// ---- Parseo de respuestas ----

export type Quote = { symbolId: number; time: number; bid: number; ask: number; last: number; volume: number }
export type Candle = { time: number; open: number; high: number; low: number; close: number; tickVolume: number; spread: number }
export type Position = {
  positionId: number; orderTicket: number; timeCreate: number; symbol: string
  buy: boolean; priceOpen: number; sl: number; tp: number; volumeLots: number
  profit: number; comment: string; digits: number
}
export type Deal = {
  deal: number; order: number; time: number; symbol: string
  buy: boolean; entry: 0 | 1; priceOpen: number; priceClose: number
  volumeLots: number; profit: number; comment: string; positionId: number
}
export type BrokerOrder = {
  ticket: number; symbol: string; timeSetup: number
  type: number; priceOrder: number; priceCurrent: number; sl: number; tp: number
  volumeInitialLots: number; volumeCurrentLots: number
  state: number; comment: string; positionId: number
}

// cmd 8 QUOTES: registros de 50B, precios RAW (valor / 10^digits)
export function parseQuotes(body: Buffer): Quote[] {
  const out: Quote[] = []
  const n = Math.floor(body.length / 50)
  const r = new Reader(body)
  for (let i = 0; i < n; i++) {
    const symbolId = r.u32()
    const time = r.u32()
    r.u32() // fields bitmask
    const bid = r.f64()
    const ask = r.f64()
    const last = r.f64()
    const volume = Number(r.i64())
    r.u32() // ms delta
    r.u16() // flags
    out.push({ symbolId, time, bid, ask, last, volume })
  }
  return out
}

// cmd 11 respuesta: stream de velas de 48B
export function parseCandles(body: Buffer): Candle[] {
  const out: Candle[] = []
  const n = Math.floor(body.length / 48)
  const r = new Reader(body)
  for (let i = 0; i < n; i++) {
    const time = r.i32()
    const open = r.f64()
    const high = r.f64()
    const low = r.f64()
    const close = r.f64()
    const tickVolume = Number(r.i64())
    const spread = r.i32()
    out.push({ time, open, high, low, close, tickVolume, spread })
  }
  return out
}

// cmd 4 POSICIONES: [pos_count][344B c/u][order_count][356B c/u]
export function parsePositions(body: Buffer): { positions: Position[]; orders: BrokerOrder[] } {
  const positions: Position[] = []
  const orders: BrokerOrder[] = []
  const r = new Reader(body)
  if (r.remaining < 4) return { positions, orders }
  const posCount = r.u32()
  for (let i = 0; i < posCount && r.remaining >= 344; i++) {
    const positionId = r.i64()
    const orderTicket = r.i64()
    const timeCreate = r.u32()
    r.u32() // timeUpdate
    const symbol = r.utf16(64)
    const action = r.u32()
    const priceOpen = r.f64()
    r.f64() // priceClose
    const sl = r.f64()
    const tp = r.f64()
    const volumeLots = r.u64() / 1e8
    const profit = r.f64()
    r.f64() // rateProfit
    r.f64() // rateMargin
    r.f64() // commission
    r.f64() // storage
    r.i64() // expert
    r.i64() // expertPositionId
    const comment = r.utf16(64)
    r.f64() // contractSize
    const digits = r.u32()
    r.u32() // digitsCurrency
    r.u32() // magic
    r.utf16(64) // reason
    r.i32() // ms
    r.i32() // ms
    positions.push({ positionId, orderTicket, timeCreate, symbol, buy: action === 0, priceOpen, sl, tp, volumeLots, profit, comment, digits })
  }
  if (r.remaining >= 4) {
    const orderCount = r.u32()
    for (let i = 0; i < orderCount && r.remaining >= 356; i++) {
      const ticket = r.i64()
      r.utf16(64) // orderId
      const symbol = r.utf16(64)
      const timeSetup = r.u32()
      r.u32() // expiration
      r.u32() // timeDone
      const type = r.u32()
      r.u32() // filling
      r.u32() // timeType
      r.u32() // reason
      const priceOrder = r.f64()
      r.f64() // trigger
      const priceCurrent = r.f64()
      const sl = r.f64()
      const tp = r.f64()
      const volumeInitialLots = r.i64() / 1e8
      const volumeCurrentLots = r.i64() / 1e8
      const state = r.u32()
      r.i64() // expert
      const positionId = r.i64()
      const comment = r.utf16(64)
      r.f64() // contractSize
      r.u32() // digits
      r.u32() // digitsCurrency
      r.f64() // commissionDaily
      r.f64() // commissionMonthly
      r.f64() // marginRate
      r.u32() // activationMode
      r.i32()
      r.i32()
      orders.push({ ticket, symbol, timeSetup, type, priceOrder, priceCurrent, sl, tp, volumeInitialLots, volumeCurrentLots, state, comment, positionId })
    }
  }
  return { positions, orders }
}

// cmd 5 HISTORIAL: [deal_count][356B c/u][order_count][356B c/u]
export function parseHistory(body: Buffer): { deals: Deal[]; orders: BrokerOrder[] } {
  const deals: Deal[] = []
  const orders: BrokerOrder[] = []
  const r = new Reader(body)
  if (r.remaining < 4) return { deals, orders }
  const dealCount = r.u32()
  for (let i = 0; i < dealCount && r.remaining >= 356; i++) {
    const deal = r.i64()
    r.utf16(64) // dealId
    const order = r.i64()
    const time = r.u32()
    r.u32() // timeUpdate
    const symbol = r.utf16(64)
    const action = r.u32()
    const entry = r.u32()
    const priceOpen = r.f64()
    const priceClose = r.f64()
    r.f64() // sl
    r.f64() // tp
    const volumeLots = r.u64() / 1e8
    const profit = r.f64()
    r.f64() // rateProfit
    r.f64() // rateMargin
    r.f64() // commission
    r.f64() // storage
    r.i64() // expert
    const positionId = r.i64()
    const comment = r.utf16(64)
    r.f64() // contractSize
    r.u32() // digits
    r.u32() // digitsCurrency
    r.u32() // tradeReason
    r.i32()
    r.i32()
    r.f64() // commissionFee
    deals.push({ deal, order, time, symbol, buy: action === 0, entry: entry as 0 | 1, priceOpen, priceClose, volumeLots, profit, comment, positionId })
  }
  if (r.remaining >= 4) {
    const orderCount = r.u32()
    for (let i = 0; i < orderCount && r.remaining >= 356; i++) {
      const ticket = r.i64()
      r.utf16(64)
      const symbol = r.utf16(64)
      const timeSetup = r.u32()
      r.u32()
      r.u32()
      const type = r.u32()
      r.u32()
      r.u32()
      r.u32()
      const priceOrder = r.f64()
      r.f64()
      const priceCurrent = r.f64()
      const sl = r.f64()
      const tp = r.f64()
      const volumeInitialLots = r.i64() / 1e8
      const volumeCurrentLots = r.i64() / 1e8
      const state = r.u32()
      r.i64()
      const positionId = r.i64()
      const comment = r.utf16(64)
      r.f64()
      r.u32()
      r.u32()
      r.f64()
      r.f64()
      r.f64()
      r.u32()
      r.i32()
      r.i32()
      orders.push({ ticket, symbol, timeSetup, type, priceOrder, priceCurrent, sl, tp, volumeInitialLots, volumeCurrentLots, state, comment, positionId })
    }
  }
  return { deals, orders }
}

// cmd 3 ACCOUNT: parseo secuencial del schema fl (balance/equity/currency/nombre)
export type AccountInfo = {
  login?: number
  balance: number
  equity: number
  currency: string
  group: string
  leverage: number
  server: string
  name: string
  profit: number
  margin: number
}
export function parseAccount(body: Buffer): AccountInfo {
  const r = new Reader(body)
  const info: AccountInfo = { balance: 0, equity: 0, currency: '', group: '', leverage: 0, server: '', name: '', profit: 0, margin: 0 }
  r.u32() // flags
  const login = r.u32()
  r.u32() // permissions
  info.balance = r.f64()
  info.equity = r.f64()
  info.currency = r.utf16(64)
  r.u32()
  r.u32()
  info.group = r.utf16(256)
  info.leverage = r.u16()
  info.server = r.utf16(128)
  info.name = r.utf16(256)
  r.u32() // tradeMode
  r.u8() // flag
  r.u32() // credit
  r.u32() // bonus
  info.profit = r.f64()
  info.margin = r.f64()
  info.login = login
  return info
}

// cmd 34 SYMBOLS: gzip tras 4B header; [count u32][MH de 526B c/u]
export type SymbolInfo = { name: string; description: string; digits: number; symbolId: number; path: string }
export function parseSymbols(body: Buffer): SymbolInfo[] {
  let dec: Buffer
  try {
    dec = zlibInflate(body.subarray(4))
  } catch {
    try { dec = zlibInflate(body) } catch { dec = body }
  }
  const out: SymbolInfo[] = []
  if (dec.length < 4) return out
  const r = new Reader(dec)
  const count = r.u32()
  for (let i = 0; i < count && r.remaining >= 526; i++) {
    const name = r.utf16(64)
    const description = r.utf16(128)
    const digits = r.u32()
    const symbolId = r.u32()
    const path = r.utf16(256)
    r.u32() // tradeCalcMode
    r.utf16(64) // basis
    r.u16() // sector
    out.push({ name, description, digits, symbolId, path })
  }
  return out
}

import zlib from 'zlib'
function zlibInflate(b: Buffer): Buffer {
  // probar gzip y deflate
  try { return zlib.gunzipSync(b) } catch { /* seguir */ }
  try { return zlib.inflateSync(b) } catch { /* seguir */ }
  return zlib.inflateRawSync(b)
}

// cmd 19 TRADE_EVENT: [prefix 4B][Op eco 248B][Ap 128B]
export type TradeResult = {
  retcode: number
  deal: number
  order: number
  volumeLots: number
  price: number
  comment: string
}
export function parseTradeEvent(body: Buffer): TradeResult | null {
  if (body.length < 4 + 248 + 36) return null
  const ap = body.subarray(4 + 248)
  const r = new Reader(ap)
  const retcode = r.u32()
  const deal = r.i64()
  const order = r.i64()
  const volumeLots = r.i64() / 1e8
  const price = r.f64()
  r.f64() // ...
  r.f64()
  r.f64()
  r.f64()
  let comment = ''
  try {
    if (ap.length >= 64 + 64) comment = ap.subarray(64, 128).toString('utf16le').replace(/\0.*$/, '')
  } catch { /* vacío */ }
  return { retcode, deal, order, volumeLots, price, comment }
}

export const RETCODE_OK = 10009 // TRADE_ACCEPTED
export const RETCODE_ACK = 10002

export function retcodeText(code: number): string {
  const map: Record<number, string> = {
    0: 'OK', 10002: 'Recibido (procesando)', 10004: 'REQUOTE', 10006: 'REJECT',
    10007: 'CANCEL', 10008: 'PLACED', 10009: 'EJECUTADA', 10010: 'DONE',
    10011: 'DONE_PARTIAL', 10012: 'ERROR', 10013: 'PARÁMETROS INVÁLIDOS',
    10014: 'VOLUMEN INVÁLIDO', 10015: 'PRECIO INVÁLIDO', 10016: 'STOPS INVÁLIDOS',
    10017: 'TRADING DESHABILITADO', 10018: 'MERCADO CERRADO', 10019: 'SIN DINERO',
    10020: 'PRECIO CAMBIADO', 10021: 'OFF QUOTES', 10022: 'VOLUMEN INVÁLIDO (EXP)',
    10023: 'ORDEN INVÁLIDA', 10024: 'TOO MANY REQUESTS', 10025: 'NO CHANGES',
    10026: 'SERVER DISABLES AT', 10027: 'CLIENT DISABLES AT', 10028: 'LOCKED',
    10029: 'FROZEN', 10030: 'ACCIÓN INVÁLIDA', 10031: 'INVALID EXPIRATION',
    10036: 'POSICIÓN NO EXISTE', 10038: 'CLOSE VOLUME EXCEEDS',
  }
  return map[code] ?? `código ${code}`
}

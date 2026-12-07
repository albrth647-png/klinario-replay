-- Esquema canónico de klinario-saas para D1 (SQLite).
-- Ejecutar con: npx wrangler d1 execute klinario-db --local --file=./schema.sql
-- D1 fuerza las claves foráneas por defecto; no se usa PRAGMA foreign_keys.

CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  email          TEXT UNIQUE,
  trial_ends_at  INTEGER,
  created_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS credentials (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key    BLOB NOT NULL,
  counter       INTEGER NOT NULL DEFAULT 0,
  transports    TEXT,
  created_at    INTEGER NOT NULL,
  last_used_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_credentials_user ON credentials(user_id);

CREATE TABLE IF NOT EXISTS recovery_codes (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   TEXT NOT NULL,
  used_at     INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recovery_user ON recovery_codes(user_id);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  family_id   TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  revoked_at  INTEGER,
  created_at  INTEGER NOT NULL,
  user_agent  TEXT,
  ip          TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_family ON sessions(family_id);

CREATE TABLE IF NOT EXISTS plans (
  id        TEXT PRIMARY KEY,
  dias      INTEGER NOT NULL,
  centavos  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id                    TEXT PRIMARY KEY,
  user_id               TEXT REFERENCES users(id),
  plan_id               TEXT NOT NULL REFERENCES plans(id),
  atlos_order_id        TEXT UNIQUE,
  atlos_transaction_id  TEXT UNIQUE,
  amount_centavos       INTEGER NOT NULL,
  status                TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
  ref                   TEXT,
  created_at            INTEGER NOT NULL,
  paid_at               INTEGER
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_ref ON orders(ref);

CREATE TABLE IF NOT EXISTS entitlements (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan_id     TEXT NOT NULL REFERENCES plans(id),
  status      TEXT NOT NULL
              CHECK (status IN ('active', 'trial', 'expired', 'cancelled')),
  starts_at   INTEGER NOT NULL,
  expires_at  INTEGER,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS postbacks (
  transaction_id  TEXT PRIMARY KEY,
  order_id        TEXT,
  received_at     INTEGER NOT NULL,
  payload_hash    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS referrers (
  codigo            TEXT PRIMARY KEY,
  alias             TEXT NOT NULL,
  estado            TEXT NOT NULL DEFAULT 'prueba'
                    CHECK (estado IN ('prueba', 'pago', 'suspendido')),
  modo              TEXT NOT NULL DEFAULT 'dias'
                    CHECK (modo IN ('dias', 'usdt')),
  red_pago          TEXT NOT NULL DEFAULT 'bep20',
  direccion         TEXT,
  creado            INTEGER NOT NULL,
  cambio_direccion  INTEGER
);

CREATE TABLE IF NOT EXISTS referral_touches (
  visitor_id  TEXT PRIMARY KEY,
  codigo      TEXT NOT NULL REFERENCES referrers(codigo),
  first_seen  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_touches_codigo ON referral_touches(codigo, expires_at);
CREATE INDEX IF NOT EXISTS idx_touches_expira ON referral_touches(expires_at);

CREATE TABLE IF NOT EXISTS referral_events (
  id       TEXT PRIMARY KEY,
  tipo     TEXT NOT NULL
           CHECK (tipo IN ('devengo', 'vesting', 'aplicado', 'pago', 'anulado', 'expiracion')),
  codigo   TEXT,
  ref      TEXT,
  payer    TEXT,
  ts       INTEGER NOT NULL,
  payload  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_codigo ON referral_events(codigo, ts);
CREATE INDEX IF NOT EXISTS idx_events_ref ON referral_events(ref);
CREATE INDEX IF NOT EXISTS idx_events_tipo ON referral_events(tipo, ts);
CREATE UNIQUE INDEX IF NOT EXISTS ux_devengo_payer
  ON referral_events(codigo, payer)
  WHERE tipo = 'devengo';

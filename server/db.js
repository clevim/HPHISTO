const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'hphisto.db');
const UPLOAD_DIR = path.join(path.dirname(DB_PATH), 'uploads');

function openDatabase(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  try {
    const BetterSqlite3 = require('better-sqlite3');
    return new BetterSqlite3(dbPath);
  } catch (err) {
    // Fallback para node:sqlite nativo (ex.: Node 26 sem binário nativo compatível)
    let DatabaseSync;
    try {
      ({ DatabaseSync } = require('node:sqlite'));
    } catch {
      throw err;
    }
    const raw = new DatabaseSync(dbPath);
    let txDepth = 0;

    function normalizeRun(r) {
      return {
        changes: Number(r && r.changes != null ? r.changes : 0),
        lastInsertRowid: Number(r && r.lastInsertRowid != null ? r.lastInsertRowid : 0),
      };
    }

    return {
      exec: (sql) => raw.exec(sql),
      close: () => raw.close(),
      pragma: (str, opts) => {
        if (String(str).includes('=')) {
          raw.exec(`PRAGMA ${str}`);
          return [];
        }
        const rows = raw.prepare(`PRAGMA ${str}`).all();
        if (opts && opts.simple) {
          return rows[0] ? Object.values(rows[0])[0] : undefined;
        }
        return rows;
      },
      prepare: (sql) => {
        const stmt = raw.prepare(sql);
        return {
          get: (...args) => stmt.get(...args),
          all: (...args) => stmt.all(...args),
          run: (...args) => normalizeRun(stmt.run(...args)),
        };
      },
      transaction: (fn) => (...args) => {
        const depth = txDepth + 1;
        const sp = `sp_${depth}`;
        raw.exec(depth === 1 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
        txDepth = depth;
        try {
          const out = fn(...args);
          raw.exec(depth === 1 ? 'COMMIT' : `RELEASE SAVEPOINT ${sp}`);
          return out;
        } catch (txErr) {
          try {
            raw.exec(depth === 1 ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${sp}; RELEASE SAVEPOINT ${sp}`);
          } catch { /* ignore rollback error */ }
          throw txErr;
        } finally {
          txDepth--;
        }
      },
    };
  }
}

const db = openDatabase(DB_PATH);

db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS kv (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at INTEGER DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    name          TEXT    NOT NULL DEFAULT '',
    password_hash TEXT    NOT NULL,
    created_at    INTEGER DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id         TEXT    PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS orders (
    id            TEXT    PRIMARY KEY,
    os            TEXT    NOT NULL DEFAULT '',
    customer_name TEXT    NOT NULL DEFAULT '',
    contact       TEXT    NOT NULL DEFAULT '',
    deadline      TEXT    NOT NULL DEFAULT '',
    focus         TEXT    NOT NULL DEFAULT '',
    color         TEXT    NOT NULL DEFAULT '',
    model         TEXT    NOT NULL DEFAULT '{}',
    client_id     TEXT    DEFAULT NULL,
    quote_id      TEXT    DEFAULT NULL,
    status        TEXT    NOT NULL DEFAULT 'novo',
    seen          INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER DEFAULT (unixepoch())
  );
`);

// Migração idempotente da tabela orders para campos do workflow completo
(function migrateOrders() {
  const cols = new Set(db.pragma('table_info(orders)').map(c => c.name));
  const additions = [
    ['quantity',       'INTEGER NOT NULL DEFAULT 1'],
    ['material_pref',  "TEXT NOT NULL DEFAULT ''"],
    ['notes',          "TEXT NOT NULL DEFAULT ''"],
    ['delivery_mode',  "TEXT NOT NULL DEFAULT 'retirada'"],
    ['address',        "TEXT NOT NULL DEFAULT ''"],
    ['payment_status', "TEXT NOT NULL DEFAULT 'pendente'"],
    ['payment_method', "TEXT NOT NULL DEFAULT ''"],
    ['deposit_amount', 'REAL NOT NULL DEFAULT 0'],
    ['tracking_code',  "TEXT NOT NULL DEFAULT ''"],
    ['public_token',   "TEXT NOT NULL DEFAULT ''"],
    ['file_key',       "TEXT NOT NULL DEFAULT ''"],
    ['updated_at',     'INTEGER DEFAULT 0'],
  ];
  for (const [name, def] of additions) {
    if (!cols.has(name)) {
      db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${def}`);
    }
  }

  // Backfill de public_token e updated_at em pedidos antigos
  const missingTokens = db.prepare("SELECT id, created_at FROM orders WHERE public_token IS NULL OR public_token = ''").all();
  if (missingTokens.length > 0) {
    const upd = db.prepare('UPDATE orders SET public_token = ?, updated_at = COALESCE(NULLIF(updated_at, 0), created_at, unixepoch()) WHERE id = ?');
    const tx = db.transaction((rows) => {
      for (const r of rows) {
        upd.run(crypto.randomBytes(12).toString('hex'), r.id);
      }
    });
    tx(missingTokens);
  }

  // Índices
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_client_id ON orders(client_id);
    CREATE INDEX IF NOT EXISTS idx_orders_os ON orders(os);
    CREATE INDEX IF NOT EXISTS idx_orders_token ON orders(public_token);
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  `);
})();

const _get = db.prepare('SELECT value FROM kv WHERE key = ?');
const _set = db.prepare(
  'INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, unixepoch())'
);

function emptyState() {
  return {
    printers: [], materials: [], history: [],
    schedule: [], catalog: [], clients: [], expenses: [], settings: {},
  };
}

function readState() {
  const row = _get.get('state');
  if (!row) return emptyState();
  let parsed;
  try {
    parsed = JSON.parse(row.value);
  } catch (err) {
    console.error('[hphisto] Erro ao interpretar estado JSON do SQLite:', err.message);
    throw new Error('Corrupted state JSON in database');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return emptyState();
  }
  const base = emptyState();
  return {
    printers: Array.isArray(parsed.printers) ? parsed.printers : base.printers,
    materials: Array.isArray(parsed.materials) ? parsed.materials : base.materials,
    history: Array.isArray(parsed.history) ? parsed.history : base.history,
    schedule: Array.isArray(parsed.schedule) ? parsed.schedule : base.schedule,
    catalog: Array.isArray(parsed.catalog) ? parsed.catalog : base.catalog,
    clients: Array.isArray(parsed.clients) ? parsed.clients : base.clients,
    expenses: Array.isArray(parsed.expenses) ? parsed.expenses : base.expenses,
    settings: (parsed.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings))
      ? parsed.settings : base.settings,
  };
}

function writeState(state) {
  _set.run('state', JSON.stringify(state));
}

const nextOrderOs = db.transaction(() => {
  const row = _get.get('order_seq');
  let seq = row ? Number(row.value) : 0;
  if (!Number.isFinite(seq) || seq < 1000) {
    const existing = db.prepare("SELECT os FROM orders WHERE os LIKE 'OS-%'").all();
    let maxExisting = 1000;
    for (const r of existing) {
      const m = /^OS-(\d+)$/.exec(String(r.os || ''));
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxExisting) maxExisting = n;
      }
    }
    seq = maxExisting;
  }
  const next = seq + 1;
  _set.run('order_seq', String(next));
  return 'OS-' + String(next);
});

const syncOrderSeq = db.transaction(() => {
  const row = _get.get('order_seq');
  const curSeq = (row && Number.isFinite(Number(row.value))) ? Number(row.value) : 0;
  const existing = db.prepare("SELECT os FROM orders WHERE os LIKE 'OS-%'").all();
  let maxExisting = 1000;
  for (const r of existing) {
    const m = /^OS-(\d+)$/.exec(String(r.os || ''));
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxExisting) maxExisting = n;
    }
  }
  const target = Math.max(curSeq, maxExisting, 1000);
  if (target !== curSeq) _set.run('order_seq', String(target));
  return target;
});

function ensureUploadDir() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  return UPLOAD_DIR;
}

module.exports = {
  db, readState, writeState, emptyState, nextOrderOs, syncOrderSeq,
  DB_PATH, UPLOAD_DIR, ensureUploadDir,
};

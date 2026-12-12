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

// Papéis de usuário: contas que já existiam viram admin (ninguém perde acesso na atualização)
(function migrateUsers() {
  const cols = new Set(db.pragma('table_info(users)').map(c => c.name));
  if (!cols.has('role')) db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'admin'");
})();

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
const _del = db.prepare('DELETE FROM kv WHERE key = ?');

// ── Coleções em tabelas próprias ──────────────────────────────────────────────
// Cada coleção do estúdio vive numa tabela (uma linha por item). O item inteiro fica
// em `data` (JSON) para não perder campos que o app adicionar no futuro; os campos
// usados em filtros são colunas geradas e indexadas.
// `key` é o id do item; itens sem id (ou com id repetido) recebem uma chave sintética.

const COLLECTION_TABLES = {
  printers: 'printers',
  materials: 'materials',
  history: 'quotes',
  schedule: 'jobs',
  catalog: 'catalog_items',
  clients: 'clients',
  expenses: 'expenses',
};
const COLLECTIONS = Object.keys(COLLECTION_TABLES);
const SCHEMA_VERSION = 2;

for (const table of Object.values(COLLECTION_TABLES)) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${table} (
      key         TEXT    PRIMARY KEY,
      pos         INTEGER NOT NULL DEFAULT 0,
      data        TEXT    NOT NULL CHECK (json_valid(data)),
      updated_at  INTEGER DEFAULT (unixepoch()),
      item_id     TEXT GENERATED ALWAYS AS (json_extract(data, '$.id')) VIRTUAL,
      status      TEXT GENERATED ALWAYS AS (json_extract(data, '$.status')) VIRTUAL,
      client_id   TEXT GENERATED ALWAYS AS (json_extract(data, '$.clientId')) VIRTUAL,
      printer_id  TEXT GENERATED ALWAYS AS (json_extract(data, '$.printerId')) VIRTUAL,
      material_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.materialId')) VIRTUAL
    );
    CREATE INDEX IF NOT EXISTS idx_${table}_pos ON ${table}(pos);
    CREATE INDEX IF NOT EXISTS idx_${table}_status ON ${table}(status);
    CREATE INDEX IF NOT EXISTS idx_${table}_client ON ${table}(client_id);
  `);
}

const _stmts = {};
for (const [col, table] of Object.entries(COLLECTION_TABLES)) {
  _stmts[col] = {
    all: db.prepare(`SELECT key, pos, data FROM ${table} ORDER BY pos, key`),
    get: db.prepare(`SELECT key, pos, data FROM ${table} WHERE key = ?`),
    maxPos: db.prepare(`SELECT COALESCE(MAX(pos), -1) AS m FROM ${table}`),
    upsert: db.prepare(
      `INSERT INTO ${table} (key, pos, data, updated_at) VALUES (?, ?, ?, unixepoch())
       ON CONFLICT(key) DO UPDATE SET pos = excluded.pos, data = excluded.data, updated_at = unixepoch()`
    ),
    del: db.prepare(`DELETE FROM ${table} WHERE key = ?`),
    count: db.prepare(`SELECT COUNT(*) AS c FROM ${table}`),
  };
}

function emptyState() {
  return {
    printers: [], materials: [], history: [],
    schedule: [], catalog: [], clients: [], expenses: [], settings: {},
  };
}

function itemKey(item, index, seen) {
  const id = item && (typeof item.id === 'string' || typeof item.id === 'number') ? String(item.id) : '';
  let key = id && !id.startsWith('~') ? id : `~${index}`;
  if (seen.has(key)) key = `${key}~${index}`;
  seen.add(key);
  return key;
}

function parseRow(collection, row) {
  try {
    const v = JSON.parse(row.data);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    console.error(`[hphisto] Item ilegível em ${collection} (${row.key}); ignorado`);
    return null;
  }
}

function readCollection(collection) {
  const st = _stmts[collection];
  if (!st) throw new Error(`Coleção desconhecida: ${collection}`);
  return st.all.all().map(r => parseRow(collection, r)).filter(Boolean);
}

function readSettings() {
  const row = _get.get('settings');
  if (!row) return {};
  try {
    const v = JSON.parse(row.value);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    console.error('[hphisto] Configurações ilegíveis no banco; usando padrão');
    return {};
  }
}

function readState() {
  const out = emptyState();
  for (const col of COLLECTIONS) out[col] = readCollection(col);
  out.settings = readSettings();
  return out;
}

// Grava só o que mudou: compara cada item com a linha atual (mesmo JSON e mesma posição = nada a fazer)
function writeCollectionRaw(collection, items) {
  const st = _stmts[collection];
  const current = new Map(st.all.all().map(r => [r.key, r]));
  const seen = new Set();
  const list = Array.isArray(items) ? items : [];
  let changed = 0;
  list.forEach((item, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return;
    const key = itemKey(item, i, seen);
    const data = JSON.stringify(item);
    const cur = current.get(key);
    current.delete(key);
    if (cur && cur.data === data && Number(cur.pos) === i) return;
    st.upsert.run(key, i, data);
    changed++;
  });
  for (const key of current.keys()) {
    st.del.run(key);
    changed++;
  }
  return changed;
}

const writeCollection = db.transaction((collection, items) => writeCollectionRaw(collection, items));

const writeState = db.transaction((state) => {
  const s = state || {};
  for (const col of COLLECTIONS) {
    if (Array.isArray(s[col])) writeCollectionRaw(col, s[col]);
  }
  const settings = s.settings && typeof s.settings === 'object' && !Array.isArray(s.settings) ? s.settings : {};
  const json = JSON.stringify(settings);
  const cur = _get.get('settings');
  if (!cur || cur.value !== json) _set.run('settings', json);
});

// Operações de um item só (usadas pelas rotas REST de CRUD)
function getItem(collection, id) {
  const st = _stmts[collection];
  const row = st.get.get(String(id));
  return row ? parseRow(collection, row) : null;
}

const appendItem = db.transaction((collection, item) => {
  const st = _stmts[collection];
  const key = String(item.id);
  if (st.get.get(key)) throw new Error(`Item duplicado em ${collection}: ${key}`);
  st.upsert.run(key, st.maxPos.get().m + 1, JSON.stringify(item));
  return item;
});

const replaceItem = db.transaction((collection, id, item) => {
  const st = _stmts[collection];
  const row = st.get.get(String(id));
  if (!row) return false;
  st.upsert.run(String(id), row.pos, JSON.stringify(item));
  return true;
});

// ── Migração do estado antigo (um JSON único em kv.state) para as tabelas ──────
// Roda em toda inicialização: se existir kv.state (banco antigo, ou uma versão antiga
// usada depois de atualizar), decide qual cópia é a mais recente. Nada é apagado sem backup.
const _kvRow = db.prepare('SELECT value, updated_at FROM kv WHERE key = ?');

function snapshotTables() {
  return JSON.stringify({ ...Object.fromEntries(COLLECTIONS.map(c => [c, readCollection(c)])), settings: readSettings() });
}

function newestTableWrite() {
  let max = 0;
  for (const table of Object.values(COLLECTION_TABLES)) {
    const r = db.prepare(`SELECT MAX(updated_at) AS m FROM ${table}`).get();
    if (r && Number(r.m) > max) max = Number(r.m);
  }
  const st = _kvRow.get('settings');
  if (st && Number(st.updated_at) > max) max = Number(st.updated_at);
  return max;
}

function migrateLegacyState() {
  const row = _kvRow.get('state');
  if (!row) {
    if (Number((_get.get('schema_version') || {}).value || 0) < SCHEMA_VERSION) _set.run('schema_version', String(SCHEMA_VERSION));
    return { action: 'none' };
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return db.transaction(() => {
    let parsed = null;
    try {
      parsed = JSON.parse(row.value);
    } catch (err) {
      console.error('[hphisto] Estado antigo ilegível; guardado em kv.state_legacy_corrupt:', err.message);
      _set.run('state_legacy_corrupt', row.value);
      _del.run('state');
      _set.run('schema_version', String(SCHEMA_VERSION));
      return { action: 'corrupt' };
    }
    const p = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    const legacy = {
      ...Object.fromEntries(COLLECTIONS.map(c => [c, Array.isArray(p[c]) ? p[c] : []])),
      settings: p.settings && typeof p.settings === 'object' && !Array.isArray(p.settings) ? p.settings : {},
    };
    const tablesEmpty = COLLECTIONS.every(c => _stmts[c].count.get().c === 0) && !_get.get('settings');
    const legacyNewer = Number(row.updated_at || 0) >= newestTableWrite();
    let action;
    if (tablesEmpty) {
      action = 'imported';
    } else if (legacyNewer) {
      // Ex.: voltou para uma versão antiga, usou e atualizou de novo: o kv.state é o mais recente
      _set.run(`state_tables_backup_${stamp}`, snapshotTables());
      action = 'replaced';
      console.warn(`[hphisto] kv.state é mais recente que as tabelas; tabelas anteriores guardadas em kv.state_tables_backup_${stamp}`);
    } else {
      action = 'kept';
      console.warn(`[hphisto] kv.state mais antigo que as tabelas foi ignorado e guardado em kv.state_legacy_backup_${stamp}`);
    }
    if (action !== 'kept') {
      // writeState sincroniza cada tabela com a lista (remove o que não está no kv.state)
      writeState(legacy);
      console.log(`[hphisto] Estado migrado para tabelas (backup em kv.state_legacy_backup_${stamp})`);
    }
    _set.run(`state_legacy_backup_${stamp}`, row.value);
    _del.run('state');
    _set.run('schema_version', String(SCHEMA_VERSION));
    return { action };
  })();
}
migrateLegacyState();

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
  COLLECTIONS, COLLECTION_TABLES, readCollection, writeCollection, readSettings,
  getItem, appendItem, replaceItem, migrateLegacyState,
  DB_PATH, UPLOAD_DIR, ensureUploadDir,
};

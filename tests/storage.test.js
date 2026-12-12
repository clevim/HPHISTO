const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hphisto-storage-test-'));
const DB = path.join(TEST_DIR, 'hphisto.db');

// Banco no formato antigo (tudo num JSON em kv.state), como o de quem atualiza
const Raw = require('better-sqlite3');
const legacy = {
  printers: [{ id: 'p1', name: 'Kobra' }],
  materials: [{ id: 'm1', name: 'PLA' }, { name: 'sem id' }],
  history: [{ id: 'q1', clientId: 'c1', status: 'approved' }, { id: 'q2', clientId: 'c2' }],
  schedule: [{ id: 'j1', printerId: 'p1', status: 'queued' }],
  catalog: [], clients: [{ id: 'c1' }, { id: 'c2' }], expenses: [{ id: 'e1', value: 5 }],
  settings: { laborRate: 40, chaveFutura: { a: 1 } },
};
{
  const r = new Raw(DB);
  r.exec('CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER)');
  r.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('state', JSON.stringify(legacy));
  r.close();
}
process.env.DB_PATH = DB;
const store = require('../server/db');
const { makeCRUD } = require('../server/routes/crud');

test.after(() => {
  try { store.db.close(); } catch {}
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
});

test('migra o JSON antigo para tabelas sem perder nada e guarda backup', () => {
  assert.deepEqual(store.readState(), legacy);
  const keys = store.db.prepare('SELECT key FROM kv ORDER BY key').all().map(r => r.key);
  assert.ok(keys.some(k => k.startsWith('state_legacy_backup_')));
  assert.ok(!keys.includes('state'));
  assert.equal(store.db.prepare("SELECT value FROM kv WHERE key = 'schema_version'").get().value, '2');
  // colunas geradas e indexadas
  assert.deepEqual(
    store.db.prepare("SELECT item_id FROM quotes WHERE client_id = 'c1'").all().map(r => r.item_id), ['q1']);
  assert.equal(store.db.prepare("SELECT printer_id FROM jobs").get().printer_id, 'p1');
});

test('writeState grava só o que mudou e mantém a ordem', () => {
  const s = store.readState();
  const before = store.db.prepare('SELECT key, updated_at, rowid FROM quotes ORDER BY pos').all();
  s.history = [{ id: 'q2', clientId: 'c2', note: 'editado' }, s.history[0], { id: 'q3' }];
  s.clients = [s.clients[1]];
  store.writeState(s);
  const now = store.readState();
  assert.deepEqual(now.history.map(q => q.id), ['q2', 'q1', 'q3']);
  assert.equal(now.history[0].note, 'editado');
  assert.deepEqual(now.clients, [{ id: 'c2' }]);
  assert.ok(before.length === 2);
  // salvar de novo o mesmo estado não muda nenhuma linha
  const changes = store.db.prepare('SELECT total_changes() AS c').get().c;
  store.writeState(now);
  assert.equal(store.db.prepare('SELECT total_changes() AS c').get().c, changes);
});

test('ids repetidos e itens sem id não se perdem', () => {
  store.writeCollection('catalog', [{ id: 'x', n: 1 }, { id: 'x', n: 2 }, { n: 3 }]);
  assert.deepEqual(store.readCollection('catalog'), [{ id: 'x', n: 1 }, { id: 'x', n: 2 }, { n: 3 }]);
});

test('CRUD REST usa as tabelas item a item', async () => {
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use('/c', makeCRUD('clients', 'cli_'));
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const b = `http://127.0.0.1:${srv.address().port}/c`;
  try {
    const created = await (await fetch(b, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Ana', id: 'hack' }) })).json();
    assert.match(created.id, /^cli_/);
    const upd = await (await fetch(`${b}/${created.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '1' }) })).json();
    assert.equal(upd.name, 'Ana');
    assert.equal(upd.phone, '1');
    assert.equal((await fetch(`${b}/nao-existe`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 404);
    const list = await (await fetch(b)).json();
    assert.equal(list[list.length - 1].id, created.id, 'novo item vai para o fim');
    assert.equal((await fetch(`${b}/${created.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(`${b}/${created.id}`)).status, 404);
  } finally {
    await new Promise(r => srv.close(r));
  }
});

test('kv.state mais novo que as tabelas (voltou de versão antiga) substitui, com backup das tabelas', () => {
  const newer = { ...store.readState(), clients: [{ id: 'novo-na-versao-antiga' }] };
  store.db.prepare("INSERT INTO kv (key, value, updated_at) VALUES ('state', ?, unixepoch() + 60)").run(JSON.stringify(newer));
  assert.equal(store.migrateLegacyState().action, 'replaced');
  assert.deepEqual(store.readState().clients, [{ id: 'novo-na-versao-antiga' }]);
  const keys = store.db.prepare('SELECT key FROM kv').all().map(r => r.key);
  assert.ok(keys.some(k => k.startsWith('state_tables_backup_')));
  assert.ok(!keys.includes('state'));
});

test('kv.state mais antigo que as tabelas é guardado e ignorado, sem apagar nada', () => {
  const before = store.readState();
  store.db.prepare("INSERT INTO kv (key, value, updated_at) VALUES ('state', ?, 1)").run(JSON.stringify({ clients: [] }));
  assert.equal(store.migrateLegacyState().action, 'kept');
  assert.deepEqual(store.readState(), before);
  assert.equal(store.db.prepare("SELECT COUNT(*) AS c FROM kv WHERE key = 'state'").get().c, 0);
});

test('kv.state corrompido é preservado e o app sobe com o que já tem', () => {
  const before = store.readState();
  store.db.prepare("INSERT INTO kv (key, value) VALUES ('state', '{quebrado')").run();
  assert.equal(store.migrateLegacyState().action, 'corrupt');
  assert.deepEqual(store.readState(), before);
  assert.equal(store.db.prepare("SELECT value FROM kv WHERE key = 'state_legacy_corrupt'").get().value, '{quebrado');
});

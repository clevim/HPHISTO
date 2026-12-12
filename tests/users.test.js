const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hphisto-users-test-'));
process.env.DB_PATH = path.join(TEST_DIR, 'hphisto.db');
process.env.API_TOKEN = '';
process.env.NODE_ENV = 'production';
process.env.COOKIE_SECURE = 'false';

const { createApp } = require('../server');
const { db } = require('../server/db');
const { main: resetPassword } = require('../server/reset-password');

let server;
let base;

async function call(p, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const r = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  const setCookie = r.headers.get('set-cookie');
  return { status: r.status, data, cookie: setCookie ? setCookie.split(';')[0] : null };
}

test.before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise(r => server.close(r));
  try { db.close(); } catch {}
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
});

test('gestão de usuários pelo painel e redefinição de senha via CLI', async () => {
  // Sem login: bloqueado
  assert.equal((await call('/api/users')).status, 401);

  const owner = await call('/api/auth/signup', { method: 'POST', body: { email: 'dono@forja.com', password: 'segredo1', name: 'Dono' } });
  assert.equal(owner.status, 201);
  const ck = owner.cookie;

  // Cria um colaborador pelo painel (sem precisar do API_TOKEN)
  const created = await call('/api/users', { method: 'POST', cookie: ck, body: { email: 'Ana@Forja.com', password: 'senha123', name: 'Ana' } });
  assert.equal(created.status, 201);
  assert.equal(created.data.email, 'ana@forja.com');
  assert.equal(created.data.password_hash, undefined);

  assert.equal((await call('/api/users', { method: 'POST', cookie: ck, body: { email: 'ana@forja.com', password: 'senha123' } })).status, 409);
  assert.equal((await call('/api/users', { method: 'POST', cookie: ck, body: { email: 'x@y.z', password: '123' } })).status, 400);

  const list = await call('/api/users', { cookie: ck });
  assert.equal(list.data.length, 2);
  assert.equal(list.data.find(u => u.isMe).email, 'dono@forja.com');

  // Ana entra; o dono redefine a senha dela e a sessão dela cai
  const anaLogin = await call('/api/auth/login', { method: 'POST', body: { email: 'ana@forja.com', password: 'senha123' } });
  assert.equal(anaLogin.status, 200);
  assert.equal((await call('/api/state', { cookie: anaLogin.cookie })).status, 200);
  assert.equal((await call(`/api/users/${created.data.id}/password`, { method: 'POST', cookie: ck, body: { password: 'nova-senha' } })).status, 200);
  assert.equal((await call('/api/state', { cookie: anaLogin.cookie })).status, 401);
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'ana@forja.com', password: 'nova-senha' } })).status, 200);

  // Não remove a si mesmo; remove a Ana
  const meId = list.data.find(u => u.isMe).id;
  assert.equal((await call(`/api/users/${meId}`, { method: 'DELETE', cookie: ck })).status, 409);
  assert.equal((await call(`/api/users/${created.data.id}`, { method: 'DELETE', cookie: ck })).status, 200);
  assert.equal((await call('/api/users', { cookie: ck })).data.length, 1);
  assert.equal((await call('/api/users/999', { method: 'DELETE', cookie: ck })).status, 404);

  // CLI: redefine a senha do dono e derruba as sessões
  const log = console.log; const err = console.error;
  console.log = () => {}; console.error = () => {};
  try {
    assert.equal(resetPassword([]), 1);
    assert.equal(resetPassword(['ninguem@x.com']), 1);
    assert.equal(resetPassword(['dono@forja.com', 'recuperada1']), 0);
  } finally { console.log = log; console.error = err; }
  assert.equal((await call('/api/users', { cookie: ck })).status, 401);
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'dono@forja.com', password: 'recuperada1' } })).status, 200);
});

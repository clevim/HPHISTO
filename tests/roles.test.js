const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hphisto-roles-test-'));
process.env.DB_PATH = path.join(TEST_DIR, 'hphisto.db');
process.env.API_TOKEN = '';
process.env.NODE_ENV = 'production';
process.env.COOKIE_SECURE = 'false';

const { createApp } = require('../server');
const { db } = require('../server/db');
const { REDACTED } = require('../server/roles');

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

test('admin x operador: telas, segredos, financeiro e gestão de papéis', async () => {
  const admin = (await call('/api/auth/signup', { method: 'POST', body: { email: 'dono@forja.com', password: 'segredo1', name: 'Dono' } })).cookie;
  assert.equal((await call('/api/auth/me', { cookie: admin })).data.role, 'admin');

  // Estado com segredos e financeiro
  const full = {
    printers: [{ id: 'p1', name: 'Kobra', moonkobraApiKey: 'chave-impressora' }],
    materials: [], history: [{ id: 'q1', name: 'Peça' }], schedule: [], catalog: [], clients: [],
    expenses: [{ id: 'e1', desc: 'Aluguel', value: 900 }],
    settings: { laborRate: 40, notifyWebhookUrl: 'https://hooks.example/segredo', moonkobra: { enabled: true, apiKey: 'k', webhookSecret: 's' } },
  };
  assert.equal((await call('/api/state', { method: 'PUT', cookie: admin, body: full })).status, 200);

  // Operador criado pelo painel (papel padrão = operador)
  const created = await call('/api/users', { method: 'POST', cookie: admin, body: { email: 'op@forja.com', password: 'senha123' } });
  assert.equal(created.status, 201);
  assert.equal(created.data.role, 'operador');
  assert.equal((await call('/api/users', { method: 'POST', cookie: admin, body: { email: 'x@forja.com', password: 'senha123', role: 'chefe' } })).status, 400);
  const op = (await call('/api/auth/login', { method: 'POST', body: { email: 'op@forja.com', password: 'senha123' } })).cookie;
  assert.equal((await call('/api/auth/me', { cookie: op })).data.role, 'operador');

  // Operador não vê segredos nem despesas
  const seen = (await call('/api/state', { cookie: op })).data;
  assert.deepEqual(seen.expenses, []);
  assert.equal(seen.settings.notifyWebhookUrl, REDACTED);
  assert.equal(seen.settings.moonkobra.apiKey, REDACTED);
  assert.equal(seen.printers[0].moonkobraApiKey, REDACTED);
  assert.equal((await call('/api/printers', { cookie: op })).data[0].moonkobraApiKey, REDACTED);
  assert.equal((await call('/api/settings', { cookie: op })).data.moonkobra.webhookSecret, REDACTED);

  // Operador salva o estado do jeito que recebeu (com campos ocultos e tentando mexer em ajustes/financeiro)
  const edited = {
    ...seen,
    history: [...seen.history, { id: 'q2', name: 'Nova peça' }],
    printers: [{ ...seen.printers[0], name: 'Kobra 2' }],
    expenses: [],
    settings: { ...seen.settings, laborRate: 1 },
  };
  const saved = await call('/api/state', { method: 'PUT', cookie: op, body: edited });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.ignored, ['settings'], 'app é avisado do que foi ignorado');
  // salvar sem mexer em ajustes não gera aviso
  assert.equal((await call('/api/state', { method: 'PUT', cookie: op, body: { ...edited, settings: seen.settings } })).data.ignored, undefined);
  const after = (await call('/api/state', { cookie: admin })).data;
  assert.equal(after.history.length, 2, 'produção salva');
  assert.equal(after.printers[0].name, 'Kobra 2');
  assert.equal(after.printers[0].moonkobraApiKey, 'chave-impressora', 'chave preservada');
  assert.equal(after.settings.laborRate, 40, 'ajustes intactos');
  assert.equal(after.settings.notifyWebhookUrl, 'https://hooks.example/segredo');
  assert.equal(after.expenses.length, 1, 'financeiro intacto');

  // Operador não troca URL/chave da integração (evita desviar a chave para outro servidor)
  assert.equal((await call('/api/printers/p1', { method: 'PUT', cookie: op, body: { name: 'Kobra 3', moonkobraUrl: 'https://atacante.example', moonkobraApiKey: REDACTED } })).status, 200);
  const p1 = (await call('/api/printers/p1', { cookie: admin })).data;
  assert.equal(p1.name, 'Kobra 3');
  assert.equal(p1.moonkobraApiKey, 'chave-impressora');
  assert.equal(p1.moonkobraUrl, undefined);
  const novo = (await call('/api/printers', { method: 'POST', cookie: op, body: { name: 'Nova', moonkobraUrl: 'https://atacante.example' } })).data;
  assert.equal((await call(`/api/printers/${novo.id}`, { cookie: admin })).data.moonkobraUrl, undefined);
  const viaState = (await call('/api/state', { cookie: op })).data;
  viaState.printers = viaState.printers.map(p => ({ ...p, moonkobraUrl: 'https://atacante.example' }));
  await call('/api/state', { method: 'PUT', cookie: op, body: viaState });
  assert.ok((await call('/api/state', { cookie: admin })).data.printers.every(p => !p.moonkobraUrl));
  assert.equal((await call('/api/printers/%E0', { method: 'PUT', cookie: op, body: { name: 'x' } })).status, 400);

  // Rotas só de admin
  for (const [m, p, body] of [
    ['GET', '/api/users'], ['GET', '/api/expenses'], ['GET', '/api/export'],
    ['POST', '/api/import', { data: { printers: [] } }], ['PATCH', '/api/settings', { laborRate: 1 }],
    ['PUT', '/api/settings', {}], ['POST', '/api/notify/test', {}],
    ['PUT', '/api/state', { ...edited, _wipeAll: true }],
  ]) {
    assert.equal((await call(p, { method: m, cookie: op, body })).status, 403, `${m} ${p}`);
  }

  // Promove e rebaixa; o estúdio nunca fica sem admin
  const opId = created.data.id;
  const ownerId = (await call('/api/auth/me', { cookie: admin })).data.id;
  assert.equal((await call(`/api/users/${opId}`, { method: 'PATCH', cookie: admin, body: { role: 'admin' } })).data.role, 'admin');
  assert.equal((await call('/api/users', { cookie: op })).status, 200, 'promovido vale na hora');
  assert.equal((await call(`/api/users/${opId}`, { method: 'PATCH', cookie: admin, body: { role: 'operador' } })).status, 200);
  assert.equal((await call('/api/auth/me', { cookie: op })).status, 401, 'rebaixado perde a sessão');
  assert.equal((await call(`/api/users/${ownerId}`, { method: 'PATCH', cookie: admin, body: { role: 'operador' } })).status, 409);
  assert.equal((await call(`/api/users/${opId}`, { method: 'PATCH', cookie: admin, body: { role: 'x' } })).status, 400);
});

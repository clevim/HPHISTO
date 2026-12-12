const express = require('express');
const { db, readState, writeState } = require('../db');
const { safeMaterialCapacity, deductJobStock, syncOrderAfterJobDone } = require('../stock');
const { sendNotification } = require('../notify');
const { makeCRUD, uid, isPlainObject } = require('./crud');
const { validateSettings } = require('../settings');
const { isAdmin, requireAdmin } = require('../auth');
const { redactSettings, redactPrinter, lockPrinterFields } = require('../roles');

const router = express.Router();

// ── Impressoras ───────────────────────────────────────────────────────────────

const printers = makeCRUD('printers', 'prn_');

printers.post('/:id/duplicate', (req, res) => {
  const state = readState();
  const orig = (state.printers || []).find(p => p.id === req.params.id);
  if (!orig) return res.status(404).json({ error: 'Not found' });
  const copy = {
    ...orig,
    id: uid('prn_'),
    name: `${orig.name || 'Impressora'} (cópia)`.trim(),
    createdAt: Date.now(),
  };
  state.printers.push(copy);
  writeState(state);
  res.status(201).json(copy);
});

// Operador não recebe a chave MoonKobra das impressoras e não altera URL/chave de integração
router.use('/printers', (req, res, next) => {
  if (isAdmin(req)) return next();
  if (isPlainObject(req.body) && req.method !== 'GET') {
    let id = '';
    try { id = decodeURIComponent(req.path.split('/')[1] || ''); } catch { return res.status(400).json({ error: 'Id inválido' }); }
    const old = id ? (readState().printers || []).find(p => p && p.id === id) : null;
    req.body = lockPrinterFields(req.body, old);
  }
  const json = res.json.bind(res);
  res.json = (v) => json(Array.isArray(v) ? v.map(redactPrinter) : redactPrinter(v));
  next();
}, printers);

// ── Materiais ─────────────────────────────────────────────────────────────────

const materials = makeCRUD('materials', 'mat_');

materials.post('/:id/duplicate', (req, res) => {
  const state = readState();
  const orig = (state.materials || []).find(m => m.id === req.params.id);
  if (!orig) return res.status(404).json({ error: 'Not found' });
  const copy = {
    ...orig,
    id: uid('mat_'),
    name: `${orig.name || 'Material'} (cópia)`.trim(),
    createdAt: Date.now(),
  };
  state.materials.push(copy);
  writeState(state);
  res.status(201).json(copy);
});

// POST /api/materials/:id/consume  { grams: number }
materials.post('/:id/consume', (req, res) => {
  const grams = Number(req.body?.grams);
  if (!Number.isFinite(grams) || grams <= 0) {
    return res.status(400).json({ error: '"grams" deve ser um número positivo' });
  }
  const state = readState();
  const mat = (state.materials || []).find(m => m && m.id === req.params.id);
  if (!mat) return res.status(404).json({ error: 'Not found' });
  const { total } = safeMaterialCapacity(mat);
  const hasRem = mat.remainingG !== '' && mat.remainingG != null && Number.isFinite(Number(mat.remainingG));
  const current = hasRem ? Number(mat.remainingG) : total;
  mat.remainingG = Math.max(0, +(current - grams).toFixed(2));
  writeState(state);
  res.json(mat);
});

// POST /api/materials/:id/refill — adiciona um rolo
materials.post('/:id/refill', (req, res) => {
  const state = readState();
  const mat = (state.materials || []).find(m => m && m.id === req.params.id);
  if (!mat) return res.status(404).json({ error: 'Not found' });
  const { spoolWeight, spools: prevSpools, total: prevTotal } = safeMaterialCapacity(mat);
  const hasRem = mat.remainingG !== '' && mat.remainingG != null && Number.isFinite(Number(mat.remainingG));
  const prevRem = hasRem ? Number(mat.remainingG) : prevTotal;
  mat.spools = prevSpools + 1;
  mat.remainingG = +(Math.max(0, prevRem) + spoolWeight).toFixed(2);
  writeState(state);
  res.json(mat);
});

router.use('/materials', materials);

// ── Orçamentos (Histórico) ────────────────────────────────────────────────────

router.use('/quotes', makeCRUD('history', 'q_'));

// ── Despesas / Fluxo de Caixa ─────────────────────────────────────────────────

router.use('/expenses', requireAdmin, makeCRUD('expenses', 'exp_'));

// ── Agenda (Jobs) ─────────────────────────────────────────────────────────────

const jobs = makeCRUD('schedule', 'job_');

// POST /api/jobs/:id/complete — conclui e dá baixa idempotente no filamento
jobs.post('/:id/complete', (req, res) => {
  const job = db.transaction(() => {
    const state = readState();
    const target = (state.schedule || []).find(j => j && j.id === req.params.id);
    if (!target) return null;
    target.status = 'done';
    target.doneAt = target.doneAt || Date.now();
    target.serverUpdatedAt = Date.now();
    deductJobStock(state, target, req.body?.actualGrams);
    syncOrderAfterJobDone(state, target);
    writeState(state);
    return target;
  })();
  if (!job) return res.status(404).json({ error: 'Not found' });
  res.json(job);
});

// POST /api/jobs/:id/status — muda status livremente
jobs.post('/:id/status', (req, res) => {
  const status = req.body?.status;
  const valid = ['queued', 'printing', 'done', 'failed'];
  if (!valid.includes(status)) {
    return res.status(400).json({ error: `status deve ser: ${valid.join(', ')}` });
  }
  const job = db.transaction(() => {
    const state = readState();
    const target = (state.schedule || []).find(j => j && j.id === req.params.id);
    if (!target) return null;
    target.status = status;
    target.serverUpdatedAt = Date.now();
    if (status === 'done') {
      target.doneAt = target.doneAt || Date.now();
      deductJobStock(state, target, req.body?.actualGrams);
      syncOrderAfterJobDone(state, target);
    }
    writeState(state);
    return target;
  })();
  if (!job) return res.status(404).json({ error: 'Not found' });
  res.json(job);
});

router.use('/jobs', jobs);

// ── Catálogo de produtos ──────────────────────────────────────────────────────

router.use('/catalog', makeCRUD('catalog', 'prod_'));

// ── Clientes ──────────────────────────────────────────────────────────────────

const _clearClientFromOrders = db.prepare('UPDATE orders SET client_id = NULL WHERE client_id = ?');

const clients = makeCRUD('clients', 'cli_', {
  onDelete: (clientId, state) => {
    state.history = (state.history || []).map(q =>
      q.clientId === clientId ? { ...q, clientId: null } : q
    );
    state.schedule = (state.schedule || []).map(j =>
      j.clientId === clientId ? { ...j, clientId: null } : j
    );
    _clearClientFromOrders.run(clientId);
  },
});

// GET /api/clients/:id/quotes — orçamentos do cliente
clients.get('/:id/quotes', (req, res) => {
  const state = readState();
  if (!(state.clients || []).find(c => c.id === req.params.id)) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.json((state.history || []).filter(q => q.clientId === req.params.id));
});

router.use('/clients', clients);

// ── Configurações ─────────────────────────────────────────────────────────────

router.get('/settings', (req, res) => {
  const s = readState().settings || {};
  res.json(isAdmin(req) ? s : redactSettings(s));
});

router.patch('/settings', requireAdmin, (req, res) => {
  if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Payload inválido' });
  const state = readState();
  const merged = { ...(state.settings || {}), ...req.body };
  const err = validateSettings(merged);
  if (err) return res.status(400).json({ error: err });
  state.settings = merged;
  writeState(state);
  res.json(state.settings);
});

router.put('/settings', requireAdmin, (req, res) => {
  if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Payload inválido' });
  const err = validateSettings(req.body);
  if (err) return res.status(400).json({ error: err });
  const state = readState();
  state.settings = req.body;
  writeState(state);
  res.json(state.settings);
});

// ── Teste de Notificações (Discord / Telegram / ntfy / Webhook) ───────────────

router.post('/notify/test', requireAdmin, async (req, res) => {
  const state = readState();
  const url = String(req.body?.url || state.settings?.notifyWebhookUrl || '').trim();
  const result = await sendNotification(
    url,
    'Teste de alerta HΦSTO',
    'Conexão de notificações configurada com sucesso!',
    'test',
    { ok: true }
  );
  res.status(result.ok ? 200 : 400).json(result);
});

module.exports = router;

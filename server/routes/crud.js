const express = require('express');
const crypto = require('crypto');
const { db, readState, writeState } = require('../db');

function uid(prefix) {
  return prefix + crypto.randomBytes(6).toString('hex');
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function firstQuery(v) {
  return Array.isArray(v) ? v[0] : v;
}

// Factory de CRUD genérico para qualquer coleção do estado (kv store)
function makeCRUD(collection, idPrefix, opts = {}) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const state = readState();
    let items = state[collection] || [];
    const status = firstQuery(req.query.status);
    const printerId = firstQuery(req.query.printerId);
    const materialId = firstQuery(req.query.materialId);
    const clientId = firstQuery(req.query.clientId);
    if (status)     items = items.filter(x => x.status     === status);
    if (printerId)  items = items.filter(x => x.printerId  === printerId);
    if (materialId) items = items.filter(x => x.materialId === materialId);
    if (clientId)   items = items.filter(x => x.clientId   === clientId);
    res.json(items);
  });

  router.get('/:id', (req, res) => {
    const item = (readState()[collection] || []).find(x => x.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  });

  router.post('/', (req, res) => {
    if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Payload inválido' });
    const state = readState();
    const body = { ...req.body };
    delete body.id;
    const item = { ...body, id: uid(idPrefix), createdAt: Date.now() };
    state[collection] = [...(state[collection] || []), item];
    writeState(state);
    res.status(201).json(item);
  });

  router.put('/:id', (req, res) => {
    if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Payload inválido' });
    const state = readState();
    const list = state[collection] || [];
    const idx = list.findIndex(x => x.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });
    const body = { ...req.body };
    delete body.id;
    delete body.createdAt;
    list[idx] = { ...list[idx], ...body, id: req.params.id };
    state[collection] = list;
    writeState(state);
    res.json(list[idx]);
  });

  router.delete('/:id', (req, res) => {
    const deleted = db.transaction(() => {
      const state = readState();
      const before = (state[collection] || []).length;
      state[collection] = (state[collection] || []).filter(x => x && x.id !== req.params.id);
      if (state[collection].length === before) return false;
      if (typeof opts.onDelete === 'function') opts.onDelete(req.params.id, state);
      writeState(state);
      return true;
    })();
    if (!deleted) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  });

  return router;
}

module.exports = { makeCRUD, uid, isPlainObject };

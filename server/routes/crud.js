const express = require('express');
const crypto = require('crypto');
const { db, readState, writeState, readCollection, getItem, appendItem, replaceItem } = require('../db');

function uid(prefix) {
  return prefix + crypto.randomBytes(6).toString('hex');
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function firstQuery(v) {
  return Array.isArray(v) ? v[0] : v;
}

// Factory de CRUD genérico para qualquer coleção do estúdio (uma tabela por coleção)
function makeCRUD(collection, idPrefix, opts = {}) {
  const router = express.Router();

  router.get('/', (req, res) => {
    let items = readCollection(collection);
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
    const item = getItem(collection, req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  });

  router.post('/', (req, res) => {
    if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Payload inválido' });
    const body = { ...req.body };
    delete body.id;
    const item = appendItem(collection, { ...body, id: uid(idPrefix), createdAt: Date.now() });
    res.status(201).json(item);
  });

  router.put('/:id', (req, res) => {
    if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Payload inválido' });
    const body = { ...req.body };
    delete body.id;
    delete body.createdAt;
    const updated = db.transaction(() => {
      const cur = getItem(collection, req.params.id);
      if (!cur) return null;
      const next = { ...cur, ...body, id: req.params.id };
      replaceItem(collection, req.params.id, next);
      return next;
    })();
    if (!updated) return res.status(404).json({ error: 'Not found' });
    res.json(updated);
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

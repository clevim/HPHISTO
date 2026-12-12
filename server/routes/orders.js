const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db, readState, writeState, nextOrderOs, UPLOAD_DIR, ensureUploadDir } = require('../db');
const { auth, orderLimiter } = require('../auth');
const { notifyEvent } = require('../notify');

const VALID_ORDER_STATUSES = new Set([
  'novo', 'em_analise', 'orcado', 'aguardando_aprovacao',
  'aprovado', 'em_producao', 'pos_processamento', 'pronto',
  'entregue', 'cancelado',
]);

const LEGACY_STATUS_MAP = Object.assign(Object.create(null), {
  producao: 'em_producao',
  em_andamento: 'em_producao',
  aguardando: 'aguardando_aprovacao',
  concluido: 'entregue',
  feito: 'entregue',
});

const VALID_PAYMENT_STATUSES = new Set(['pendente', 'sinal_pago', 'pago', 'reembolsado']);
const VALID_DELIVERY_MODES = new Set(['retirada', 'entrega']);
const ALLOWED_EXTS = new Set(['.stl', '.3mf', '.obj', '.gcode', '.gco', '.g', '.zip']);

function normalizeOrderStatus(st) {
  if (!st || typeof st !== 'string') return 'novo';
  if (VALID_ORDER_STATUSES.has(st)) return st;
  return Object.prototype.hasOwnProperty.call(LEGACY_STATUS_MAP, st) ? LEGACY_STATUS_MAP[st] : 'novo';
}

function normContact(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('@')) return s.replace(/\s+/g, '');
  let digits = s.replace(/\D/g, '');
  if (digits.length >= 12 && digits.startsWith('55')) digits = digits.slice(2);
  return digits || s.replace(/\s+/g, '');
}

function safeModelMeta(rawJson) {
  try {
    const obj = JSON.parse(rawJson || '{}');
    return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
  } catch {
    return {};
  }
}

function formatOrderRow(r) {
  const modelObj = safeModelMeta(r.model);
  const hasLegacyData = typeof modelObj.data === 'string' && modelObj.data.startsWith('data:');
  const hasFile = !!(r.file_key || hasLegacyData);
  // Nunca envia base64 gigante no GET /api/orders
  const cleanModel = {
    mode: modelObj.mode || (r.file_key ? 'file' : 'link'),
    value: modelObj.value || '',
    size: Number(modelObj.size) || 0,
    hasFile,
    fileUrl: hasFile ? `/api/orders/${encodeURIComponent(r.id)}/file` : null,
  };
  return {
    id: r.id,
    os: r.os,
    name: r.customer_name,
    contact: r.contact,
    deadline: r.deadline || '',
    focus: r.focus || '',
    color: r.color || '',
    quantity: Number(r.quantity) || 1,
    materialPref: r.material_pref || '',
    notes: r.notes || '',
    deliveryMode: r.delivery_mode || 'retirada',
    address: r.address || '',
    paymentStatus: r.payment_status || 'pendente',
    paymentMethod: r.payment_method || '',
    depositAmount: Number(r.deposit_amount) || 0,
    trackingCode: r.tracking_code || '',
    publicToken: r.public_token || '',
    model: cleanModel,
    clientId: r.client_id,
    quoteId: r.quote_id,
    status: normalizeOrderStatus(r.status),
    seen: !!r.seen,
    createdAt: (r.created_at || 0) * 1000,
    updatedAt: (r.updated_at || r.created_at || 0) * 1000,
  };
}

function safeUploadPath(fileKey) {
  if (!fileKey || typeof fileKey !== 'string') return null;
  if (fileKey === '.' || fileKey === '..' || fileKey.includes('/') || fileKey.includes('\\')) return null;
  const base = path.basename(fileKey);
  if (!base || base === '.' || base === '..' || base !== fileKey) return null;
  return path.join(UPLOAD_DIR, base);
}

function isRegularFile(p) {
  try {
    return !!p && fs.existsSync(p) && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

let _lastPruneAt = 0;
function pruneOrphanUploads(maxAgeMs = 24 * 60 * 60 * 1000) {
  const now = Date.now();
  if (now - _lastPruneAt < 60 * 60 * 1000) return;
  _lastPruneAt = now;
  try {
    ensureUploadDir();
    const files = fs.readdirSync(UPLOAD_DIR);
    if (!files.length) return;
    const used = new Set(
      db.prepare("SELECT file_key FROM orders WHERE file_key IS NOT NULL AND file_key != ''")
        .all().map(r => r.file_key)
    );
    for (const f of files) {
      if (used.has(f)) continue;
      const full = path.join(UPLOAD_DIR, f);
      try {
        const st = fs.statSync(full);
        if (st.isFile() && (now - st.mtimeMs) > maxAgeMs) fs.unlinkSync(full);
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

function buildContentDisposition(rawName) {
  let clean = path.basename(String(rawName || 'modelo.stl').replace(/[\r\n]/g, ' ').trim()) || 'modelo.stl';
  if (typeof clean.toWellFormed === 'function') clean = clean.toWellFormed();
  const ascii = clean.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || 'modelo.stl';
  let encoded = ascii;
  try { encoded = encodeURIComponent(clean); } catch { encoded = encodeURIComponent(ascii); }
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

const router = express.Router();

// POST /api/orders/upload — upload binário público do arquivo 3D / G-code (até 25 MB)
router.post(
  '/upload',
  orderLimiter,
  express.raw({ limit: '25mb', type: '*/*' }),
  (req, res) => {
    const rawName = String(req.headers['x-filename'] || req.headers['x-file-name'] || 'modelo.stl');
    let decodedName = rawName;
    try { decodedName = decodeURIComponent(rawName); } catch { /* keep raw */ }
    const baseRaw = path.basename(decodedName).replace(/[^\w.\- ()+]/g, '_') || 'modelo.stl';
    const ext = path.extname(baseRaw).toLowerCase();
    const stem = (ext ? baseRaw.slice(0, -ext.length) : baseRaw).slice(0, Math.max(1, 140 - ext.length));
    const cleanName = stem + ext;
    if (!ALLOWED_EXTS.has(ext)) {
      return res.status(400).json({ error: `Formato não suportado (${ext || 'sem extensão'}). Envie STL, 3MF, OBJ, GCODE ou ZIP.` });
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'Arquivo vazio' });
    }
    ensureUploadDir();
    pruneOrphanUploads();
    const fileKey = `ord_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, fileKey), req.body);
    res.status(201).json({ fileKey, name: cleanName, size: req.body.length });
  }
);

const _insertOrder = db.prepare(`
  INSERT INTO orders (
    id, os, customer_name, contact, deadline, focus, color, model,
    client_id, status, seen, quantity, material_pref, notes, delivery_mode,
    address, public_token, file_key, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'novo', 0, ?, ?, ?, ?, ?, ?, ?, unixepoch())
`);

// POST é público — cliente envia pedido pelo balcão sem autenticação
router.post('/', orderLimiter, express.json({ limit: '6mb' }), (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Payload inválido' });
  }
  const { name, contact, deadline, focus, color, model, quantity, materialPref, notes, deliveryMode, address } = body;

  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
    return res.status(400).json({ error: 'nome é obrigatório (máx. 120 caracteres)' });
  }
  if (typeof contact !== 'string' || !contact.trim() || contact.trim().length > 120) {
    return res.status(400).json({ error: 'contato é obrigatório (máx. 120 caracteres)' });
  }

  const cleanName = name.trim();
  const cleanContact = contact.trim();
  const cleanDeadline = typeof deadline === 'string' ? deadline.trim().slice(0, 32) : '';
  const cleanFocus = typeof focus === 'string' ? focus.trim().slice(0, 32) : '';
  const cleanColor = typeof color === 'string' ? color.trim().slice(0, 64) : '';
  const cleanMatPref = typeof materialPref === 'string' ? materialPref.trim().slice(0, 80) : '';
  const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 1000) : '';
  const cleanDelivery = VALID_DELIVERY_MODES.has(deliveryMode) ? deliveryMode : 'retirada';
  const cleanAddress = typeof address === 'string' ? address.trim().slice(0, 300) : '';
  const cleanQty = Math.max(1, Math.min(10000, Math.round(Number(quantity) || 1)));

  let fileKey = '';
  let modelObj = { mode: 'link', value: '', size: 0 };

  if (model && typeof model === 'object' && !Array.isArray(model)) {
    const mode = model.mode === 'file' ? 'file' : 'link';
    let value = typeof model.value === 'string' ? model.value.trim().slice(0, 500) : '';
    if (mode === 'link' && value && !/^https?:\/\//i.test(value) && /^[a-z0-9.-]+\.[a-z]{2,}/i.test(value)) {
      value = 'https://' + value;
    }
    const size = Math.max(0, Number(model.size) || 0);
    modelObj = { mode, value, size };

    if (mode === 'file') {
      if (typeof model.fileKey === 'string' && model.fileKey) {
        const candidate = safeUploadPath(model.fileKey);
        if (!isRegularFile(candidate)) {
          return res.status(400).json({ error: 'Arquivo enviado não encontrado ou expirado. Envie novamente.' });
        }
        const safeKey = path.basename(candidate);
        const alreadyUsed = db.prepare('SELECT id FROM orders WHERE file_key = ?').get(safeKey);
        if (alreadyUsed) {
          return res.status(409).json({ error: 'Arquivo já vinculado a outro pedido.' });
        }
        fileKey = safeKey;
      } else if (typeof model.data === 'string' && model.data.startsWith('data:')) {
        // Suporte retrocompatível a upload inline base64 -> salva em disco
        const comma = model.data.indexOf(',');
        if (comma > 0) {
          const b64 = model.data.slice(comma + 1);
          const buf = Buffer.from(b64, 'base64');
          const ext = path.extname(value).toLowerCase();
          const safeExt = ALLOWED_EXTS.has(ext) ? ext : '.stl';
          if (buf.length > 0 && buf.length <= 25 * 1024 * 1024) {
            ensureUploadDir();
            fileKey = `ord_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${safeExt}`;
            fs.writeFileSync(path.join(UPLOAD_DIR, fileKey), buf);
            modelObj.size = buf.length;
          }
        }
      }
    }
  }

  const id = `ord_${crypto.randomBytes(6).toString('hex')}`;
  const publicToken = crypto.randomBytes(12).toString('hex');

  const createTx = db.transaction(() => {
    const os = nextOrderOs();
    const state = readState();
    const targetContact = normContact(cleanContact);
    const existing = (state.clients || []).find(c => c && c.contact && normContact(c.contact) === targetContact);
    let clientId = existing ? existing.id : null;

    if (!clientId) {
      clientId = `cli_${crypto.randomBytes(6).toString('hex')}`;
      state.clients = [
        { id: clientId, name: cleanName, contact: cleanContact, notes: '', createdAt: Date.now(), fromOrder: true },
        ...(state.clients || []),
      ];
      writeState(state);
    }

    _insertOrder.run(
      id, os, cleanName, cleanContact, cleanDeadline, cleanFocus, cleanColor,
      JSON.stringify(modelObj), clientId, cleanQty, cleanMatPref, cleanNotes,
      cleanDelivery, cleanAddress, publicToken, fileKey
    );

    return { id, os, publicToken };
  });

  const created = createTx();
  notifyEvent('new_order', {
    os: created.os,
    name: cleanName,
    item: modelObj.value || created.os,
    qty: cleanQty,
  });
  res.status(201).json({
    id: created.id,
    os: created.os,
    trackUrl: `/acompanhar/${encodeURIComponent(created.os)}?k=${encodeURIComponent(created.publicToken)}`,
  });
});

// Todas as rotas abaixo requerem autenticação
router.use(auth);

router.get('/', (req, res) => {
  const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const limit = req.query.limit != null ? Math.max(1, Math.min(1000, Number(req.query.limit) || 100)) : 500;
  const offset = req.query.offset != null ? Math.max(0, Number(req.query.offset) || 0) : 0;

  let rows;
  if (rawStatus) {
    const canonical = VALID_ORDER_STATUSES.has(rawStatus)
      ? rawStatus
      : (Object.prototype.hasOwnProperty.call(LEGACY_STATUS_MAP, rawStatus) ? LEGACY_STATUS_MAP[rawStatus] : null);
    if (!canonical) {
      return res.status(400).json({ error: 'status de filtro inválido' });
    }
    const matchingStatuses = [canonical];
    for (const [alias, target] of Object.entries(LEGACY_STATUS_MAP)) {
      if (target === canonical) matchingStatuses.push(alias);
    }
    const placeholders = matchingStatuses.map(() => '?').join(', ');
    rows = db.prepare(
      `SELECT * FROM orders WHERE status IN (${placeholders}) ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).all(...matchingStatuses, limit, offset);
  } else {
    rows = db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT ? OFFSET ?').all(limit, offset);
  }
  res.json(rows.map(formatOrderRow));
});

router.get('/:id/file', (req, res) => {
  const row = db.prepare('SELECT id, model, file_key FROM orders WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  const modelObj = safeModelMeta(row.model);
  const disposition = buildContentDisposition(modelObj.value || 'modelo.stl');

  const diskPath = safeUploadPath(row.file_key);
  if (isRegularFile(diskPath)) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', disposition);
    return res.sendFile(path.resolve(diskPath));
  }

  // Fallback legado: data URL embutida no JSON
  if (typeof modelObj.data === 'string' && modelObj.data.startsWith('data:')) {
    const comma = modelObj.data.indexOf(',');
    if (comma > 0) {
      const buf = Buffer.from(modelObj.data.slice(comma + 1), 'base64');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', disposition);
      return res.send(buf);
    }
  }

  res.status(404).json({ error: 'Arquivo não encontrado' });
});

router.patch('/:id', express.json({ limit: '1mb' }), (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Payload inválido' });
  }
  const {
    status, seen, quoteId, clientId,
    paymentStatus, paymentMethod, depositAmount,
    trackingCode, notes, deadline, quantity,
  } = body;

  const sets = [];
  const params = [];

  if (status !== undefined) {
    const mapped = LEGACY_STATUS_MAP[status] || status;
    if (!VALID_ORDER_STATUSES.has(mapped)) {
      return res.status(400).json({ error: `status inválido. Valores aceitos: ${[...VALID_ORDER_STATUSES].join(', ')}` });
    }
    sets.push('status = ?');
    params.push(mapped);
  }
  if (seen !== undefined) {
    sets.push('seen = ?');
    params.push(seen ? 1 : 0);
  }
  if (quoteId !== undefined) {
    if (quoteId !== null && typeof quoteId !== 'string') return res.status(400).json({ error: 'quoteId inválido' });
    sets.push('quote_id = ?');
    params.push(quoteId);
  }
  if (clientId !== undefined) {
    if (clientId !== null && typeof clientId !== 'string') return res.status(400).json({ error: 'clientId inválido' });
    sets.push('client_id = ?');
    params.push(clientId);
  }
  if (paymentStatus !== undefined) {
    if (!VALID_PAYMENT_STATUSES.has(paymentStatus)) {
      return res.status(400).json({ error: `paymentStatus inválido: ${[...VALID_PAYMENT_STATUSES].join(', ')}` });
    }
    sets.push('payment_status = ?');
    params.push(paymentStatus);
  }
  if (paymentMethod !== undefined) {
    sets.push('payment_method = ?');
    params.push(String(paymentMethod || '').slice(0, 60));
  }
  if (depositAmount !== undefined) {
    const amt = Number(depositAmount);
    if (!Number.isFinite(amt) || amt < 0) return res.status(400).json({ error: 'depositAmount inválido' });
    sets.push('deposit_amount = ?');
    params.push(amt);
  }
  if (trackingCode !== undefined) {
    sets.push('tracking_code = ?');
    params.push(String(trackingCode || '').trim().slice(0, 80));
  }
  if (notes !== undefined) {
    sets.push('notes = ?');
    params.push(String(notes || '').slice(0, 1000));
  }
  if (deadline !== undefined) {
    sets.push('deadline = ?');
    params.push(String(deadline || '').slice(0, 32));
  }
  if (quantity !== undefined) {
    const q = Math.max(1, Math.min(10000, Math.round(Number(quantity) || 1)));
    sets.push('quantity = ?');
    params.push(q);
  }

  if (sets.length === 0) return res.status(400).json({ error: 'nenhum campo para atualizar' });
  sets.push('updated_at = unixepoch()');
  params.push(req.params.id);

  const r = db.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  if (r.changes === 0) return res.status(404).json({ error: 'Not found' });
  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  res.json({ ok: true, order: formatOrderRow(updated) });
});

router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT file_key FROM orders WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Not found' });
  db.prepare('DELETE FROM orders WHERE id = ?').run(req.params.id);
  const diskPath = safeUploadPath(existing.file_key);
  if (diskPath) {
    try { fs.unlinkSync(diskPath); } catch { /* ignore */ }
  }
  res.json({ ok: true });
});

module.exports = router;
module.exports.VALID_ORDER_STATUSES = VALID_ORDER_STATUSES;
module.exports.normalizeOrderStatus = normalizeOrderStatus;
module.exports.formatOrderRow = formatOrderRow;

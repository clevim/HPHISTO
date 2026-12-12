const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db, readState, writeState, emptyState, syncOrderSeq, UPLOAD_DIR } = require('../db');
const { safeMaterialCapacity } = require('../stock');
const { isPlainObject } = require('./crud');
const { validateSettings } = require('../settings');
const { isAdmin, requireAdmin } = require('../auth');
const { viewStateFor, restorePrinterSecrets, lockPrinterIntegration, redactSettings } = require('../roles');

const router = express.Router();

const COLLECTIONS = ['printers', 'materials', 'history', 'schedule', 'catalog', 'clients', 'expenses'];

function sanitizeImportFileKey(raw) {
  if (!raw || typeof raw !== 'string') return '';
  if (raw === '.' || raw === '..' || raw.includes('/') || raw.includes('\\')) return '';
  const base = path.basename(raw.trim());
  if (!base || base === '.' || base === '..') return '';
  return /^[A-Za-z0-9_.\-]+$/.test(base) ? base : '';
}

function validateStateShape(d) {
  if (!isPlainObject(d)) return 'Estado inválido: esperado objeto';
  for (const col of COLLECTIONS) {
    if (d[col] !== undefined) {
      if (!Array.isArray(d[col])) return `Campo "${col}" deve ser um array`;
      if (d[col].some(x => !isPlainObject(x))) return `Elementos de "${col}" devem ser objetos válidos`;
    }
  }
  if (d.settings !== undefined) return validateSettings(d.settings);
  return null;
}

// ── Estado completo ────────────────────────────────────────────────────────────

router.get('/state', (req, res) => res.json(viewStateFor(req.user, readState())));

router.put('/state', (req, res) => {
  const err = validateStateShape(req.body);
  if (err) return res.status(400).json({ error: err });
  const admin = isAdmin(req);
  if (req.body._wipeAll && !admin) {
    return res.status(403).json({ error: 'Apenas administradores podem apagar todos os dados' });
  }

  const saveTx = db.transaction(() => {
    const prev = readState();
    const base = emptyState();
    const incoming = {
      printers: Array.isArray(req.body.printers) ? req.body.printers : base.printers,
      materials: Array.isArray(req.body.materials) ? req.body.materials : base.materials,
      history: Array.isArray(req.body.history) ? req.body.history : base.history,
      schedule: Array.isArray(req.body.schedule) ? req.body.schedule : base.schedule,
      catalog: Array.isArray(req.body.catalog) ? req.body.catalog : base.catalog,
      clients: Array.isArray(req.body.clients) ? req.body.clients : base.clients,
      expenses: Array.isArray(req.body.expenses) ? req.body.expenses : (prev.expenses || base.expenses),
      settings: isPlainObject(req.body.settings) ? req.body.settings : base.settings,
    };

    if (!req.body._wipeAll) {
      // 1. Protege clientes recém-criados pelo balcão contra race condition
      const deletedSet = new Set(Array.isArray(req.body._deletedClientIds) ? req.body._deletedClientIds : []);
      if (Array.isArray(prev.clients) && prev.clients.length > 0) {
        const incomingIds = new Set(incoming.clients.map(c => c && c.id).filter(Boolean));
        const activeOrderClientIds = new Set(
          db.prepare('SELECT DISTINCT client_id FROM orders WHERE client_id IS NOT NULL').all().map(r => r.client_id)
        );
        const now = Date.now();
        const missingFromOrder = prev.clients.filter(c =>
          c && c.id && !incomingIds.has(c.id) && !deletedSet.has(c.id)
          && c.fromOrder
          && (activeOrderClientIds.has(c.id) || (c.createdAt && (now - c.createdAt) < 5 * 60 * 1000))
        );
        if (missingFromOrder.length > 0) {
          incoming.clients = [...missingFromOrder, ...incoming.clients];
        }
      }

      // 2. Preserva aprovações/recusas feitas pelo portal público (/orcamento/:token) se a aba estiver mais antiga
      if (!req.body._forceQuoteStatus && Array.isArray(prev.history) && prev.history.length > 0) {
        const prevPubMap = new Map(
          prev.history.filter(q => q && q.id && q.publicApprovedAt && q.status === 'approved').map(q => [q.id, q])
        );
        if (prevPubMap.size > 0) {
          incoming.history = incoming.history.map(q => {
            if (!q || !q.id) return q;
            const srv = prevPubMap.get(q.id);
            const clientNewer = Number(q.updatedAt || 0) > Number(srv?.publicApprovedAt || 0);
            if (srv && !clientNewer && q.status !== 'approved') {
              return { ...q, status: 'approved', approvedAt: srv.approvedAt || srv.publicApprovedAt, publicApprovedAt: srv.publicApprovedAt };
            }
            return q;
          });
        }
      }

      // 3. Preserva telemetria/baixa de estoque gravada no servidor apenas quando mais recente que a edição local
      if (Array.isArray(prev.schedule) && prev.schedule.length > 0) {
        const prevJobs = new Map(prev.schedule.filter(j => j && j.id).map(j => [j.id, j]));
        const newlyDeductedMatIds = new Set();

        incoming.schedule = incoming.schedule.map(j => {
          if (!j || !j.id) return j;
          const srv = prevJobs.get(j.id);
          if (!srv) return j;
          const srvTs = Number(srv.serverUpdatedAt || 0);
          const cliTs = Number(j.updatedAt || 0);
          const serverProgressed =
            (srv.stockDeducted && !j.stockDeducted) ||
            (srvTs > cliTs && (srv.status === 'done' || srv.status === 'failed' || srv.status === 'printing'));
          if (!serverProgressed) return j;
          if (srv.stockDeducted && !j.stockDeducted) {
            if (srv.materialId) newlyDeductedMatIds.add(srv.materialId);
            if (Array.isArray(srv.tools)) srv.tools.forEach(tl => { if (tl && tl.materialId) newlyDeductedMatIds.add(tl.materialId); });
          }
          return {
            ...j,
            status: srv.status,
            doneAt: srv.doneAt ?? j.doneAt,
            stockDeducted: !!(srv.stockDeducted || j.stockDeducted),
            serverUpdatedAt: srv.serverUpdatedAt,
            actualHours: srv.actualHours ?? j.actualHours,
            actualGrams: srv.actualGrams ?? j.actualGrams,
            progressPct: srv.progressPct ?? j.progressPct,
            moonkobraFileId: srv.moonkobraFileId || j.moonkobraFileId,
            moonkobraFileName: srv.moonkobraFileName || j.moonkobraFileName,
            pauseMsg: srv.pauseMsg ?? j.pauseMsg,
            errorCode: srv.errorCode ?? j.errorCode,
          };
        });

        if (newlyDeductedMatIds.size > 0 && Array.isArray(prev.materials)) {
          const prevMatMap = new Map(prev.materials.filter(m => m && m.id).map(m => [m.id, m]));
          incoming.materials = incoming.materials.map(m => {
            if (!m || !newlyDeductedMatIds.has(m.id)) return m;
            const pm = prevMatMap.get(m.id);
            if (!pm) return m;
            const { spools: mSpools, total: mCap } = safeMaterialCapacity(m);
            const { spools: pSpools } = safeMaterialCapacity(pm);
            if (mSpools !== pSpools) return m;
            const pHasRem = pm.remainingG !== '' && pm.remainingG != null && Number.isFinite(Number(pm.remainingG));
            if (!pHasRem) return m;
            const pRem = Number(pm.remainingG);
            const iHasRem = m.remainingG !== '' && m.remainingG != null && Number.isFinite(Number(m.remainingG));
            const iRem = iHasRem ? Number(m.remainingG) : mCap;
            if (pRem < iRem) {
              return { ...m, remainingG: pRem };
            }
            return m;
          });
        }
      }
    }

    // Operador não altera configurações, financeiro nem a integração das impressoras:
    // mantém o que está no servidor e avisa o app do que foi ignorado
    const ignored = [];
    if (!admin) {
      if (isPlainObject(req.body.settings)
        && JSON.stringify(req.body.settings) !== JSON.stringify(redactSettings(prev.settings))) {
        ignored.push('settings');
      }
      if (Array.isArray(req.body.expenses) && req.body.expenses.length > 0) ignored.push('expenses');
      incoming.settings = prev.settings;
      incoming.expenses = prev.expenses;
      incoming.printers = lockPrinterIntegration(incoming.printers, prev.printers);
    } else {
      incoming.printers = restorePrinterSecrets(incoming.printers, prev.printers);
    }

    writeState(incoming);
    return ignored;
  });

  const ignored = saveTx();
  res.json(ignored.length ? { ok: true, ignored } : { ok: true });
});

// ── Cálculo (sem salvar) — delega para CALC compartilhado quando disponível ───

router.post('/calc', (req, res) => {
  const { input, printerId, materialId } = req.body || {};
  if (!isPlainObject(input)) return res.status(400).json({ error: '"input" é obrigatório' });

  const state = readState();
  const printer = (state.printers || []).find(p => p.id === (printerId || input.printerId));
  const material = (state.materials || []).find(m => m.id === (materialId || input.materialId));
  const settings = state.settings || {};

  if (!printer) return res.status(400).json({ error: 'Impressora não encontrada' });
  if (!material) return res.status(400).json({ error: 'Material não encontrado' });

  // Usa o motor compartilhado CALC (public/js/core/calc.js) se já exportado em UMD
  let CALC = null;
  try {
    CALC = require('../../public/js/core/calc');
  } catch { /* fallback inline caso ainda não esteja em UMD */ }

  if (CALC && typeof CALC.compute === 'function') {
    const feeVal = input.cardFeePct != null ? Number(input.cardFeePct) : Number(settings.cardFeePct || 0);
    if (!Number.isFinite(feeVal) || feeVal < 0 || feeVal >= 100) {
      return res.status(400).json({ error: 'cardFeePct deve estar entre 0 e 99.9' });
    }
    const effSettings = {
      ...settings,
      monthlyOverhead: input.useOverhead === false ? 0 : settings.monthlyOverhead,
    };
    const r = CALC.compute(input, printer, material, effSettings, state.materials || []);
    return res.json({
      ...r,
      shipping: r.shippingTotal,
      breakdown: r.breakdown || Object.fromEntries((r.lines || []).map(l => [l.key, l.value])),
    });
  }

  res.status(500).json({ error: 'Motor de cálculo indisponível' });
});

// ── Export / Import ───────────────────────────────────────────────────────────

router.get('/export', requireAdmin, (_req, res) => {
  const state = readState();
  const orders = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all().map(r => ({
    id: r.id, os: r.os, name: r.customer_name, contact: r.contact,
    deadline: r.deadline, focus: r.focus, color: r.color,
    model: (() => { try { return JSON.parse(r.model || '{}'); } catch { return {}; } })(),
    clientId: r.client_id, quoteId: r.quote_id, status: r.status, seen: !!r.seen,
    quantity: r.quantity || 1, materialPref: r.material_pref || '',
    notes: r.notes || '', deliveryMode: r.delivery_mode || 'retirada',
    address: r.address || '', paymentStatus: r.payment_status || 'pendente',
    paymentMethod: r.payment_method || '', depositAmount: Number(r.deposit_amount) || 0,
    trackingCode: r.tracking_code || '', publicToken: r.public_token || '',
    fileKey: r.file_key || '', createdAt: (r.created_at || 0) * 1000,
  }));
  const payload = JSON.stringify({
    __app: 'HFSTO', __v: 2, exportedAt: Date.now(),
    data: { ...state, orders },
  }, null, 2);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition',
    `attachment; filename="hfsto-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.send(payload);
});

router.post('/import', requireAdmin, (req, res) => {
  const body = req.body;
  const d = body?.data ?? body;
  if (!isPlainObject(d)) return res.status(400).json({ error: 'Formato de backup inválido' });
  const hasAny = Array.isArray(d.materials) || Array.isArray(d.printers)
    || Array.isArray(d.history) || Array.isArray(d.clients) || Array.isArray(d.catalog);
  if (!hasAny) return res.status(400).json({ error: 'Formato de backup inválido' });

  for (const col of [...COLLECTIONS, 'orders']) {
    if (d[col] !== undefined) {
      if (!Array.isArray(d[col]) || d[col].some(x => !isPlainObject(x) || typeof x.id !== 'string')) {
        return res.status(400).json({ error: `Coleção "${col}" inválida no backup` });
      }
    }
  }
  if (d.settings !== undefined && !isPlainObject(d.settings)) {
    return res.status(400).json({ error: 'Configurações inválidas no backup' });
  }

  const upsertOrder = db.prepare(`INSERT OR IGNORE INTO orders
    (id, os, customer_name, contact, deadline, focus, color, model, client_id, quote_id, status, seen,
     quantity, material_pref, notes, delivery_mode, address, payment_status, payment_method, deposit_amount,
     tracking_code, public_token, file_key, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  const nowSec = Math.floor(Date.now() / 1000);
  const importOrders = (ordersArr) => {
    if (!Array.isArray(ordersArr) || ordersArr.length === 0) return;
    for (const o of ordersArr) {
      const createdSec = Math.floor((Number(o.createdAt) || Date.now()) / 1000);
      const token = String(o.publicToken || '').trim() || crypto.randomBytes(12).toString('hex');
      upsertOrder.run(
        String(o.id), String(o.os || ''), String(o.name || ''), String(o.contact || ''),
        String(o.deadline || ''), String(o.focus || ''), String(o.color || ''),
        JSON.stringify(o.model || {}), o.clientId || null, o.quoteId || null,
        String(o.status || 'novo'), o.seen ? 1 : 0,
        Math.max(1, Number(o.quantity) || 1), String(o.materialPref || ''), String(o.notes || ''),
        String(o.deliveryMode || 'retirada'), String(o.address || ''),
        String(o.paymentStatus || 'pendente'), String(o.paymentMethod || ''),
        Number(o.depositAmount) || 0, String(o.trackingCode || ''),
        token, sanitizeImportFileKey(o.fileKey), createdSec, nowSec
      );
    }
  };

  const mode = req.query.mode; // ?mode=merge
  if (mode === 'merge') {
    db.transaction(() => {
      const state = readState();
      const byId = (existing, incoming) => {
        const seen = new Set((existing || []).map(x => x && x.id));
        return [...(existing || []), ...((incoming || []).filter(x => x && !seen.has(x.id)))];
      };
      writeState({
        ...state,
        printers:  byId(state.printers,  d.printers),
        materials: byId(state.materials, d.materials),
        history:   byId(state.history,   d.history),
        schedule:  byId(state.schedule,  d.schedule),
        catalog:   byId(state.catalog,   d.catalog),
        clients:   byId(state.clients,   d.clients),
        expenses:  byId(state.expenses,  d.expenses),
        settings:  { ...(state.settings || {}), ...(d.settings || {}) },
      });
      importOrders(d.orders);
      syncOrderSeq();
    })();
    return res.json({ ok: true, mode: 'merge' });
  }

  let filesToUnlink = [];
  db.transaction(() => {
    writeState({
      printers:  d.printers  || [],
      materials: d.materials || [],
      history:   d.history   || [],
      schedule:  d.schedule  || [],
      catalog:   d.catalog   || [],
      clients:   d.clients   || [],
      expenses:  d.expenses  || [],
      settings:  d.settings  || {},
    });
    if (Array.isArray(d.orders)) {
      const keepKeys = new Set(d.orders.map(o => sanitizeImportFileKey(o.fileKey)).filter(Boolean));
      const oldKeys = db.prepare("SELECT file_key FROM orders WHERE file_key IS NOT NULL AND file_key != ''").all();
      filesToUnlink = oldKeys.map(r => path.basename(r.file_key)).filter(k => !keepKeys.has(k));
      db.prepare('DELETE FROM orders').run();
      importOrders(d.orders);
      syncOrderSeq();
    }
  })();

  for (const fk of filesToUnlink) {
    try { fs.unlinkSync(path.join(UPLOAD_DIR, fk)); } catch { /* ignore */ }
  }
  res.json({ ok: true, mode: 'replace' });
});

module.exports = router;

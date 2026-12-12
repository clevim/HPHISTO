const express = require('express');
const { db, readState, writeState } = require('../db');
const { publicLimiter, safeEqual } = require('../auth');
const { normalizeOrderStatus } = require('./orders');
const { getMoonConfig, moonFetch, normalizeMoonState, unwrapResult } = require('./moonkobra');
const { notifyEvent } = require('../notify');
const CALC = require('../../public/js/core/calc');

const router = express.Router();
const camCache = new Map();
const telemetryCache = new Map();

function trimMap(m, max = 12) {
  while (m.size > max) {
    const first = m.keys().next().value;
    if (first === undefined) break;
    m.delete(first);
  }
}

function firstName(full) {
  const s = String(full || '').trim();
  return s ? s.split(/\s+/)[0] : '';
}

// Chave de acesso do rastreio: o public_token do pedido (enviado no link pela oficina).
// Sem a chave, o rastreio por número de OS (sequencial e adivinhável) mostra só o status.
function hasTrackAccess(req, row) {
  const k = String(req.query.k || '').trim();
  return !!(k && row && row.public_token && safeEqual(k, row.public_token));
}

function sanitizeQuoteForClient(q) {
  if (!q) return null;
  const r = q.result || {};
  return {
    id: q.id,
    name: q.name || 'Peça 3D',
    status: q.status || 'sent',
    savedAt: q.savedAt || Date.now(),
    expiresAt: q.expiresAt || ((q.savedAt || Date.now()) + 15 * 86400000),
    approvedAt: q.approvedAt || null,
    currency: q.currency || 'BRL',
    materialName: q.materialName || '',
    qty: Number(r.qty || q.input?.quantity || 1),
    weightG: r.weight != null ? Number(r.weight) : null,
    hours: r.hours != null ? Number(r.hours) : null,
    unitPrice: Number(r.unitPrice || 0),
    shippingTotal: Number(r.shippingTotal ?? r.shipping ?? 0),
    discounts: Array.isArray(r.discounts) ? r.discounts : [],
    listTotal: r.listTotal != null ? Number(r.listTotal) : null,
    totalPrice: Number(r.totalPrice || 0),
    notes: q.input?.notes || '',
    rejectReason: q.rejectReason || '',
    items: Array.isArray(q.items) ? q.items.map(it => ({
      name: it.name,
      qty: Number(it.qty) || 1,
      materialName: it.materialName || '',
      unitPrice: Number(it.unitPrice) || 0,
      totalPrice: Number(it.totalPrice) || 0,
    })) : null,
  };
}

// GET /api/public/catalog — informações públicas do estúdio, cama máx, estimativa e cores p/ Pedido.html
router.get('/catalog', publicLimiter, (_req, res) => {
  const state = readState();
  const s = state.settings || {};
  const activeMats = (state.materials || []).filter(m => {
    const spools = m.spools != null ? Number(m.spools) : 1;
    const total = (Number(m.spoolWeight) || 1000) * spools;
    const rem = (m.remainingG !== '' && m.remainingG != null) ? Number(m.remainingG) : total;
    return rem > 10;
  });

  const colors = activeMats.slice(0, 24).map(m => ({
    id: m.id,
    name: m.colorName || m.name,
    type: m.type || 'PLA',
    color: m.color || m.colorHex || '#E8A33B',
    density: Number(m.density) || 1.24,
  }));

  const printers = Array.isArray(state.printers) ? state.printers : [];
  const maxBed = printers.reduce((acc, p) => ({
    x: Math.max(acc.x, Number(p?.bedX) || 0),
    y: Math.max(acc.y, Number(p?.bedY) || 0),
    z: Math.max(acc.z, Number(p?.bedZ) || 0),
  }), { x: 0, y: 0, z: 0 });
  if (maxBed.x <= 0) maxBed.x = 250;
  if (maxBed.y <= 0) maxBed.y = 250;
  if (maxBed.z <= 0) maxBed.z = 250;

  const rates = activeMats
    .map(m => Number(m.pricePerKg))
    .filter(v => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  const medianKg = rates.length ? rates[Math.floor(rates.length / 2)] : 120;
  const marginMult = 1 + Math.max(0, Number(s.defaultMargin ?? 80)) / 100;
  const estRatePerGram = Math.max(0.08, Math.min(2.5, Number(((medianKg / 1000) * marginMult * 1.35).toFixed(3))));

  res.json({
    studioName: s.contactName || 'HΦSTO Studio 3D',
    contactWhats: s.contactWhats || '',
    colors,
    maxBed,
    estimateEnabled: !!s.publicEstimate,
    estRatePerGram,
    estMinPrice: Number(s.minPrice) || 15,
    currency: s.currency || 'BRL',
  });
});

// GET /api/public/storefront — vitrine pública com preço dinâmico (sem custos/margem internos)
router.get('/storefront', publicLimiter, (_req, res) => {
  const state = readState();
  const s = state.settings || {};
  const mats = Array.isArray(state.materials) ? state.materials : [];
  const prns = Array.isArray(state.printers) ? state.printers : [];
  const items = (state.catalog || [])
    .filter(item => item && item.isPublic)
    .map(item => {
      const mat = mats.find(m => m.id === item.materialId) || mats[0] || null;
      const prn = prns.find(p => p.id === item.printerId) || prns[0] || null;
      let price = Number(item.price || item.unitPrice || 0);
      if (item.dynamicPrice !== false && mat && Number(item.weightG) > 0) {
        try {
          const h = Number(item.hours) || 0;
          const calcRes = CALC.compute(
            {
              ...(item.input || {}),
              quantity: 1,
              inputMode: 'weight',
              weightG: Number(item.weightG),
              timeHours: Math.floor(h),
              timeMinutes: Math.round((h % 1) * 60),
              margin: item.marginPct != null ? Number(item.marginPct) : Number(s.defaultMargin ?? 80),
            },
            prn || { name: 'Padrão', powerW: 120, cost: 2000, lifespanHours: 4000, maintPerHour: 1 },
            mat,
            s,
            mats
          );
          if (calcRes && Number.isFinite(calcRes.unitPrice) && calcRes.unitPrice > 0) {
            price = calcRes.unitPrice;
          }
        } catch { /* mantém price fallback */ }
      }
      return {
        id: item.id,
        name: item.name || 'Peça 3D',
        category: item.category || 'Geral',
        description: item.description || item.notes || '',
        photo: typeof item.photo === 'string' && item.photo.length <= 260000 ? item.photo : '',
        materialName: mat ? [mat.type, mat.colorName || mat.name].filter(Boolean).join(' · ') : (item.materialName || ''),
        materialColor: mat ? (mat.color || mat.colorHex || '#E8A33B') : '#E8A33B',
        weightG: Number(item.weightG) || 0,
        hours: Number(item.hours) || 0,
        price,
        currency: s.currency || 'BRL',
      };
    });

  res.json({
    studio: {
      name: s.contactName || 'HΦSTO Studio 3D',
      whats: s.contactWhats || '',
      currency: s.currency || 'BRL',
    },
    items,
  });
});

// GET /api/public/track/:os/camera — proxy cacheado (4s) opt-in da câmera da impressora em produção
router.get('/track/:os/camera', publicLimiter, async (req, res) => {
  const os = String(req.params.os || '').trim().toUpperCase();
  if (!os) return res.status(400).json({ error: 'OS inválida' });

  const row = db.prepare('SELECT * FROM orders WHERE UPPER(os) = ?').get(os);
  if (!row) return res.status(404).json({ error: 'Pedido não encontrado' });

  if (!hasTrackAccess(req, row)) {
    return res.status(403).json({ error: 'Câmera indisponível para este pedido' });
  }

  const state = readState();
  const s = state.settings || {};
  const status = normalizeOrderStatus(row.status);
  if (!s.moonkobra?.enabled || !s.moonkobra?.publicCamera || status !== 'em_producao') {
    return res.status(403).json({ error: 'Câmera indisponível para este pedido' });
  }

  const jobs = (state.schedule || []).filter(j => (row.quote_id && j.quoteId === row.quote_id) || j.orderId === row.id);
  const activeJob = jobs.find(j => j.status === 'printing') || jobs[0];
  const printerId = activeJob?.printerId || null;
  const cacheKey = `${os}:${printerId || 'default'}`;
  const cached = camCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 4000) {
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Cache-Control', 'public, max-age=4');
    return res.send(cached.buf);
  }

  try {
    const cfg = getMoonConfig(state, printerId);
    if (!cfg.baseUrl) return res.status(404).json({ error: 'Impressora não configurada' });
    const r = await moonFetch(cfg, '/api/camera/snapshot', { timeoutMs: 4000 });
    const rawCt = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/[a-z0-9.+-]+$/i.test(rawCt)) {
      return res.status(502).json({ error: 'Stream de câmera inválido' });
    }
    const buf = Buffer.from(await r.arrayBuffer());
    camCache.set(cacheKey, { buf, contentType: rawCt, ts: Date.now() });
    trimMap(camCache, 12);
    res.setHeader('Content-Type', rawCt);
    res.setHeader('Cache-Control', 'public, max-age=4');
    res.send(buf);
  } catch (err) {
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=2');
      return res.send(cached.buf);
    }
    res.status(err.status || 502).json({ error: 'Câmera offline' });
  }
});

// GET /api/public/track/:os — rastreamento público por número de OS (sem PII nem custos internos)
router.get('/track/:os', publicLimiter, async (req, res) => {
  const os = String(req.params.os || '').trim().toUpperCase();
  if (!os) return res.status(400).json({ error: 'OS inválida' });

  const row = db.prepare('SELECT * FROM orders WHERE UPPER(os) = ?').get(os);
  if (!row) return res.status(404).json({ error: 'Pedido não encontrado' });

  const state = readState();
  const s = state.settings || {};
  const status = normalizeOrderStatus(row.status);

  if (!hasTrackAccess(req, row)) {
    // Visão reduzida: sem nome, item, orçamento, câmera nem telemetria
    return res.json({
      os: row.os,
      limited: true,
      status,
      createdAt: (row.created_at || 0) * 1000,
      updatedAt: (row.updated_at || row.created_at || 0) * 1000,
      studio: { name: s.contactName || 'HΦSTO Studio 3D', whats: s.contactWhats || '' },
    });
  }

  const quote = row.quote_id ? (state.history || []).find(q => q.id === row.quote_id) : null;
  const jobs = row.quote_id
    ? (state.schedule || []).filter(j => j.quoteId === row.quote_id || j.orderId === row.id)
    : (state.schedule || []).filter(j => j.orderId === row.id);

  let modelObj = {};
  try { modelObj = JSON.parse(row.model || '{}'); } catch { modelObj = {}; }

  const cameraAvailable = Boolean(s.moonkobra?.enabled && s.moonkobra?.publicCamera && status === 'em_producao');
  let live = null;
  if (status === 'em_producao' && s.moonkobra?.enabled) {
    const activeJob = jobs.find(j => j.status === 'printing') || jobs[0];
    const printerId = activeJob?.printerId || null;
    const tKey = `${os}:${printerId || 'default'}`;
    const cachedTel = telemetryCache.get(tKey);
    if (cachedTel && Date.now() - cachedTel.ts < 5000) {
      live = cachedTel.live;
    } else {
      try {
        const cfg = getMoonConfig(state, printerId);
        if (cfg.baseUrl) {
          const stRes = await moonFetch(cfg, '/api/state', { timeoutMs: 2000 });
          const stNorm = normalizeMoonState(unwrapResult(await stRes.json().catch(() => null)));
          if (stNorm) {
            live = {
              state: stNorm.state || '',
              progressPct: stNorm.progressPct,
              currentLayer: stNorm.currentLayer ?? null,
              totalLayers: stNorm.totalLayers ?? null,
              etaSec: stNorm.etaSec ?? null,
              nozzleTemp: stNorm.nozzleTemp ?? null,
              bedTemp: stNorm.bedTemp ?? null,
            };
            telemetryCache.set(tKey, { live, ts: Date.now() });
            trimMap(telemetryCache, 20);
          }
        }
      } catch { live = null; }
    }
  }

  res.json({
    os: row.os,
    customerFirstName: firstName(row.customer_name),
    status,
    deadline: row.deadline || '',
    quantity: Number(row.quantity) || 1,
    materialPref: row.material_pref || '',
    focus: row.focus || '',
    color: row.color || '',
    deliveryMode: row.delivery_mode || 'retirada',
    paymentStatus: row.payment_status || 'pendente',
    trackingCode: row.tracking_code || '',
    itemName: modelObj.value || row.os,
    createdAt: (row.created_at || 0) * 1000,
    updatedAt: (row.updated_at || row.created_at || 0) * 1000,
    quoteUrl: quote && row.public_token ? `/orcamento/${encodeURIComponent(row.public_token)}` : null,
    quoteTotal: quote ? Number(quote.result?.totalPrice || 0) : null,
    quoteCurrency: quote ? (quote.currency || s.currency || 'BRL') : (s.currency || 'BRL'),
    cameraAvailable,
    live,
    jobs: jobs.map(j => ({
      title: j.title,
      status: j.status,
      date: j.date,
      progressPct: j.progressPct != null ? Number(j.progressPct) : (j.status === 'done' ? 100 : j.status === 'printing' ? 50 : 0),
    })),
    studio: {
      name: s.contactName || 'HΦSTO Studio 3D',
      whats: s.contactWhats || '',
    },
  });
});

// GET /api/public/quote/:token — página pública de orçamento (sem custos/margem internos)
router.get('/quote/:token', publicLimiter, (req, res) => {
  const token = String(req.params.token || '').trim();
  if (!token) return res.status(400).json({ error: 'Token inválido' });

  const state = readState();
  const s = state.settings || {};

  // Pode localizar pelo public_token do pedido ou publicToken salvo diretamente no orçamento
  let order = db.prepare('SELECT * FROM orders WHERE public_token = ?').get(token);
  let quote = null;
  if (order && order.quote_id) {
    quote = (state.history || []).find(q => q.id === order.quote_id) || null;
  }
  if (!quote) {
    quote = (state.history || []).find(q => q.publicToken === token) || null;
  }
  if (!quote) {
    return res.status(404).json({ error: 'Orçamento não encontrado ou ainda em análise' });
  }
  if (!order && quote.orderId) {
    order = db.prepare('SELECT * FROM orders WHERE id = ?').get(quote.orderId);
  }
  if (!order && quote.id) {
    order = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(quote.id);
  }

  const client = quote.clientId ? (state.clients || []).find(c => c.id === quote.clientId) : null;
  res.json({
    os: order ? order.os : null,
    trackUrl: order && order.public_token
      ? `/acompanhar/${encodeURIComponent(order.os)}?k=${encodeURIComponent(order.public_token)}`
      : null,
    orderStatus: order ? normalizeOrderStatus(order.status) : null,
    paymentStatus: order ? (order.payment_status || 'pendente') : null,
    customerFirstName: firstName(order ? order.customer_name : (client ? client.name : '')),
    quote: sanitizeQuoteForClient(quote),
    studio: {
      name: s.contactName || 'HΦSTO Studio 3D',
      whats: s.contactWhats || '',
      pixKey: s.pixKey || '',
      pixName: s.pixName || s.contactName || '',
      pixCity: s.pixCity || 'SAO PAULO',
      pixDepositPct: Number(s.pixDepositPct) || 0,
    },
  });
});

// POST /api/public/quote/:token/approve — cliente aprova orçamento com 1 clique
router.post('/quote/:token/approve', publicLimiter, (req, res) => {
  const token = String(req.params.token || '').trim();
  if (!token) return res.status(400).json({ error: 'Token inválido' });

  const outcome = db.transaction(() => {
    let order = db.prepare('SELECT * FROM orders WHERE public_token = ?').get(token);
    const state = readState();
    let quote = null;
    if (order && order.quote_id) {
      quote = (state.history || []).find(q => q.id === order.quote_id) || null;
    }
    if (!quote) {
      quote = (state.history || []).find(q => q.publicToken === token) || null;
    }
    if (!quote) return { status: 404, body: { error: 'Orçamento não encontrado' } };

    if (!order && quote.orderId) {
      order = db.prepare('SELECT * FROM orders WHERE id = ?').get(quote.orderId);
    }
    if (!order && quote.id) {
      order = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(quote.id);
    }

    const orderStatus = order ? normalizeOrderStatus(order.status) : null;
    if (orderStatus === 'cancelado' || orderStatus === 'entregue') {
      return { status: 409, body: { error: `Pedido já está ${orderStatus} e não pode ser aprovado.` } };
    }
    if (quote.status === 'rejected' || quote.status === 'draft') {
      return { status: 409, body: { error: 'Orçamento recusado ou em rascunho não pode ser aprovado.' } };
    }

    const now = Date.now();
    if (quote.expiresAt && now > quote.expiresAt && quote.status !== 'approved') {
      quote.status = 'expired';
      writeState(state);
      return { status: 410, body: { error: 'Orçamento expirado. Solicite atualização ao estúdio.' } };
    }

    quote.status = 'approved';
    quote.approvedAt = quote.approvedAt || now;
    quote.publicApprovedAt = now;
    quote.updatedAt = now;
    writeState(state);

    if (order) {
      const nextStatus = (orderStatus === 'novo' || orderStatus === 'em_analise' || orderStatus === 'orcado' || orderStatus === 'aguardando_aprovacao')
        ? 'aprovado' : orderStatus;
      db.prepare('UPDATE orders SET status = ?, seen = 0, updated_at = unixepoch() WHERE id = ?')
        .run(nextStatus, order.id);
      return { status: 200, notify: { os: order.os, name: quote.name }, body: { ok: true, os: order.os, status: nextStatus, quoteStatus: 'approved' } };
    }

    return { status: 200, notify: { os: null, name: quote.name }, body: { ok: true, os: null, status: 'aprovado', quoteStatus: 'approved' } };
  })();

  if (outcome.status === 200 && outcome.notify) {
    notifyEvent('quote_approved', outcome.notify);
  }
  res.status(outcome.status).json(outcome.body);
});

// POST /api/public/quote/:token/reject — cliente recusa ou pede ajuste no orçamento
router.post('/quote/:token/reject', publicLimiter, express.json({ limit: '16kb' }), (req, res) => {
  const token = String(req.params.token || '').trim();
  if (!token) return res.status(400).json({ error: 'Token inválido' });

  const reason = String(req.body?.reason || '').trim().slice(0, 600);
  const outcome = db.transaction(() => {
    let order = db.prepare('SELECT * FROM orders WHERE public_token = ?').get(token);
    const state = readState();
    let quote = null;
    if (order && order.quote_id) {
      quote = (state.history || []).find(q => q.id === order.quote_id) || null;
    }
    if (!quote) {
      quote = (state.history || []).find(q => q.publicToken === token) || null;
    }
    if (!quote) return { status: 404, body: { error: 'Orçamento não encontrado' } };

    if (!order && quote.orderId) {
      order = db.prepare('SELECT * FROM orders WHERE id = ?').get(quote.orderId);
    }
    if (!order && quote.id) {
      order = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(quote.id);
    }

    const orderStatus = order ? normalizeOrderStatus(order.status) : null;
    if (orderStatus === 'cancelado' || orderStatus === 'entregue') {
      return { status: 409, body: { error: `Pedido já está ${orderStatus}.` } };
    }
    if (quote.status === 'approved' || quote.status === 'draft') {
      return { status: 409, body: { error: 'Orçamento aprovado ou em rascunho não pode ser recusado por aqui.' } };
    }

    const now = Date.now();
    quote.status = 'rejected';
    quote.rejectReason = reason;
    quote.rejectedAt = now;
    quote.updatedAt = now;
    writeState(state);

    if (order) {
      db.prepare("UPDATE orders SET status = 'em_analise', seen = 0, updated_at = unixepoch() WHERE id = ?")
        .run(order.id);
      return { status: 200, notify: { os: order.os, name: quote.name, reason }, body: { ok: true, os: order.os, quoteStatus: 'rejected' } };
    }
    return { status: 200, notify: { os: null, name: quote.name, reason }, body: { ok: true, os: null, quoteStatus: 'rejected' } };
  })();

  if (outcome.status === 200 && outcome.notify) {
    notifyEvent('quote_rejected', outcome.notify);
  }
  res.status(outcome.status).json(outcome.body);
});

module.exports = router;

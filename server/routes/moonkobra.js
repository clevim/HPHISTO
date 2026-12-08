const express = require('express');
const { db, readState, writeState } = require('../db');
const { auth, publicLimiter, safeEqual } = require('../auth');
const { deductJobStock, syncOrderAfterJobDone } = require('../stock');
const { normalizeOrderStatus } = require('./orders');
const { notifyEvent } = require('../notify');

let GCODE = null;
function getGcodeParser() {
  if (!GCODE) {
    GCODE = require('../../public/js/core/gcode');
  }
  return GCODE;
}

function getMoonConfig(state, printerId) {
  const s = state.settings || {};
  const mk = (s.moonkobra && typeof s.moonkobra === 'object') ? s.moonkobra : {};
  let baseUrl = mk.baseUrl || '';
  let apiKey = mk.apiKey || '';
  if (printerId) {
    const p = (state.printers || []).find(x => x.id === printerId);
    if (p && p.moonkobraUrl) baseUrl = p.moonkobraUrl;
    if (p && p.moonkobraApiKey) apiKey = p.moonkobraApiKey;
  }
  return {
    enabled: !!mk.enabled || !!baseUrl,
    baseUrl: normalizeBaseUrl(baseUrl),
    apiKey: String(apiKey || '').trim(),
    webhookSecret: String(mk.webhookSecret || '').trim(),
  };
}

function normalizeBaseUrl(raw) {
  const str = String(raw || '').trim().replace(/\/+$/, '');
  if (!str) return '';
  let u;
  try { u = new URL(str); } catch { return ''; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  return u.origin + u.pathname.replace(/\/+$/, '');
}

async function moonFetch(cfg, relPath, opts = {}) {
  if (!cfg.baseUrl) {
    const err = new Error('URL do MoonKobra não configurada');
    err.status = 400;
    throw err;
  }
  const url = `${cfg.baseUrl}${relPath.startsWith('/') ? relPath : '/' + relPath}`;
  const headers = { ...(opts.headers || {}) };
  if (cfg.apiKey) headers['X-Api-Key'] = cfg.apiKey;
  if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(url, {
      method: opts.method || 'GET',
      headers,
      body: opts.body,
      signal: AbortSignal.timeout(opts.timeoutMs || 6000),
    });
  } catch (e) {
    const err = new Error(`MoonKobra offline ou inacessível (${e.message})`);
    err.status = 502;
    throw err;
  }

  if (res.status === 401) {
    const err = new Error('MoonKobra recusou a X-Api-Key configurada');
    err.status = 502;
    throw err;
  }
  if (res.status === 403) {
    let detail = 'Host ou acesso bloqueado no MoonKobra (verifique KX_ALLOWED_HOSTS)';
    try {
      const j = await res.json();
      if (j && (j.error || j.detail)) detail = `MoonKobra 403: ${j.error || j.detail}`;
    } catch { /* ignore */ }
    const err = new Error(detail);
    err.status = 502;
    throw err;
  }
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      if (j && j.error) detail = j.error;
    } catch { /* ignore */ }
    const err = new Error(`MoonKobra retornou erro: ${detail}`);
    err.status = 502;
    throw err;
  }
  return res;
}

function unwrapResult(data) {
  return (data && typeof data === 'object' && 'result' in data) ? data.result : data;
}

function normalizeMoonState(live) {
  if (!live || typeof live !== 'object') return live;
  const rawProg = Number(live.progress);
  const progressPct = Number.isFinite(rawProg)
    ? Math.max(0, Math.min(100, rawProg <= 1 ? Math.round(rawProg * 100) : Math.round(rawProg)))
    : 0;
  const offline = live.kobra_state === 'offline' || !!live.connection_error;
  const printStatus = offline
    ? 'offline'
    : (live.print_status || live.print_state || live.kobra_state || live.state || 'standby');
  return {
    ...live,
    rawProgress: live.progress,
    progress: progressPct,
    progressPct,
    print_status: printStatus,
    printerConnected: !offline,
  };
}

function normalizeSlots(slots) {
  if (!Array.isArray(slots)) return [];
  return slots.map((sl, i) => {
    const s = (sl && typeof sl === 'object') ? sl : {};
    const idx = s.slot_index != null ? s.slot_index : (s.index != null ? s.index : i);
    const empty = s.status === 'empty' || (!s.material && !s.type && !s.filament_name);
    const profileName = s.profile_name || [s.filament_vendor, s.filament_name].filter(Boolean).join(' · ') || '';
    return {
      ...s,
      slot_index: idx,
      index: idx,
      type: s.type || s.material || '',
      material: s.material || s.type || '',
      color: s.color || s.color_hex || '#888888',
      color_hex: s.color_hex || s.color || '#888888',
      empty,
      profile_name: profileName,
    };
  });
}

const router = express.Router();
const webhookRouter = express.Router();

function handleWebhook(req, res) {
  const ev = req.body && typeof req.body === 'object' ? req.body : {};
  const rawEvent = String(ev.event || ev.state || ev.status || '').toLowerCase();
  const filename = String(ev.filename || ev.file || ev.title || '').trim();
  const fileId = String(ev.file_id || ev.fileId || '').trim();
  const durationS = Number(ev.duration_s || ev.print_duration || 0);
  const filamentG = Number(ev.filament_used_g || ev.filament_g || 0);
  const progress = ev.progress != null ? Number(ev.progress) : null;

  let mappedStatus = null;
  if (rawEvent.includes('fail') || rawEvent.includes('error') || rawEvent.includes('cancel')) mappedStatus = 'failed';
  else if (rawEvent.includes('complete') || rawEvent.includes('done') || rawEvent.includes('finish')) mappedStatus = 'done';
  else if (rawEvent.includes('pause')) mappedStatus = 'printing';
  else if (rawEvent.includes('start') || rawEvent.includes('print')) mappedStatus = 'printing';

  const result = db.transaction(() => {
    const state = readState();
    const cfg = getMoonConfig(state);
    const supplied = String(req.headers['x-webhook-secret'] || req.query.secret || '').trim();
    if (!cfg.webhookSecret || !safeEqual(supplied, cfg.webhookSecret)) {
      return { status: 401, body: { error: 'Webhook secret inválido' } };
    }

    const jobs = state.schedule || [];
    const norm = (s) => String(s || '').toLowerCase().replace(/\.gcode$/i, '').trim();
    const normFile = norm(filename);
    const byMatch = (j) =>
      (fileId && j.moonkobraFileId === fileId) ||
      (normFile && (
        (j.moonkobraFileName && norm(j.moonkobraFileName) === normFile) ||
        (j.title && norm(j.title) === normFile)
      ));

    // Prioriza job em andamento ('printing') antes de fila ('queued')
    const match =
      jobs.find(j => j && j.status === 'printing' && byMatch(j)) ||
      jobs.find(j => j && j.status === 'queued' && byMatch(j));

    if (!match) {
      return { status: 200, body: { ok: true, matched: false } };
    }

    if (mappedStatus) match.status = mappedStatus;
    match.serverUpdatedAt = Date.now();
    if (ev.pause_msg || ev.message) match.pauseMsg = String(ev.pause_msg || ev.message).slice(0, 200);
    if (ev.error_code != null) match.errorCode = String(ev.error_code).slice(0, 40);
    if (Number.isFinite(progress)) {
      const pct = progress <= 1 && progress > 0 ? progress * 100 : progress;
      match.progressPct = Math.max(0, Math.min(100, Math.round(pct)));
    }
    if (Number.isFinite(durationS) && durationS > 0) match.actualHours = +(durationS / 3600).toFixed(2);
    if (Number.isFinite(filamentG) && filamentG > 0) match.actualGrams = +filamentG.toFixed(2);

    if (mappedStatus === 'done') {
      match.doneAt = match.doneAt || Date.now();
      match.progressPct = 100;
      deductJobStock(state, match, filamentG);
      syncOrderAfterJobDone(state, match);
    }

    writeState(state);
    return {
      status: 200,
      notifyEventName: mappedStatus === 'done'
        ? 'print_done'
        : mappedStatus === 'failed'
          ? 'print_failed'
          : (rawEvent.includes('pause') ? 'print_paused' : null),
      notifyData: { title: match.title, filename, rawEvent },
      body: { ok: true, matched: true, jobId: match.id, status: match.status },
    };
  })();

  if (result.status === 200 && result.notifyEventName) {
    notifyEvent(result.notifyEventName, result.notifyData);
  }
  res.status(result.status).json(result.body);
}

// ── Webhook público (autenticado por secret compartilhado + limite 512kb) ──────
webhookRouter.post('/', publicLimiter, express.json({ limit: '512kb' }), handleWebhook);
router.post('/webhook', publicLimiter, express.json({ limit: '512kb' }), handleWebhook);

// Todas as rotas abaixo são proxy autenticado para o operador do HΦSTO
router.use(auth);

router.post('/test', async (req, res) => {
  try {
    const baseUrl = normalizeBaseUrl(req.body?.baseUrl);
    const apiKey = String(req.body?.apiKey || '').trim();
    if (!baseUrl) return res.status(400).json({ error: 'Informe uma URL http(s) válida para o MoonKobra' });
    const cfg = { baseUrl, apiKey };
    const [prRes, stRes] = await Promise.all([
      moonFetch(cfg, '/kx/printers'),
      moonFetch(cfg, '/api/state').catch(() => null),
    ]);
    const printers = unwrapResult(await prRes.json().catch(() => null));
    const live = stRes ? normalizeMoonState(unwrapResult(await stRes.json().catch(() => null))) : null;
    res.json({ ok: true, printers: Array.isArray(printers) ? printers : [], state: live });
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

router.get('/status', async (req, res) => {
  try {
    const state = readState();
    const cfg = getMoonConfig(state, req.query.printerId);
    if (!cfg.baseUrl) return res.json({ configured: false });
    const [stRes, slotsRes, prRes] = await Promise.all([
      moonFetch(cfg, '/api/state'),
      moonFetch(cfg, '/kx/filament/slots').catch(() => null),
      moonFetch(cfg, '/kx/printers').catch(() => null),
    ]);
    const live = normalizeMoonState(unwrapResult(await stRes.json().catch(() => null)));
    const slots = normalizeSlots(slotsRes ? unwrapResult(await slotsRes.json().catch(() => null)) : []);
    const printers = prRes ? unwrapResult(await prRes.json().catch(() => null)) : [];
    res.json({ configured: true, online: true, state: live, slots, printers: Array.isArray(printers) ? printers : [] });
  } catch (err) {
    res.json({ configured: true, online: false, error: err.message });
  }
});

router.get('/files', async (req, res) => {
  try {
    const state = readState();
    const cfg = getMoonConfig(state, req.query.printerId);
    const r = await moonFetch(cfg, '/kx/files');
    const files = unwrapResult(await r.json().catch(() => null));
    res.json(Array.isArray(files) ? files : []);
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

router.get('/files/:fileId/import', async (req, res) => {
  try {
    const state = readState();
    const cfg = getMoonConfig(state, req.query.printerId);
    const fileId = encodeURIComponent(req.params.fileId);
    const listRes = await moonFetch(cfg, '/kx/files').catch(() => null);
    const list = listRes ? unwrapResult(await listRes.json().catch(() => null)) : [];
    const meta = Array.isArray(list) ? list.find(f => f && String(f.id ?? f.file_id) === req.params.fileId) : null;

    const dlRes = await moonFetch(cfg, `/kx/files/${fileId}/download`, { timeoutMs: 15000 });
    const text = await dlRes.text();
    const gcode = getGcodeParser();
    const parsed = gcode.parseGcode(text);
    let geo = null;
    try { geo = gcode.parseGcodeGeo(text); } catch { geo = null; }

    res.json({
      fileId: req.params.fileId,
      filename: meta?.filename || meta?.name || `${req.params.fileId}.gcode`,
      parsed,
      geo,
    });
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

router.get('/profiles', async (req, res) => {
  try {
    const state = readState();
    const cfg = getMoonConfig(state, req.query.printerId);
    const qs = new URLSearchParams();
    if (req.query.type) qs.set('type', String(req.query.type));
    if (req.query.vendor) qs.set('vendor', String(req.query.vendor));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const r = await moonFetch(cfg, `/kx/filament/profiles${suffix}`);
    const profiles = unwrapResult(await r.json().catch(() => null));
    res.json(Array.isArray(profiles) ? profiles : []);
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

router.post('/print', async (req, res) => {
  try {
    const state = readState();
    const cfg = getMoonConfig(state, req.body?.printerId);
    const { file_id, filament_assignments, excluded_objects, auto_leveling, jobId } = req.body || {};
    if (!file_id) return res.status(400).json({ error: '"file_id" é obrigatório' });

    const payload = { file_id };
    if (Array.isArray(filament_assignments)) payload.filament_assignments = filament_assignments;
    if (Array.isArray(excluded_objects)) payload.excluded_objects = excluded_objects;
    if (auto_leveling !== undefined) payload.auto_leveling = !!auto_leveling;

    const r = await moonFetch(cfg, '/kx/print', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const rawJson = await r.json().catch(() => ({}));
    const result = unwrapResult(rawJson);
    const printedFilename = String(
      (rawJson && rawJson.filename) ||
      (result && typeof result === 'object' && result.filename) ||
      req.body?.filename ||
      ''
    ).trim();

    if (jobId) {
      db.transaction(() => {
        const freshState = readState();
        const job = (freshState.schedule || []).find(j => j && j.id === jobId);
        if (job) {
          job.status = 'printing';
          job.serverUpdatedAt = Date.now();
          job.moonkobraFileId = String(file_id);
          if (printedFilename) job.moonkobraFileName = printedFilename;
          writeState(freshState);

          if (job.orderId || job.quoteId) {
            const order = job.orderId
              ? db.prepare('SELECT id, status FROM orders WHERE id = ?').get(job.orderId)
              : db.prepare('SELECT id, status FROM orders WHERE quote_id = ?').get(job.quoteId);
            if (order) {
              const st = normalizeOrderStatus(order.status);
              if (['novo', 'em_analise', 'orcado', 'aguardando_aprovacao', 'aprovado'].includes(st)) {
                db.prepare("UPDATE orders SET status = 'em_producao', updated_at = unixepoch() WHERE id = ?").run(order.id);
              }
            }
          }
        }
      })();
    }
    res.json({ ok: true, result, filename: printedFilename });
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

router.get('/history', async (req, res) => {
  try {
    const state = readState();
    const cfg = getMoonConfig(state, req.query.printerId);
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 30));
    const r = await moonFetch(cfg, `/kx/history?limit=${limit}&offset=0`);
    const hist = unwrapResult(await r.json().catch(() => null));
    res.json(Array.isArray(hist) ? hist : []);
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

router.get('/camera/snapshot', async (req, res) => {
  try {
    const state = readState();
    const cfg = getMoonConfig(state, req.query.printerId);
    const r = await moonFetch(cfg, '/api/camera/snapshot');
    const rawCt = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const safeCt = /^image\/[a-z0-9.+-]+$/i.test(rawCt) ? rawCt : 'image/jpeg';
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader('Content-Type', safeCt);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

router.webhookRouter = webhookRouter;
router.getMoonConfig = getMoonConfig;
router.moonFetch = moonFetch;
router.normalizeMoonState = normalizeMoonState;
router.unwrapResult = unwrapResult;

module.exports = router;

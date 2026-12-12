/**
 * HΦSTO — Express + SQLite backend
 */

const express      = require('express');
const cookieParser = require('cookie-parser');
const path         = require('path');

const { db, DB_PATH } = require('./server/db');
const {
  auth, API_TOKEN, COOKIE_SECURE,
  getUserFromSession, checkBearerToken, userCount,
} = require('./server/auth');
const authRoutes      = require('./server/routes/auth');
const orderRoutes     = require('./server/routes/orders');
const publicRoutes    = require('./server/routes/public');
const stateRoutes     = require('./server/routes/state');
const resourceRoutes  = require('./server/routes/resources');
const moonkobraRoutes = require('./server/routes/moonkobra');
const userRoutes      = require('./server/routes/users');

const PORT        = Number(process.env.PORT) || 8080;
const CORS_ORIGIN = (process.env.CORS_ORIGIN || '*').trim();
const PUBLIC_DIR  = path.join(__dirname, 'public');

function parseTrustProxy(raw) {
  if (raw === undefined || raw === '') return undefined;
  const clean = String(raw).trim().toLowerCase();
  if (clean === 'true') return true;
  if (clean === 'false' || clean === '0') return false;
  if (/^\d+$/.test(clean)) return Number(clean);
  return String(raw).trim();
}

function createApp() {
  const app = express();

  app.disable('x-powered-by');
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  if (trustProxy !== undefined) {
    app.set('trust proxy', trustProxy);
  }

  // ── Segurança HTTP ───────────────────────────────────────────────────────────

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
    if (COOKIE_SECURE) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(cookieParser());

  // ── Rotas HTML públicas & protegidas ─────────────────────────────────────────

  // Subdomínio pedidos.* tem prioridade antes do guard de login
  app.get('/', (req, res, next) => {
    const host = (req.headers.host || '').split(':')[0].toLowerCase();
    if (host.startsWith('pedidos.')) {
      return res.sendFile('Pedido.html', { root: PUBLIC_DIR });
    }
    next();
  });

  // Guard: protege index.html — redireciona para Login/Cadastro se não autenticado
  app.get(['/', '/index.html'], (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.query.demo === '1') return next();
    const sessId = req.cookies?.hfsto_sess;
    if (sessId && getUserFromSession(sessId)) return next();
    if (checkBearerToken(req)) return next();
    if (process.env.NODE_ENV !== 'production' && !API_TOKEN && userCount() === 0) return next();
    return res.redirect(302, userCount() > 0 ? '/login' : '/cadastro');
  });

  // Rotas limpas públicas
  app.get('/login',             (_req, res) => res.sendFile('Login.html',      { root: PUBLIC_DIR }));
  app.get('/cadastro',          (_req, res) => res.sendFile('Cadastro.html',   { root: PUBLIC_DIR }));
  app.get(['/pedido', '/pedidos'], (_req, res) => res.sendFile('Pedido.html',     { root: PUBLIC_DIR }));
  app.get(['/acompanhar', '/acompanhar/:os'], (_req, res) => res.sendFile('Acompanhar.html', { root: PUBLIC_DIR }));
  app.get(['/orcamento', '/orcamento/:token'],  (_req, res) => res.sendFile('Orcamento.html',  { root: PUBLIC_DIR }));
  app.get('/catalogo',          (_req, res) => res.sendFile('Catalogo.html',   { root: PUBLIC_DIR }));

  app.use(express.static(PUBLIC_DIR));

  // ── CORS & Cache-Control de API ──────────────────────────────────────────────

  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const origin = req.headers.origin;
    if (CORS_ORIGIN === '*') {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else {
      res.setHeader('Vary', 'Origin');
      if (origin && origin === CORS_ORIGIN) {
        res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
      }
    }
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Filename, X-Webhook-Secret');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  // ── Rotas de upload raw antes do express.json global ─────────────────────────

  // Webhook MoonKobra montado antes do express.json global (8mb) para aplicar limite estrito de 512kb + rate-limit
  app.use('/api/moonkobra/webhook', moonkobraRoutes.webhookRouter || moonkobraRoutes);
  app.use('/api/integrations/moonkobra/webhook', moonkobraRoutes.webhookRouter || moonkobraRoutes);

  app.use('/api/orders', orderRoutes); // /upload usa express.raw; POST / usa json; GET/PATCH/DELETE autenticados

  app.use('/api', express.json({ limit: '8mb' }));

  // ── Rotas públicas da API (sem auth) ─────────────────────────────────────────

  app.get('/api/health', (_req, res) => {
    let dbOk = false;
    let uploadsOk = false;
    try {
      const r = db.prepare('SELECT 1 AS ok').get();
      dbOk = !!(r && r.ok === 1);
    } catch { dbOk = false; }
    try {
      const { UPLOAD_DIR, ensureUploadDir } = require('./server/db');
      ensureUploadDir();
      require('fs').accessSync(UPLOAD_DIR, require('fs').constants.W_OK);
      uploadsOk = true;
    } catch { uploadsOk = false; }
    const healthy = dbOk && uploadsOk;
    res.status(healthy ? 200 : 503).json({
      ok: healthy,
      db: dbOk ? 'ok' : 'error',
      uploads: uploadsOk ? 'ok' : 'error',
      uptimeSec: Math.round(process.uptime()),
      ts: Date.now(),
    });
  });
  app.use('/api/auth',   authRoutes);
  app.use('/api/public', publicRoutes);

  // ── Auth global para tudo abaixo ─────────────────────────────────────────────

  app.use('/api', auth);

  // ── Rotas protegidas da API ──────────────────────────────────────────────────

  app.use('/api/moonkobra', moonkobraRoutes);
  app.use('/api/integrations/moonkobra', moonkobraRoutes);

  app.use('/api/users', userRoutes);
  app.use('/api', stateRoutes);              // /api/state, /api/calc, /api/export, /api/import
  app.use('/api', resourceRoutes);           // /api/printers, /api/materials, /api/jobs, etc.

  // ── 404 & Error Handler da API ───────────────────────────────────────────────

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint não encontrado' }));

  app.use((err, req, res, _next) => {
    const status = err.status || err.statusCode || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status >= 500) {
      console.error('[hphisto] Erro interno:', err.message);
    }
    const msg = status === 400 && err.type === 'entity.parse.failed'
      ? 'JSON inválido na requisição'
      : (process.env.NODE_ENV === 'production' && status >= 500 ? 'Erro interno do servidor' : (err.message || 'Erro'));
    if (req.path.startsWith('/api')) {
      return res.status(status).json({ error: msg });
    }
    res.status(status).send(msg);
  });

  return app;
}

const app = createApp();

if (require.main === module) {
  const server = app.listen(PORT, '0.0.0.0', () => {
    const authMode = API_TOKEN ? 'token ativo' : (userCount() > 0 ? 'contas ativas' : 'setup inicial');
    console.log(`HΦSTO  →  http://localhost:${PORT}  |  db: ${DB_PATH}  |  auth: ${authMode}`);
  });

  const shutdown = () => {
    server.close(() => {
      try { db.close(); } catch { /* ignore */ }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = { app, createApp };

const crypto = require('crypto');
const { db } = require('./db');

const API_TOKEN = (process.env.API_TOKEN || '').trim();
const COOKIE_SECURE = process.env.COOKIE_SECURE === 'true'
  || (process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production');
const SESSION_TTL = 30 * 24 * 3600; // 30 dias em segundos
const MAX_PASSWORD_LEN = 256;

// Comparação em tempo constante com validação de tamanho
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

// ── Senha ─────────────────────────────────────────────────────────────────────

const DUMMY_SALT = '00112233445566778899aabbccddeeff';

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LEN) return false;
  if (typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hash] = parts;
  if (!salt || !hash || !/^[0-9a-f]+$/i.test(hash) || hash.length !== 128) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hash, 'hex');
  if (storedBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(storedBuf, derived);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Valida e normaliza dados de cadastro; devolve { error } ou { email, name, password }
function validateNewUser({ email, password, name } = {}) {
  if (typeof email !== 'string' || typeof password !== 'string') {
    return { error: 'e-mail e senha são obrigatórios' };
  }
  if (name !== undefined && name !== null && typeof name !== 'string') return { error: 'nome inválido' };
  const cleanEmail = email.trim().toLowerCase();
  if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 254) return { error: 'e-mail inválido' };
  const pwErr = validatePassword(password);
  if (pwErr) return { error: pwErr };
  return { email: cleanEmail, name: (name || '').trim().slice(0, 120), password };
}

function validatePassword(password) {
  if (typeof password !== 'string') return 'senha obrigatória';
  if (password.length < 6) return 'senha muito curta (mín. 6)';
  if (password.length > MAX_PASSWORD_LEN) return 'senha muito longa';
  return null;
}

function dummyVerifyWork() {
  crypto.scryptSync('invalid-password-dummy-work', DUMMY_SALT, 64);
}

// ── Sessões ───────────────────────────────────────────────────────────────────

const _insertSession = db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)');
const _getSessionUser = db.prepare(
  'SELECT s.user_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > unixepoch()'
);
const _pruneSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= unixepoch()');
const _countUsers = db.prepare('SELECT COUNT(*) as c FROM users');
const _getUserRole = db.prepare('SELECT id, role FROM users WHERE id = ?');

// admin: tudo. operador: produção (pedidos, orçamentos, agenda, clientes, catálogo, estoque),
// sem financeiro, configurações, usuários, backups e chaves secretas.
const ROLES = ['admin', 'operador'];
function normalizeRole(r) {
  return ROLES.includes(r) ? r : 'operador';
}

let sessionOps = 0;

function createSession(userId) {
  const id = crypto.randomBytes(32).toString('hex');
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL;
  _insertSession.run(id, userId, expires);
  sessionOps++;
  if (sessionOps % 50 === 0) {
    try { _pruneSessions.run(); } catch { /* ignore */ }
  }
  return id;
}

function getUserFromSession(sessionId) {
  if (!sessionId || typeof sessionId !== 'string') return null;
  const row = _getSessionUser.get(sessionId);
  return row ? row.user_id : null;
}

function userCount() {
  return _countUsers.get().c;
}

// ── Rate limiting (in-process, fixed window por IP) ───────────────────────────

function makeRateLimiter(max, windowMs) {
  const store = new Map();
  return (req, res, next) => {
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const now = Date.now();
    let e = store.get(ip);
    if (!e || now > e.reset) {
      e = { count: 0, reset: now + windowMs };
      if (store.size >= 5000) {
        for (const [k, v] of store) {
          if (now > v.reset) store.delete(k);
        }
        if (store.size >= 5000) {
          const oldestKey = store.keys().next().value;
          if (oldestKey !== undefined) store.delete(oldestKey);
        }
      }
      store.set(ip, e);
    }
    e.count++;
    if (e.count > max) {
      const retry = Math.max(1, Math.ceil((e.reset - now) / 1000));
      return res.status(429).set('Retry-After', String(retry))
        .json({ error: 'Muitas tentativas — aguarde antes de tentar novamente.' });
    }
    next();
  };
}

const loginLimiter  = makeRateLimiter(10, 15 * 60 * 1000); // 10 tentativas / 15 min
const signupLimiter = makeRateLimiter(5,  60 * 60 * 1000); // 5 cadastros   /  1 h
const orderLimiter  = makeRateLimiter(30, 60 * 60 * 1000); // 30 pedidos    /  1 h
const publicLimiter = makeRateLimiter(60, 15 * 60 * 1000); // 60 consultas/aprovações / 15 min

function checkBearerToken(req) {
  if (!API_TOKEN) return false;
  const header = req.headers['authorization'] || '';
  if (!header.startsWith('Bearer ')) return false;
  return safeEqual(header.slice(7), API_TOKEN);
}

// ── Middleware de autenticação ────────────────────────────────────────────────

// Quem está fazendo a requisição: { id, role, mode } ou null
function resolveActor(req) {
  // 1. Sessão de usuário (contas cadastradas)
  const sessId = req.cookies?.hfsto_sess;
  const userId = sessId ? getUserFromSession(sessId) : null;
  if (userId) {
    const u = _getUserRole.get(userId);
    if (u) return { id: u.id, role: normalizeRole(u.role), mode: 'session' };
  }

  // 2. Bearer API_TOKEN (integrações e scripts) tem acesso total
  if (checkBearerToken(req)) return { id: 0, role: 'admin', mode: 'token' };

  // 3. Modo aberto: apenas em desenvolvimento quando não há API_TOKEN nem usuários cadastrados
  if (process.env.NODE_ENV !== 'production' && !API_TOKEN && userCount() === 0) {
    return { id: 0, role: 'admin', mode: 'dev' };
  }
  return null;
}

function auth(req, res, next) {
  const actor = resolveActor(req);
  if (!actor) return res.status(401).json({ error: 'Unauthorized' });
  req.user = actor;
  next();
}

function isAdmin(req) {
  return !!(req.user && req.user.role === 'admin');
}

function requireAdmin(req, res, next) {
  const actor = req.user || resolveActor(req);
  if (!actor) return res.status(401).json({ error: 'Unauthorized' });
  req.user = actor;
  if (actor.role !== 'admin') return res.status(403).json({ error: 'Apenas administradores podem fazer isso' });
  next();
}

module.exports = {
  API_TOKEN, COOKIE_SECURE, SESSION_TTL, MAX_PASSWORD_LEN,
  safeEqual, checkBearerToken,
  hashPassword, verifyPassword, dummyVerifyWork,
  EMAIL_RE, validateNewUser, validatePassword,
  createSession, getUserFromSession, userCount,
  ROLES, normalizeRole, resolveActor, auth, isAdmin, requireAdmin,
  makeRateLimiter, loginLimiter, signupLimiter, orderLimiter, publicLimiter,
};

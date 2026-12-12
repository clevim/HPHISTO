const express = require('express');
const { db } = require('../db');
const {
  hashPassword, verifyPassword, dummyVerifyWork,
  createSession, getUserFromSession, userCount,
  checkBearerToken, loginLimiter, signupLimiter, auth,
  validateNewUser, validatePassword, normalizeRole,
  API_TOKEN, COOKIE_SECURE, SESSION_TTL,
} = require('../auth');

const router = express.Router();

const _getUserById = db.prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?');
const _getUserByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
const _getUserIdByEmail = db.prepare('SELECT id FROM users WHERE email = ?');
const _insertUser = db.prepare("INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, 'admin')");
const _deleteSession = db.prepare('DELETE FROM sessions WHERE id = ?');
const _updatePassword = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?');
const _revokeOtherSessions = db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?');

function cookieOpts(remember) {
  const opts = {
    httpOnly: true,
    sameSite: 'strict',
    secure: COOKIE_SECURE,
    path: '/',
  };
  if (remember !== false) opts.maxAge = SESSION_TTL * 1000;
  return opts;
}

router.get('/me', (req, res) => {
  const sessId = req.cookies?.hfsto_sess;
  const userId = getUserFromSession(sessId);
  if (userId) {
    const user = _getUserById.get(userId);
    if (user) return res.json({ ...user, role: normalizeRole(user.role), mode: 'session' });
  }
  if (checkBearerToken(req)) {
    return res.json({ id: 0, email: 'operator@hosto.local', name: 'Token de API', role: 'admin', mode: 'token' });
  }
  const count = userCount();
  if (process.env.NODE_ENV !== 'production' && !API_TOKEN && count === 0) {
    return res.json({ id: 0, email: 'dev@hphisto.local', name: 'Modo Local', role: 'admin', mode: 'dev' });
  }
  res.status(401).json({ error: 'not authenticated', hasUsers: count > 0 });
});

router.post('/signup', signupLimiter, (req, res) => {
  const v = validateNewUser(req.body || {});
  if (v.error) return res.status(400).json({ error: v.error });

  const usersNow = userCount();
  const requireTokenFirst = process.env.REQUIRE_TOKEN_FOR_FIRST_USER === 'true' && !!API_TOKEN;
  if (usersNow > 0 || requireTokenFirst) {
    if (!checkBearerToken(req)) {
      return res.status(403).json({
        error: usersNow > 0
          ? 'Cadastro desativado — sistema já configurado. Use o token de API para criar usuários adicionais.'
          : 'Token de API obrigatório para o primeiro cadastro.',
      });
    }
  }

  const existing = _getUserIdByEmail.get(v.email);
  if (existing) return res.status(409).json({ error: 'e-mail já cadastrado' });

  try {
    const result = _insertUser.run(v.email, v.name, hashPassword(v.password));
    const sessId = createSession(result.lastInsertRowid);
    res.cookie('hfsto_sess', sessId, cookieOpts(true));
    return res.status(201).json({ ok: true });
  } catch (err) {
    if (err && (err.code === 'SQLITE_CONSTRAINT_UNIQUE' || String(err.message).includes('UNIQUE'))) {
      return res.status(409).json({ error: 'e-mail já cadastrado' });
    }
    throw err;
  }
});

router.post('/login', loginLimiter, (req, res) => {
  const { email, password, remember } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return res.status(400).json({ error: 'e-mail e senha são obrigatórios' });
  }

  const user = _getUserByEmail.get(email.trim().toLowerCase());
  if (!user) {
    dummyVerifyWork();
    return res.status(401).json({ error: 'e-mail ou senha inválidos' });
  }
  if (!verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'e-mail ou senha inválidos' });
  }
  const sessId = createSession(user.id);
  res.cookie('hfsto_sess', sessId, cookieOpts(remember !== false));
  res.json({ ok: true });
});

router.post('/password', auth, (req, res) => {
  const sessId = req.cookies?.hfsto_sess;
  const userId = getUserFromSession(sessId);
  if (!userId) return res.status(403).json({ error: 'Alteração de senha requer sessão de usuário ativa.' });

  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'senhas obrigatórias' });
  }
  const pwErr = validatePassword(newPassword);
  if (pwErr) return res.status(400).json({ error: 'nova ' + pwErr });

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user || !verifyPassword(currentPassword, user.password_hash)) {
    return res.status(401).json({ error: 'senha atual incorreta' });
  }
  _updatePassword.run(hashPassword(newPassword), userId);
  _revokeOtherSessions.run(userId, sessId);
  res.json({ ok: true });
});

router.post('/logout', (req, res) => {
  const sessId = req.cookies?.hfsto_sess;
  if (sessId) _deleteSession.run(sessId);
  const clearOpts = { httpOnly: true, sameSite: 'strict', secure: COOKIE_SECURE, path: '/' };
  res.clearCookie('hfsto_sess', clearOpts);
  res.clearCookie('hfsto_sid', clearOpts);
  res.json({ ok: true });
});

module.exports = router;

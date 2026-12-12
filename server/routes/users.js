// Gestão de usuários pelo painel: só administradores (ou o API_TOKEN).
// Papéis: admin (tudo) e operador (produção, sem financeiro/configurações/usuários/backups).
const express = require('express');
const { db } = require('../db');
const { hashPassword, validateNewUser, validatePassword, requireAdmin, ROLES } = require('../auth');

const router = express.Router();
router.use(requireAdmin);

const _list = db.prepare('SELECT id, email, name, role, created_at FROM users ORDER BY id');
const _get = db.prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?');
const _byEmail = db.prepare('SELECT id FROM users WHERE email = ?');
const _insert = db.prepare('INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)');
const _setPw = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?');
const _setRole = db.prepare('UPDATE users SET role = ? WHERE id = ?');
const _revokeAll = db.prepare('DELETE FROM sessions WHERE user_id = ?');
const _delete = db.prepare('DELETE FROM users WHERE id = ?');
const _count = db.prepare('SELECT COUNT(*) AS c FROM users');
const _admins = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'");

function parseId(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parseRole(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  return ROLES.includes(raw) ? raw : null;
}

router.get('/', (req, res) => {
  const me = req.user && req.user.mode === 'session' ? req.user.id : null;
  res.json(_list.all().map(u => ({ ...u, isMe: u.id === me })));
});

router.post('/', (req, res) => {
  const v = validateNewUser(req.body || {});
  if (v.error) return res.status(400).json({ error: v.error });
  const role = parseRole(req.body.role, 'operador');
  if (!role) return res.status(400).json({ error: 'Papel inválido' });
  if (_byEmail.get(v.email)) return res.status(409).json({ error: 'e-mail já cadastrado' });
  const r = _insert.run(v.email, v.name, hashPassword(v.password), role);
  res.status(201).json(_get.get(r.lastInsertRowid));
});

// Troca o papel. Não deixa o estúdio sem administrador.
router.patch('/:id', (req, res) => {
  const id = parseId(req.params.id);
  const user = id && _get.get(id);
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });
  const role = parseRole(req.body?.role, null);
  if (!role) return res.status(400).json({ error: 'Papel inválido' });
  if (user.role === 'admin' && role !== 'admin' && _admins.get().c <= 1) {
    return res.status(409).json({ error: 'O estúdio precisa de pelo menos um administrador' });
  }
  db.transaction(() => {
    _setRole.run(role, id);
    // Rebaixado: encerra as sessões para o novo papel valer já
    if (user.role === 'admin' && role !== 'admin') _revokeAll.run(id);
  })();
  res.json(_get.get(id));
});

// Redefine a senha de outro usuário (ex.: esqueceu) e encerra as sessões dele
router.post('/:id/password', (req, res) => {
  const id = parseId(req.params.id);
  if (!id || !_get.get(id)) return res.status(404).json({ error: 'Usuário não encontrado' });
  const pwErr = validatePassword(req.body?.password);
  if (pwErr) return res.status(400).json({ error: pwErr });
  db.transaction(() => {
    _setPw.run(hashPassword(req.body.password), id);
    _revokeAll.run(id);
  })();
  res.json({ ok: true });
});

router.delete('/:id', (req, res) => {
  const id = parseId(req.params.id);
  const user = id && _get.get(id);
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });
  if (req.user && req.user.mode === 'session' && id === req.user.id) {
    return res.status(409).json({ error: 'Você não pode remover a própria conta' });
  }
  if (_count.get().c <= 1) return res.status(409).json({ error: 'Não é possível remover o último usuário' });
  if (user.role === 'admin' && _admins.get().c <= 1) {
    return res.status(409).json({ error: 'Não é possível remover o último administrador' });
  }
  db.transaction(() => {
    _revokeAll.run(id);
    _delete.run(id);
  })();
  res.json({ ok: true });
});

module.exports = router;

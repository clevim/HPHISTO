// Gestão de usuários pelo painel (qualquer usuário logado ou o API_TOKEN).
// Todos os usuários têm o mesmo acesso ao estúdio; não há papéis.
const express = require('express');
const { db } = require('../db');
const { hashPassword, validateNewUser, validatePassword, getUserFromSession } = require('../auth');

const router = express.Router();

const _list = db.prepare('SELECT id, email, name, created_at FROM users ORDER BY id');
const _get = db.prepare('SELECT id, email, name, created_at FROM users WHERE id = ?');
const _byEmail = db.prepare('SELECT id FROM users WHERE email = ?');
const _insert = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)');
const _setPw = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?');
const _revokeAll = db.prepare('DELETE FROM sessions WHERE user_id = ?');
const _delete = db.prepare('DELETE FROM users WHERE id = ?');
const _count = db.prepare('SELECT COUNT(*) AS c FROM users');

function currentUserId(req) {
  return getUserFromSession(req.cookies?.hfsto_sess);
}

function parseId(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

router.get('/', (req, res) => {
  const me = currentUserId(req);
  res.json(_list.all().map(u => ({ ...u, isMe: u.id === me })));
});

router.post('/', (req, res) => {
  const v = validateNewUser(req.body || {});
  if (v.error) return res.status(400).json({ error: v.error });
  if (_byEmail.get(v.email)) return res.status(409).json({ error: 'e-mail já cadastrado' });
  const r = _insert.run(v.email, v.name, hashPassword(v.password));
  res.status(201).json(_get.get(r.lastInsertRowid));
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
  if (!id || !_get.get(id)) return res.status(404).json({ error: 'Usuário não encontrado' });
  if (id === currentUserId(req)) return res.status(409).json({ error: 'Você não pode remover a própria conta' });
  if (_count.get().c <= 1) return res.status(409).json({ error: 'Não é possível remover o último usuário' });
  db.transaction(() => {
    _revokeAll.run(id);
    _delete.run(id);
  })();
  res.json({ ok: true });
});

module.exports = router;

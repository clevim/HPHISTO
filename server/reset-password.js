#!/usr/bin/env node
/*
 * Redefine a senha de um usuário direto no banco (para quando ninguém consegue entrar).
 *   node server/reset-password.js <email> [nova-senha] [--admin]
 *   docker exec -it -u node hfsto node server/reset-password.js <email>
 * Sem nova senha, gera uma aleatória. Encerra todas as sessões do usuário.
 * --admin também torna o usuário administrador (para recuperar o acesso total).
 */
const crypto = require('crypto');
const { db } = require('./db');
const { hashPassword, validatePassword } = require('./auth');

function main(argv) {
  const promote = argv.includes('--admin');
  const [email, given] = argv.filter(a => a !== '--admin');
  if (!email) {
    const users = db.prepare('SELECT email FROM users ORDER BY id').all().map(u => u.email);
    console.error('Uso: node server/reset-password.js <email> [nova-senha] [--admin]');
    console.error('Usuários:', users.length ? users.join(', ') : '(nenhum)');
    return 1;
  }
  const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email.trim().toLowerCase());
  if (!user) {
    console.error(`Usuário não encontrado: ${email}`);
    return 1;
  }
  const password = given || crypto.randomBytes(9).toString('base64url');
  const err = validatePassword(password);
  if (err) {
    console.error(err);
    return 1;
  }
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    if (promote) db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id);
  })();
  console.log(`Senha de ${user.email} redefinida${given ? '.' : `: ${password}`}${promote ? ' (agora administrador)' : ''}`);
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { main };

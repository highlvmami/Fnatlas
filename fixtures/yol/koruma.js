import { db } from './db.js';

export function girisGerekli(req, res, next) {
  const user = db.prepare('SELECT id, role FROM users WHERE token = ?').get(req.headers.token);
  if (!user) return res.status(401).end();
  req.user = user;
  next();
}
export function sayac(req, res, next) {
  db.prepare('UPDATE stats SET hits = hits + 1').run();
  next();
}

import { db } from '../db.js';

const LIST = 'SELECT * FROM posts';
export function listPosts() {
  return db.prepare(LIST).all().map(toPost);
}
export function createPost(user, text) {
  const id = db.prepare('INSERT INTO posts (user, text) VALUES (?, ?)').run(user.id, text).lastInsertRowid;
  return getPost(id);
}
export function getPost(id) {
  return toPost(db.prepare('SELECT * FROM posts WHERE id = ?').get(id));
}
function toPost(row) {
  return { id: row.id, text: row.text };
}

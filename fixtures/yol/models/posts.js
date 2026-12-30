import { db } from '../db.js';

const LIST = 'SELECT p.id, p.text, u.name FROM posts p JOIN users u ON u.id = p.user_id';
export function listPosts() {
  return db.prepare(LIST).all().map(withTags);
}
function withTags(post) {
  return { ...post, tags: db.prepare('SELECT tag FROM tags WHERE post_id = ?').all(post.id) };
}
export function createPost(userId, text, tags) {
  const id = db.prepare('INSERT INTO posts (user_id, text) VALUES (?, ?)').run(userId, text).lastInsertRowid;
  const add = db.prepare('INSERT INTO tags (post_id, tag) VALUES (?, ?)');
  for (const t of tags) add.run(id, t);
  return id;
}
export function deletePost(id) {
  db.prepare('DELETE FROM tags WHERE post_id = ?').run(id);
  db.prepare('DELETE FROM posts WHERE id = ?').run(id);
}
export const listTags = (sort) => db.prepare(`SELECT tag, COUNT(*) AS n FROM tags GROUP BY tag ORDER BY ${sort}`).all();

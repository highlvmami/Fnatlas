import { db } from '../db.js';

export const setRole = (id, role) => db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
export const removeUser = (id) => db.prepare('DELETE FROM users WHERE id = ?').run(id);

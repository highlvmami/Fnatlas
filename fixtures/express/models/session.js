import { db } from '../db.js';
export const findSession = (cookie) => db.prepare('SELECT * FROM sessions WHERE id = ?').get(cookie);

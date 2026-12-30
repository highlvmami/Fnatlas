import { findSession } from './models/session.js';

export function requireAuth(req, res, next) {
  req.user = findSession(req.headers.cookie);
  if (!req.user) return res.status(401).end();
  next();
}
export const errors = (err, req, res, next) => {
  res.status(500).json({ error: err.message });
};

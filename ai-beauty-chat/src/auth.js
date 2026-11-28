import { timingSafeEqual, createHash } from 'node:crypto';

export function passwordMatches(actual, expected) {
  const hash = value => createHash('sha256').update(value).digest();
  return typeof actual === 'string' && timingSafeEqual(hash(actual), hash(expected));
}
export function requireAdmin(req, res, next) {
  if (!req.session.isAdmin) return res.status(401).json({ error: 'Необходим вход в административную панель.' });
  next();
}

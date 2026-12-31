import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const TWELVE_HOURS = 12 * 60 * 60 * 1000;
export const MIN_PASSWORD = 10;

export function createAuth(db, password, { secure }) {
  const ready = typeof password === 'string' && password.length >= MIN_PASSWORD;
  // Kept only as a slow hash in memory; the password itself is never stored or logged.
  const salt = randomBytes(16);
  const hash = (p) => scryptSync(p, salt, 32);
  const expected = ready ? hash(password) : null;
  // Changing the password in .env signs everyone out.
  const tag = ready ? createHmac('sha256', db.secret).update(`pw:${password}`).digest('hex') : '';
  const name = secure ? '__Host-admin' : 'admin';
  const id = (token) => createHash('sha256').update(token).digest('hex');
  const cookie = (value, age) => `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`;
  const tokenFrom = (req) => (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

  return {
    ready,
    check: (attempt) => ready && attempt.length <= 200 && timingSafeEqual(hash(attempt), expected),
    signIn() {
      const token = randomBytes(32).toString('base64url');
      db.run('INSERT INTO sessions VALUES (?, ?, ?, ?)', id(token), randomBytes(24).toString('base64url'), tag, Date.now() + TWELVE_HOURS);
      return cookie(token, TWELVE_HOURS / 1000);
    },
    session(req) {
      const token = tokenFrom(req);
      if (!ready || !token) return null;
      return db.get('SELECT id, csrf FROM sessions WHERE id = ? AND password_tag = ? AND expires_at > ?', id(token), tag, Date.now()) ?? null;
    },
    signOut(session) {
      db.run('DELETE FROM sessions WHERE id = ?', session.id);
      return cookie('', 0);
    },
  };
}

// Spam protection and rate limits, with no outside service.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Refusal } from './http.mjs';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const MIN_FILL_TIME = 2_000;

export function createGuard(db) {
  const sign = (text) => createHmac('sha256', db.secret).update(text).digest('base64url');
  // Visitors are counted under a scrambled key, so plain IP addresses are never stored.
  const visitor = (ip) => sign(`ip:${ip}`).slice(0, 22);
  const count = (key, window) => db.get('SELECT count(*) AS n FROM hits WHERE key = ? AND at > ?', key, Date.now() - window).n;
  const hit = (key) => db.run('INSERT INTO hits VALUES (?, ?)', key, Date.now());

  return {
    /** A signed timestamp handed out when the page loads. */
    token: () => { const at = String(Date.now()); return `${at}.${sign(`form:${at}`)}`; },

    /** Hidden trap field plus minimum fill time. */
    checkHuman(form) {
      const [at = '', mac = ''] = String(form.get('token') ?? '').split('.');
      const good = Buffer.from(sign(`form:${at}`)), given = Buffer.from(mac);
      if (good.length !== given.length || !timingSafeEqual(good, given)) throw new Refusal(400, 'The page is out of date. Please send it again.', { code: 'token' });
      const age = Date.now() - Number(at);
      if (age > DAY) throw new Refusal(400, 'The page was open for a long time. Please send it again.', { code: 'token' });
      if (age < MIN_FILL_TIME) throw new Refusal(400, 'That was very quick. Please wait a moment and send it again.');
      if (String(form.get('company') ?? '') !== '') throw new Refusal(400, 'This could not be sent. Please call instead.');
    },

    /** Call before doing any work: stops floods of bad requests. */
    attempt(ip, kind) {
      const key = `try:${kind}:${visitor(ip)}`;
      if (count(key, 10 * MINUTE) >= 30) throw new Refusal(429, 'Too many tries. Please wait 10 minutes, or call.');
      hit(key);
    },

    /** At most 5 accepted quotes, and 5 accepted bookings, per visitor per hour. */
    checkAccepted(ip, kind) {
      if (count(`ok:${kind}:${visitor(ip)}`, HOUR) >= 5) throw new Refusal(429, 'You have sent several requests already. Please call, or try again in an hour.');
    },
    accepted: (ip, kind) => hit(`ok:${kind}:${visitor(ip)}`),

    /** 5 wrong passwords lock the login for 15 minutes for that visitor. */
    loginLocked: (ip) => count(`login:${visitor(ip)}`, 15 * MINUTE) >= 5,
    loginFailed: (ip) => hit(`login:${visitor(ip)}`),
    loginWorked: (ip) => db.run('DELETE FROM hits WHERE key = ?', `login:${visitor(ip)}`),

    cleanUp() {
      db.run('DELETE FROM hits WHERE at < ?', Date.now() - DAY);
      db.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
    },
  };
}

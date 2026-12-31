import { createServer } from 'node:http';
import { join } from 'node:path';
import { createAdmin } from './admin.mjs';
import { createAuth } from './auth.mjs';
import { createBookings } from './bookings.mjs';
import { clock, longDate } from './calendar.mjs';
import { openDatabase } from './db.mjs';
import { contact, deletePhoto, details, MAX_BODY, savePhoto } from './forms.mjs';
import { createGuard } from './guard.mjs';
import { checkOrigin, readForm, Refusal, send, sendJson } from './http.mjs';
import { loadPages, servePage } from './static.mjs';

const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/**
 * Builds the whole site: pages, forms and admin.
 * options: { config, pagesDir, dataDir, password, secure, trustProxy }
 */
export function createApp({ config, pagesDir, dataDir, password, secure = false, trustProxy = false }) {
  const db = openDatabase(dataDir), uploadDir = join(dataDir, 'uploads');
  const guard = createGuard(db), bookings = createBookings(db, config.booking), auth = createAuth(db, password, { secure });
  const admin = createAdmin({ db, auth, guard, bookings, config, uploadDir });
  const pages = loadPages(pagesDir);

  // Behind a hosting provider's proxy, the visitor's address is the last one the proxy added.
  const ipOf = (req) => (trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress || 'unknown';

  const api = {
    'GET /api/availability': (req, res) => sendJson(res, 200, { token: guard.token(), days: bookings.availability() }),

    async 'POST /api/quote'(req, res, ip) {
      guard.attempt(ip, 'quote');
      const form = await readForm(req, MAX_BODY);
      guard.checkHuman(form);
      const who = contact(form), text = details(form);
      guard.checkAccepted(ip, 'quote');
      const photo = await savePhoto(form, uploadDir);
      try {
        db.run('INSERT INTO quotes (created_at, name, phone, details, photo) VALUES (?, ?, ?, ?, ?)', Date.now(), who.name, who.phone, text, photo);
      } catch (error) {
        await deletePhoto(photo, uploadDir);
        throw error;
      }
      guard.accepted(ip, 'quote');
      sendJson(res, 201, { ok: true });
    },

    async 'POST /api/booking'(req, res, ip) {
      guard.attempt(ip, 'booking');
      const form = await readForm(req, 64 * 1024);
      guard.checkHuman(form);
      const who = contact(form);
      guard.checkAccepted(ip, 'booking');
      const made = bookings.create({ ...who, date: String(form.get('date') ?? ''), time: String(form.get('time') ?? '') });
      guard.accepted(ip, 'booking');
      sendJson(res, 201, { ok: true, status: made.status, when: `${longDate(made.date)}, ${clock(made.time)}` });
    },
  };

  const server = createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('cross-origin-opener-policy', 'same-origin');
    res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('content-security-policy', CSP);
    if (secure) res.setHeader('strict-transport-security', 'max-age=31536000');

    let path = '/';
    try {
      path = new URL(req.url, 'http://site').pathname;
      const ip = ipOf(req), reading = req.method === 'GET' || req.method === 'HEAD';
      if (!reading) {
        if (req.method !== 'POST') throw new Refusal(405, 'Not allowed.');
        checkOrigin(req);
      }
      if (path === '/admin' || path.startsWith('/admin/')) return await admin(req, res, path, ip);
      const action = api[`${reading ? 'GET' : 'POST'} ${path}`];
      if (action) return await action(req, res, ip);
      if (path.startsWith('/api/')) throw new Refusal(404, 'Not found.');
      if (!reading) throw new Refusal(405, 'Not allowed.');
      if (path.length > 1 && path.endsWith('/') && pages.has(path.slice(0, -1))) return send(res, 301, '', { location: path.slice(0, -1) });
      if (servePage(pages, req, res, path) || servePage(pages, req, res, '/404', 404)) return;
      throw new Refusal(404, 'Not found.');
    } catch (error) {
      if (res.headersSent) return res.destroy();
      const known = error instanceof Refusal;
      if (!known) console.error(new Date().toISOString(), req.method, path, error);
      if (error.cutOff) res.setHeader('connection', 'close');
      const message = known ? error.message : 'Something went wrong on our side, so this was not sent. Please call instead.';
      if (path.startsWith('/admin')) return send(res, known ? error.status : 500, message, { 'content-type': 'text/plain; charset=utf-8' });
      sendJson(res, known ? error.status : 500, { ok: false, message, ...(known && error.extra) });
    }
  });
  server.requestTimeout = 60_000;
  server.headersTimeout = 15_000;

  guard.cleanUp();
  const timer = setInterval(guard.cleanUp, 60 * 60 * 1000);
  timer.unref();
  server.on('close', () => { clearInterval(timer); db.close(); });
  return { server, adminReady: auth.ready };
}

import { createReadStream, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { prettyPhone } from '../shared/phone.mjs';
import { MIN_PASSWORD } from './auth.mjs';
import { addDays, clock, isDate, longDate, today } from './calendar.mjs';
import { deletePhoto } from './forms.mjs';
import { readForm, redirect, Refusal, send, sendJson } from './http.mjs';

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const CSS = `
:root{--spruce:#143f35;--tomato:#ff6a4d;--ink:#11261f;--soft:#4a6058;--mist:#f1f5f2;--line:#c5d3cb}
*{box-sizing:border-box;margin:0}body{font:400 1.0625rem/1.55 system-ui,sans-serif;color:var(--ink);background:var(--mist)}
header{background:var(--spruce);color:#fff}header div{display:flex;gap:16px;align-items:center;justify-content:space-between;min-height:68px}
.wrap{width:min(960px,100% - 32px);margin-inline:auto}main{padding:32px 0 80px;display:grid;gap:44px}
h1{font-size:1.25rem}h2{font-size:1.5rem;margin-bottom:14px}h3{font-size:1.0625rem}
.card{background:#fff;border:1px solid var(--line);border-radius:8px;padding:18px 20px;display:flex;flex-wrap:wrap;gap:14px 24px;justify-content:space-between;align-items:flex-start}
.card+.card{margin-top:10px}.card>div:first-child{flex:1 1 300px;min-width:0;overflow-wrap:anywhere}
.when{font-weight:700;font-size:1.1875rem}.soft,small{color:var(--soft)}.text{white-space:pre-wrap;margin-top:8px}
.acts{display:flex;flex-wrap:wrap;gap:8px}form{margin:0}
button,.btn{font:600 1rem system-ui,sans-serif;white-space:nowrap;min-height:44px;padding:0 18px;border-radius:8px;border:1.5px solid #7b9187;background:#fff;color:var(--ink);cursor:pointer}
.go{background:var(--spruce);border-color:var(--spruce);color:#fff}header button{background:none;color:#fff;border-color:#ffffff80}
input,select{font:400 1rem system-ui,sans-serif;min-height:44px;padding:0 12px;border:1.5px solid #7b9187;border-radius:8px;background:#fff;color:var(--ink);width:100%}
label{font-weight:600;display:grid;gap:6px}.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;align-items:end;width:100%}
.note{background:#fff;border-left:4px solid var(--spruce);padding:12px 16px}.bad{border-color:#b3261e}
.tag{font-size:.9375rem;font-weight:600;color:var(--soft)}img{display:block;width:120px;height:120px;object-fit:cover;border-radius:6px;margin-top:10px}
a{color:inherit}:focus-visible{outline:3px solid var(--tomato);outline-offset:2px}summary{cursor:pointer;font-weight:600;padding:8px 0}
.login{max-width:400px;margin:12vh auto;padding:0 20px;display:grid;gap:18px}[hidden]{display:none!important}`;

const page = (title, body, script = false) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><style>${CSS}</style>${script ? '<script src="/admin/admin.js" defer></script>' : ''}</head><body>${body}</body></html>`;

// Asks before deleting, and says when something new has arrived since the page was opened.
const SCRIPT = `
document.addEventListener('submit', (e) => { const q = e.target.dataset.ask; if (q && !confirm(q)) e.preventDefault(); });
const box = document.getElementById('fresh'), start = box && Number(box.dataset.latest), title = document.title;
if (box) setInterval(async () => {
  try {
    const r = await fetch('/admin/latest'); if (!r.ok) return;
    if ((await r.json()).latest > start) { box.hidden = false; document.title = '(new) ' + title; }
  } catch {}
}, 30000);`;

const notices = new Map(Object.entries({
  confirm: 'Booking confirmed.', decline: 'Booking declined. The time is open again.', cancel: 'Booking cancelled. The time is open again.',
  stale: 'That booking had already changed, so nothing was done.', done: 'Quote request marked as done.', reopen: 'Quote request moved back to new.',
  deleted: 'Deleted.', blocked: 'Blocked. Clients can no longer choose this.', unblocked: 'Open again.',
  dates: 'Nothing was blocked. Choose today or a later date, with the last day no more than 366 days after the first.', time: 'Nothing was blocked. Choose a time from the list.',
}));

export function createAdmin({ db, auth, guard, bookings, config, uploadDir }) {
  const zone = config.booking.timezone;
  const stamp = (ms) => new Intl.DateTimeFormat('en-US', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' }).format(ms);
  const html = (res, status, body, headers = {}) => send(res, status, body, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', ...headers });
  const latest = () => db.get('SELECT max(coalesce((SELECT max(created_at) FROM quotes), 0), coalesce((SELECT max(created_at) FROM bookings), 0)) AS at').at;

  const loginPage = (error = '') => page('Admin sign in', `<main class="login"><h1>${esc(config.name)}: admin</h1>${error && `<p class="note bad" role="alert">${esc(error)}</p>`}<form method="post" action="/admin/login"><label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label><button class="go" style="margin-top:16px;width:100%">Sign in</button></form></main>`);
  const lockedPage = () => page('Admin is locked', `<main class="login"><h1>Admin is locked</h1><p>Open the file <strong>.env</strong> in the project folder, set <strong>ADMIN_PASSWORD</strong> to at least ${MIN_PASSWORD} characters, save it and start the site again.</p></main>`);

  function dashboard(session, notice) {
    const now = today(zone);
    const act = (path, label, { id = '', cls = '', ask = '', extra = '' } = {}) =>
      `<form method="post" action="/admin/${path}"${ask ? ` data-ask="${esc(ask)}"` : ''}><input type="hidden" name="csrf" value="${esc(session.csrf)}">${id !== '' ? `<input type="hidden" name="id" value="${esc(id)}">` : ''}${extra}<button class="${cls}">${label}</button></form>`;
    const person = (r) => `<p><strong>${esc(r.name)}</strong>, <a href="tel:${esc(r.phone)}">${esc(prettyPhone(r.phone))}</a></p>`;
    const none = (t) => `<p class="soft">${t}</p>`;

    const booking = (b, buttons) => `<div class="card" data-booking="${b.id}"><div><p class="when">${esc(longDate(b.date))}, ${esc(clock(b.time))}</p>${person(b)}<small>Requested ${esc(stamp(b.created_at))}${b.date < now ? '. This date has passed.' : ''}</small></div><div class="acts">${buttons}</div></div>`;
    const list = (where, ...args) => db.all(`SELECT * FROM bookings WHERE ${where}`, ...args);
    const pending = list("status = 'pending' ORDER BY date, time"), confirmed = list("status = 'confirmed' AND date >= ? ORDER BY date, time", now);
    const past = list("status IN ('declined', 'cancelled') OR (status = 'confirmed' AND date < ?) ORDER BY date DESC, time DESC LIMIT 100", now);
    const remove = (b) => act('booking/delete', 'Delete', { id: b.id, ask: `Delete the booking from ${b.name}? This cannot be undone.` });

    const quote = (q) => `<div class="card" data-quote="${q.id}"><div>${person(q)}<p class="text">${q.details ? esc(q.details) : '<span class="soft">No description</span>'}</p>${q.photo ? `<a href="/admin/photo/${esc(q.photo)}" target="_blank"><img src="/admin/photo/${esc(q.photo)}" alt="Photo sent by ${esc(q.name)}" loading="lazy"></a>` : ''}<small>Sent ${esc(stamp(q.created_at))}</small></div><div class="acts">${q.status === 'new' ? act('quote/done', 'Mark as done', { id: q.id, cls: 'go' }) : act('quote/reopen', 'Move to new', { id: q.id })}${act('quote/delete', 'Delete', { id: q.id, ask: `Delete the quote request from ${q.name}? This cannot be undone.` })}</div></div>`;
    const quotes = db.all("SELECT * FROM quotes WHERE status = 'new' ORDER BY created_at DESC"), done = db.all("SELECT * FROM quotes WHERE status = 'done' ORDER BY created_at DESC LIMIT 100");
    const blocks = db.all('SELECT * FROM blocks WHERE date >= ? ORDER BY date, time', now);

    return page(`Admin: ${pending.length} to confirm, ${quotes.length} new quotes`, `<header><div class="wrap"><h1>${esc(config.name)}</h1>${act('logout', 'Sign out')}</div></header><main class="wrap">
<p class="note" id="fresh" data-latest="${latest()}" role="status" hidden>Something new has arrived. <a href="/admin">Show it</a></p>
${notice ? `<p class="note" role="status">${esc(notice)}</p>` : ''}
<section aria-labelledby="h1"><h2 id="h1">Bookings to confirm (${pending.length})</h2>${pending.map((b) => booking(b, act('booking/confirm', 'Confirm', { id: b.id, cls: 'go' }) + act('booking/decline', 'Decline', { id: b.id, ask: `Decline ${b.name}? The time opens up for other clients.` }))).join('') || none('Nothing is waiting. New bookings appear here, and their time is held until you confirm or decline.')}</section>
<section aria-labelledby="h2"><h2 id="h2">Confirmed bookings (${confirmed.length})</h2>${confirmed.map((b) => booking(b, act('booking/cancel', 'Cancel booking', { id: b.id, ask: `Cancel the booking for ${b.name}? The time opens up for other clients.` }))).join('') || none('No confirmed bookings ahead.')}</section>
<section aria-labelledby="h3"><h2 id="h3">New quote requests (${quotes.length})</h2>${quotes.map(quote).join('') || none('No new quote requests.')}</section>
<section aria-labelledby="h4"><h2 id="h4">Block days or hours</h2><form class="card" method="post" action="/admin/block"><input type="hidden" name="csrf" value="${esc(session.csrf)}"><div class="fields"><label>First day<input type="date" name="from" min="${now}" required></label><label>Last day (optional)<input type="date" name="to" min="${now}"></label><label>Hours<select name="time"><option value="">Whole day</option>${config.booking.times.map((t) => `<option value="${esc(t)}">${esc(clock(t))}</option>`).join('')}</select></label><button class="go">Block</button></div><small>Bookings you already have on these days stay as they are.</small></form>
${blocks.map((b) => `<div class="card"><div><p>${esc(longDate(b.date))}: <strong>${b.time ? esc(clock(b.time)) : 'whole day'}</strong></p></div>${act('unblock', 'Unblock', { extra: `<input type="hidden" name="date" value="${esc(b.date)}"><input type="hidden" name="time" value="${esc(b.time)}">` })}</div>`).join('')}</section>
<section><details><summary>Past, declined and cancelled bookings (${past.length})</summary>${past.map((b) => booking(b, `<span class="tag">${b.status === 'confirmed' ? 'Past' : b.status === 'declined' ? 'Declined' : 'Cancelled'}</span>${remove(b)}`)).join('') || none('None yet.')}</details>
<details><summary>Finished quote requests (${done.length})</summary>${done.map(quote).join('') || none('None yet.')}</details></section></main>`, true);
  }

  const actions = {
    'booking/confirm': (f) => (bookings.change(id(f), 'confirm') ? 'confirm' : 'stale'),
    'booking/decline': (f) => (bookings.change(id(f), 'decline') ? 'decline' : 'stale'),
    'booking/cancel': (f) => (bookings.change(id(f), 'cancel') ? 'cancel' : 'stale'),
    // An active booking has to be declined or cancelled before it can be deleted.
    'booking/delete': (f) => (db.run("DELETE FROM bookings WHERE id = ? AND (status IN ('declined', 'cancelled') OR date < ?)", id(f), today(zone)).changes ? 'deleted' : 'stale'),
    'quote/done': (f) => { db.run("UPDATE quotes SET status = 'done' WHERE id = ?", id(f)); return 'done'; },
    'quote/reopen': (f) => { db.run("UPDATE quotes SET status = 'new' WHERE id = ?", id(f)); return 'reopen'; },
    async 'quote/delete'(f) {
      const row = db.get('SELECT photo FROM quotes WHERE id = ?', id(f));
      db.run('DELETE FROM quotes WHERE id = ?', id(f));
      await deletePhoto(row?.photo, uploadDir);
      return 'deleted';
    },
    block(f) {
      const from = String(f.get('from') ?? ''), to = String(f.get('to') || from), time = String(f.get('time') ?? '');
      if (!isDate(from) || !isDate(to) || from < today(zone) || to < from || to > addDays(from, 366)) return 'dates';
      if (time && !config.booking.times.includes(time)) return 'time';
      db.transaction(() => { for (let d = from; d <= to; d = addDays(d, 1)) db.run('INSERT OR IGNORE INTO blocks VALUES (?, ?)', d, time); });
      return 'blocked';
    },
    unblock: (f) => { db.run('DELETE FROM blocks WHERE date = ? AND time = ?', String(f.get('date') ?? ''), String(f.get('time') ?? '')); return 'unblocked'; },
  };
  const id = (f) => { const n = Number(f.get('id')); if (!Number.isSafeInteger(n) || n < 1) throw new Refusal(400, 'Unknown item.'); return n; };

  return async function admin(req, res, path, ip) {
    if (!auth.ready) return html(res, 503, lockedPage());
    const session = auth.session(req), sub = path.slice('/admin'.length).replace(/^\//, '');

    if (req.method === 'POST') {
      const form = await readForm(req, 16 * 1024);
      if (sub === 'login') {
        if (guard.loginLocked(ip)) return html(res, 429, loginPage('Too many wrong passwords. Try again in 15 minutes.'));
        if (!auth.check(String(form.get('password') ?? ''))) {
          guard.loginFailed(ip);
          return html(res, 401, loginPage('Wrong password.'));
        }
        guard.loginWorked(ip);
        return redirect(res, '/admin', { 'set-cookie': auth.signIn() });
      }
      if (!session) return redirect(res, '/admin');
      if (form.get('csrf') !== session.csrf) throw new Refusal(403, 'This page is out of date. Go back, refresh it and try again.');
      if (sub === 'logout') return redirect(res, '/admin', { 'set-cookie': auth.signOut(session) });
      if (!Object.hasOwn(actions, sub)) throw new Refusal(404, 'Not found.');
      return redirect(res, `/admin?done=${await actions[sub](form)}`);
    }

    if (!session) return sub === '' ? html(res, 200, loginPage()) : sub === 'latest' ? sendJson(res, 401, {}) : redirect(res, '/admin');
    if (sub === '') return html(res, 200, dashboard(session, notices.get(new URL(req.url, 'http://site').searchParams.get('done'))));
    if (sub === 'latest') return sendJson(res, 200, { latest: latest() });
    if (sub === 'admin.js') return send(res, 200, SCRIPT, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
    const photo = sub.match(/^photo\/([0-9a-f-]{36}\.jpg)$/)?.[1], file = photo && join(uploadDir, photo);
    if (file && existsSync(file)) {
      res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': statSync(file).size, 'cache-control': 'private, no-store' });
      return createReadStream(file).pipe(res);
    }
    throw new Refusal(404, 'Not found.');
  };
}

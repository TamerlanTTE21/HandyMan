// Runs the real server against a temporary database. Your own data is never touched.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { request as rawRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import config from '../site.config.mjs';
import { createApp } from '../server/app.mjs';
import { addDays, bookableDates, isDate, today } from '../server/calendar.mjs';
import { isUsPhone, prettyPhone } from '../shared/phone.mjs';

const PASSWORD = 'test password 123';
const dataDir = mkdtempSync(join(tmpdir(), 'site-test-'));
let app, base, token, photo, visitors = 0;
const newVisitor = () => `10.0.${visitors >> 8}.${visitors++ & 255}`; // each test acts as its own visitor

const start = (options = {}) => new Promise((ready) => {
  const made = createApp({ config, pagesDir: 'dist', dataDir, password: PASSWORD, trustProxy: true, ...options });
  made.server.listen(0, '127.0.0.1', () => ready({ ...made, url: `http://127.0.0.1:${made.server.address().port}` }));
});
const stop = (made) => new Promise((done) => { made.server.close(done); made.server.closeAllConnections(); });

before(async () => {
  app = await start();
  base = app.url;
  photo = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#aa7744' } })
    .jpeg().withExif({ IFD0: { Copyright: 'SECRET-EXIF' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '40/1 42/1 46/1' } }).toBuffer();
  token = (await (await fetch(`${base}/api/availability`)).json()).token;
  await new Promise((r) => setTimeout(r, 2100)); // the minimum time a person needs to fill a form
});
after(async () => { await stop(app); rmSync(dataDir, { recursive: true, force: true }); });

const row = (sql, ...args) => { const db = new DatabaseSync(join(dataDir, 'site.db')); try { return db.prepare(sql).get(...args); } finally { db.close(); } };
async function post(path, fields, { ip = newVisitor(), headers = {} } = {}) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ name: 'Anna Lee', phone: '(212) 555-0147', token, company: '', ...fields })) {
    if (v === undefined) continue;
    if (v instanceof Blob) body.append(k, v, v.name ?? 'photo.jpg'); else body.append(k, v);
  }
  const r = await fetch(base + path, { method: 'POST', body, headers: { 'x-forwarded-for': ip, ...headers } });
  return { status: r.status, ...(await r.json()) };
}
const quote = (fields, o) => post('/api/quote', fields, o), book = (fields, o) => post('/api/booking', fields, o);
const calendar = async () => (await (await fetch(`${base}/api/availability`)).json()).days;
const openTime = async () => { for (const d of await calendar()) for (const t of d.times) if (t.open) return { date: d.date, time: t.time }; };
const isOpen = async ({ date, time }) => (await calendar()).find((d) => d.date === date)?.times.find((t) => t.time === time)?.open;
let phones = 1000;
const newPhone = () => `212555${++phones}`;

async function signIn(password = PASSWORD, ip = newVisitor()) {
  const r = await fetch(`${base}/admin/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ password }), headers: { 'x-forwarded-for': ip } });
  const cookie = r.headers.get('set-cookie');
  if (!cookie) return { status: r.status, text: await r.text() };
  const jar = cookie.split(';')[0], page = await (await fetch(`${base}/admin`, { headers: { cookie: jar } })).text();
  const csrf = page.match(/name="csrf" value="([^"]+)"/)[1];
  return {
    status: r.status, cookie, jar, csrf,
    page: async () => (await fetch(`${base}/admin`, { headers: { cookie: jar } })).text(),
    act: async (path, fields = {}) => (await fetch(`${base}/admin/${path}`, { method: 'POST', redirect: 'manual', headers: { cookie: jar }, body: new URLSearchParams({ csrf, ...fields }) })),
  };
}

/* ── Rules ── */

test('phone numbers: formatting and validity', () => {
  assert.equal(prettyPhone('2125550147'), '(212) 555-0147');
  assert.equal(prettyPhone('+1 212-555-0147'), '(212) 555-0147');
  for (const good of ['2125550147', '+1 (212) 555-0147', '12125550147']) assert.ok(isUsPhone(good), good);
  for (const bad of ['', '555-0147', '1125550147', '2121550147', '21255501479', 'abcdefghij']) assert.ok(!isUsPhone(bad), bad);
});

test('calendar: New York dates, no Sundays, starts tomorrow, real dates only', () => {
  assert.equal(today('America/New_York', new Date('2027-01-08T03:00:00Z')), '2027-01-07'); // still the 7th in New York
  const dates = bookableDates(config.booking, new Date('2027-01-07T17:00:00Z'));
  assert.equal(dates[0], '2027-01-08');
  assert.ok(!dates.includes('2027-01-10'));
  assert.equal(dates.at(-1), '2027-03-08');
  assert.equal(addDays('2027-02-28', 1), '2027-03-01');
  assert.ok(isDate('2027-02-28') && !isDate('2027-02-30') && !isDate('27-1-1') && !isDate(null));
});

/* ── Quote requests ── */

test('quote with a photo is saved, and hidden data is removed from the photo', async () => {
  const r = await quote({ name: '  Anna   Lee ', details: 'Two wardrobes\nand a bed', photo: new Blob([photo], { type: 'image/jpeg' }) });
  assert.deepEqual([r.status, r.ok], [201, true]);
  const saved = row('SELECT * FROM quotes ORDER BY id DESC LIMIT 1');
  assert.deepEqual([saved.name, saved.phone, saved.details, saved.status], ['Anna Lee', '+12125550147', 'Two wardrobes\nand a bed', 'new']);
  const file = readFileSync(join(dataDir, 'uploads', saved.photo));
  assert.ok(photo.includes('SECRET-EXIF') && !file.includes('SECRET-EXIF'));
  assert.equal((await sharp(file).metadata()).exif, undefined);
});

test('quote needs only name and phone', async () => {
  assert.equal((await quote({})).status, 201);
  assert.equal(row('SELECT * FROM quotes ORDER BY id DESC LIMIT 1').photo, null);
});

test('quote with missing or wrong fields is refused, field by field', async () => {
  const before = row('SELECT count(*) AS n FROM quotes').n;
  const both = await quote({ name: ' ', phone: '123' });
  assert.equal(both.status, 422);
  assert.deepEqual(Object.keys(both.errors), ['name', 'phone']);
  assert.ok((await quote({ name: 'x'.repeat(81) })).errors.name);
  assert.ok((await quote({ phone: '112-555-0147' })).errors.phone);
  assert.ok((await quote({ details: 'x'.repeat(2001) })).errors.details);
  assert.equal(row('SELECT count(*) AS n FROM quotes').n, before);
});

test('files that are not real photos are refused and not stored', async () => {
  const files = readdirSync(join(dataDir, 'uploads')).length;
  const fakes = {
    'a program renamed to .jpg': new Blob(['MZ this is not a photo at all'], { type: 'image/jpeg' }),
    'an SVG with a script': new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }),
    'a damaged JPEG': new Blob([photo.subarray(0, 400)], { type: 'image/jpeg' }),
    'an empty file': new File([], 'empty.jpg', { type: 'image/jpeg' }),
  };
  for (const [what, file] of Object.entries(fakes)) {
    const r = await quote({ photo: file });
    assert.equal(r.status, 422, what);
    assert.ok(r.errors.photo, what);
  }
  assert.equal(readdirSync(join(dataDir, 'uploads')).length, files);
});

test('photos over 8 MB are refused', async () => {
  const r = await quote({ photo: new Blob([Buffer.concat([photo, Buffer.alloc(8 * 1024 * 1024)])], { type: 'image/jpeg' }) });
  assert.equal(r.status, 413);
});

/** Sends megabytes of nothing without saying how many. Resolves with the answer, or 'cut off'. */
const flood = (megabytes) => new Promise((done) => {
  const req = rawRequest(`${base}/api/quote`, { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x', 'transfer-encoding': 'chunked', 'x-forwarded-for': newVisitor() } }, (res) => { done(res.statusCode); req.destroy(); });
  req.on('error', () => done('cut off'));
  const chunk = Buffer.alloc(1024 * 1024);
  let sent = 0;
  const more = () => { if (req.destroyed) return; if (sent++ < megabytes) req.write(chunk, more); else req.end(); };
  more();
});

test('an oversized upload without a declared size gets a clear answer, an enormous one is cut off', async () => {
  assert.equal(await flood(12), 413);
  assert.ok([413, 'cut off'].includes(await flood(400)));
  assert.equal((await quote({})).status, 201); // still working afterwards
});

/* ── Spam protection ── */

test('spam: trap field, missing token, forged token and instant sending are refused', async () => {
  assert.equal((await quote({ company: 'Buy now' })).status, 400);
  assert.equal((await quote({ token: undefined })).status, 400);
  assert.equal((await quote({ token: `${Date.now() - 5000}.forged` })).status, 400);
  const fresh = (await (await fetch(`${base}/api/availability`)).json()).token;
  assert.match((await quote({ token: fresh })).message, /very quick/);
});

test('forms posted from another website are refused', async () => {
  assert.equal((await quote({}, { headers: { origin: 'https://evil.example' } })).status, 403);
});

test('rate limit: the sixth request within an hour is refused, other visitors are not affected', async () => {
  const ip = newVisitor();
  for (let i = 0; i < 5; i++) assert.equal((await quote({}, { ip })).status, 201);
  assert.equal((await quote({}, { ip })).status, 429);
  assert.equal((await quote({})).status, 201);
});

test('rate limit: a flood of invalid requests is stopped too', async () => {
  const ip = newVisitor(), results = [];
  for (let i = 0; i < 31; i++) results.push((await quote({ name: '' }, { ip })).status);
  assert.deepEqual([results[29], results[30]], [422, 429]);
});

/* ── Bookings ── */

test('booking is saved as pending and its time is closed at once', async () => {
  const slot = await openTime(), r = await book({ ...slot, phone: newPhone() });
  assert.deepEqual([r.ok, r.status], [true, 'pending']); // the visitor is told it still needs a yes
  assert.equal(row('SELECT status FROM bookings WHERE date = ? AND time = ?', slot.date, slot.time).status, 'pending');
  assert.equal(await isOpen(slot), false);
  assert.equal((await book({ ...slot, phone: newPhone() })).code, 'taken');
});

test('double booking: of 20 people clicking the same time at once, exactly one gets it', async () => {
  const slot = await openTime();
  const all = await Promise.all(Array.from({ length: 20 }, () => post('/api/booking', { ...slot, phone: newPhone() }).then((r) => (r.ok ? 'booked' : r.code))));
  assert.equal(all.filter((r) => r === 'booked').length, 1);
  assert.equal(all.filter((r) => r === 'taken').length, 19);
  assert.equal(row('SELECT count(*) AS n FROM bookings WHERE date = ? AND time = ?', slot.date, slot.time).n, 1);
});

test('double booking: the database itself refuses a second active booking', async () => {
  const taken = row("SELECT date, time FROM bookings WHERE status = 'pending'");
  const db = new DatabaseSync(join(dataDir, 'site.db'));
  assert.throws(() => db.prepare("INSERT INTO bookings (created_at, name, phone, date, time, status) VALUES (1, 'x', 'y', ?, ?, 'confirmed')").run(taken.date, taken.time), /UNIQUE/);
  db.close();
});

test('booking with an impossible day or time is refused', async () => {
  const { date } = await openTime(), now = today(config.booking.timezone);
  let sunday = addDays(now, 1);
  while (new Date(`${sunday}T00:00:00Z`).getUTCDay() !== 0) sunday = addDays(sunday, 1);
  const wrong = { today: [now, '08:00'], past: ['2020-01-06', '08:00'], Sunday: [sunday, '08:00'], 'too far ahead': [addDays(now, 400), '08:00'], 'not a time we offer': [date, '09:15'], 'not a date': ['2027-02-30', '08:00'], text: ["' OR 1=1 --", '08:00'], empty: ['', ''] };
  for (const [what, [d, time]] of Object.entries(wrong)) assert.equal((await book({ date: d, time, phone: newPhone() })).status, 422, what);
  assert.equal((await book({ ...(await openTime()), name: '', phone: '12' })).status, 422);
});

test('one phone number can hold two pending times, not three', async () => {
  const phone = newPhone();
  assert.equal((await book({ ...(await openTime()), phone })).ok, true);
  assert.equal((await book({ ...(await openTime()), phone })).ok, true);
  assert.equal((await book({ ...(await openTime()), phone })).status, 429);
});

/* ── Admin ── */

test('admin: nothing is visible without signing in', async () => {
  const page = await (await fetch(`${base}/admin`)).text();
  assert.match(page, /type="password"/);
  assert.doesNotMatch(page, /Anna Lee/);
  const name = row('SELECT photo FROM quotes WHERE photo IS NOT NULL').photo;
  const r = await fetch(`${base}/admin/photo/${name}`, { redirect: 'manual' });
  assert.equal(r.status, 303);
  assert.equal((await fetch(`${base}/admin/block`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ from: '2027-01-01' }) })).headers.get('location'), '/admin');
});

test('admin: wrong password is refused, and five in a row lock that visitor out', async () => {
  const ip = newVisitor();
  for (let i = 0; i < 5; i++) assert.equal((await signIn('wrong password', ip)).status, 401);
  assert.equal((await signIn(PASSWORD, ip)).status, 429);
  assert.equal((await signIn(PASSWORD)).status, 303);
});

test('admin: the sign-in cookie is protected, and signing out ends the session', async () => {
  const admin = await signIn();
  assert.match(admin.cookie, /HttpOnly/);
  assert.match(admin.cookie, /SameSite=Strict/);
  assert.match(await admin.page(), /Bookings to confirm/);
  await admin.act('logout');
  assert.match(await admin.page(), /type="password"/);
});

test('admin: actions need the secret form key', async () => {
  const admin = await signIn();
  assert.equal((await admin.act('block', { csrf: 'wrong', from: '2027-01-01' })).status, 403);
});

test('admin: the owner sees the quote and its photo, and can finish and delete it', async () => {
  const r = await quote({ name: 'Photo Client', details: '<script>alert(1)</script>', photo: new Blob([photo], { type: 'image/jpeg' }) });
  assert.equal(r.status, 201);
  const admin = await signIn(), page = await admin.page(), saved = row("SELECT * FROM quotes WHERE name = 'Photo Client'");
  assert.match(page, /Photo Client/);
  assert.ok(!page.includes('<script>alert(1)'), 'typed code must be shown as text');
  const image = await fetch(`${base}/admin/photo/${saved.photo}`, { headers: { cookie: admin.jar } });
  assert.equal(image.headers.get('content-type'), 'image/jpeg');
  assert.ok((await image.arrayBuffer()).byteLength > 100);
  await admin.act('quote/done', { id: saved.id });
  assert.equal(row('SELECT status FROM quotes WHERE id = ?', saved.id).status, 'done');
  await admin.act('quote/delete', { id: saved.id });
  assert.equal(row('SELECT * FROM quotes WHERE id = ?', saved.id), undefined);
  assert.ok(!readdirSync(join(dataDir, 'uploads')).includes(saved.photo), 'photo is deleted too');
});

test('admin: confirm keeps the time closed, decline and cancel open it again', async () => {
  const admin = await signIn(), idOf = (s) => row("SELECT id FROM bookings WHERE date = ? AND time = ? AND status IN ('pending', 'confirmed')", s.date, s.time).id;
  const status = (id) => row('SELECT status FROM bookings WHERE id = ?', id).status;
  const one = await openTime(); await book({ ...one, phone: newPhone() });
  const two = await openTime(); await book({ ...two, phone: newPhone() });
  const a = idOf(one), b = idOf(two);

  await admin.act('booking/confirm', { id: a });
  assert.deepEqual([status(a), await isOpen(one)], ['confirmed', false]);
  await admin.act('booking/decline', { id: b });
  assert.deepEqual([status(b), await isOpen(two)], ['declined', true]);
  assert.equal((await book({ ...two, phone: newPhone() })).ok, true, 'a freed time can be booked again');
  assert.match((await admin.act('booking/confirm', { id: b })).headers.get('location'), /stale/, 'a declined booking cannot be confirmed');
  await admin.act('booking/cancel', { id: a });
  assert.deepEqual([status(a), await isOpen(one)], ['cancelled', true]);
});

test('admin: blocked hours and days cannot be booked until unblocked', async () => {
  const admin = await signIn(), days = (await calendar()).filter((d) => d.times.every((t) => t.open));
  const hour = { date: days.at(-1).date, time: '10:30' }, day = days.at(-3).date;
  await admin.act('block', { from: hour.date, time: hour.time });
  await admin.act('block', { from: day });
  assert.equal(await isOpen(hour), false);
  assert.equal(await isOpen({ date: hour.date, time: '08:00' }), true, 'other hours stay open');
  assert.ok((await calendar()).find((d) => d.date === day).times.every((t) => !t.open));
  assert.equal((await book({ ...hour, phone: newPhone() })).code, 'taken');
  assert.equal((await book({ date: day, time: '13:00', phone: newPhone() })).code, 'taken');
  await admin.act('unblock', { date: day, time: '' });
  assert.equal((await book({ date: day, time: '13:00', phone: newPhone() })).ok, true);
  for (const bad of [{ from: '2020-01-01' }, { from: 'x' }, { from: day, to: addDays(day, -1) }]) assert.match((await admin.act('block', bad)).headers.get('location'), /dates/);
});

test('admin stays locked when no password, or a short one, is set', async () => {
  for (const password of [undefined, '', 'short']) {
    const dir = mkdtempSync(join(tmpdir(), 'site-lock-')), other = await start({ password, dataDir: dir });
    const r = await fetch(`${other.url}/admin`);
    assert.equal(r.status, 503);
    assert.match(await r.text(), /ADMIN_PASSWORD/);
    assert.equal((await fetch(`${other.url}/admin/login`, { method: 'POST', body: new URLSearchParams({ password: password ?? '' }) })).status, 503);
    await stop(other);
    rmSync(dir, { recursive: true, force: true });
  }
});

/* ── Pages ── */

test('pages are served, and private files are not', async () => {
  for (const path of ['/', '/privacy', '/robots.txt', '/sitemap.xml', '/favicon.svg']) assert.equal((await fetch(base + path)).status, 200, path);
  for (const path of ['/.env', '/data/site.db', '/server/app.mjs', '/%2e%2e/.env', '/..%2f.env', '/package.json', '/nope']) assert.equal((await fetch(base + path)).status, 404, path);
  const home = await fetch(base);
  assert.match(home.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
});

test('data survives a restart', async () => {
  const n = row('SELECT count(*) AS n FROM bookings').n, again = await start();
  const page = await (await fetch(`${again.url}/api/availability`)).json();
  assert.ok(n > 0 && page.days.some((d) => d.times.some((t) => !t.open)));
  await stop(again);
});

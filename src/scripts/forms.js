// The quote form and the booking form: two separate requests that share a name and phone.
import { isUsPhone, prettyPhone, usDigits } from '../../shared/phone.mjs';

const $ = (id) => document.getElementById(id);
const quote = $('quote-form'), booking = $('booking-form');
const { phone: ownPhone, owner } = quote.dataset, callInstead = `call ${ownPhone}`;

/* ── Phone fields: +1 is fixed, the visitor types 10 digits ─────────── */

for (const input of document.querySelectorAll('.phone input')) {
  input.addEventListener('input', () => {
    const typed = input.value, all = typed.replace(/\D/g, ''), dropped = all.length > 10 && all[0] === '1' ? 1 : 0;
    let before = typed.slice(0, input.selectionStart).replace(/\D/g, '').length - dropped;
    input.value = prettyPhone(typed);
    let caret = 0; // keep the cursor after the same digit
    while (before > 0 && caret < input.value.length) if (/\d/.test(input.value[caret++])) before--;
    input.setSelectionRange(caret, caret);
  });
}

/* ── Shared contact details ─────────────────────────────────────────────
   The booking form follows the quote form, field by field, until the visitor
   edits that field in the booking form. Kept in this browser tab only
   (sessionStorage), or in memory when the browser blocks storage. */

const KEY = 'contact-draft';
const FIELDS = { name: ['quote-name', 'booking-name'], phone: ['quote-phone', 'booking-phone'] };
const empty = () => ({ quote: { name: '', phone: '' }, booking: { name: '', phone: '' }, touched: { name: false, phone: false } });
let draft = empty();

function load() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY));
    if (saved?.quote && saved.booking && saved.touched) draft = saved;
  } catch {}
  return draft;
}
function save() {
  try { sessionStorage.setItem(KEY, JSON.stringify(draft)); } catch {}
}

function setError(input, message) {
  input.setAttribute('aria-invalid', String(Boolean(message)));
  (input.closest('.phone') ?? input).classList.toggle('bad', Boolean(message));
  $(`${input.id}-error`).textContent = message;
}

function syncBooking() {
  const state = load();
  for (const [field, [, id]] of Object.entries(FIELDS)) {
    const input = $(id), value = String((state.touched[field] ? state.booking : state.quote)[field] ?? '');
    if (input.value === value) continue;
    input.value = value;
    if (value) setError(input, '');
  }
}

for (const [field, [quoteId, bookingId]] of Object.entries(FIELDS)) {
  const top = $(quoteId), bottom = $(bookingId);
  // Text typed before this script was ready wins over an older draft.
  if (top.value) { load().quote[field] = top.value; save(); } else top.value = String(load().quote[field] ?? '');
  for (const type of ['input', 'change']) {
    top.addEventListener(type, () => { load().quote[field] = top.value; save(); syncBooking(); });
    bottom.addEventListener(type, () => {
      const state = load();
      if (type === 'change' && !state.touched[field] && bottom.value === state.quote[field]) return;
      state.touched[field] = true;
      state.booking[field] = bottom.value;
      save();
    });
  }
}
syncBooking();
$('book').addEventListener('focusin', syncBooking);
new IntersectionObserver((seen) => seen.some((e) => e.isIntersecting) && syncBooking()).observe($('book'));

/* ── Sending ────────────────────────────────────────────────────────── */

let token = '';

function say(form, title, text = '', failed = false) {
  const box = form.querySelector('[role=status]');
  box.classList.toggle('failed', failed);
  const strong = document.createElement('strong');
  strong.textContent = title;
  box.replaceChildren(...(title ? [strong] : []), ...(text ? [document.createElement('br'), text] : []));
}

/** Checks the fields of one form only, and marks what is missing. */
function contactIsValid(prefix) {
  const name = $(`${prefix}-name`), phone = $(`${prefix}-phone`);
  setError(name, name.value.trim() ? '' : 'Enter your name.');
  setError(phone, isUsPhone(phone.value) ? '' : 'Enter a 10-digit US phone number.');
  const first = [name, phone].find((i) => i.getAttribute('aria-invalid') === 'true');
  first?.focus();
  return !first;
}

/** Sends one form. Success is reported only when the server has confirmed it. */
async function post(form, url, prefix, extra) {
  const button = form.querySelector('button[type=submit]'), label = button.textContent;
  say(form, '');
  button.disabled = true;
  button.textContent = 'Sending...';
  try {
    if (!token) await loadCalendar();
    const body = new FormData();
    body.set('name', $(`${prefix}-name`).value.trim());
    body.set('phone', `+1${usDigits($(`${prefix}-phone`).value)}`);
    body.set('company', form.elements.company.value);
    body.set('token', token);
    for (const [key, value] of Object.entries(extra)) if (value instanceof Blob) body.set(key, value, 'photo.jpg'); else body.set(key, value);
    const response = await fetch(url, { method: 'POST', body });
    const result = await response.json();
    if (response.ok && result.ok) return result;
    if (result.code === 'token') { token = ''; loadCalendar().catch(() => {}); }
    for (const [field, message] of Object.entries(result.errors ?? {})) {
      const input = $(`${prefix}-${field}`);
      if (input) setError(input, message);
    }
    say(form, 'Not sent.', result.message ?? `Please try again, or ${callInstead}.`, true);
    return { failed: true, ...result };
  } catch {
    say(form, 'Not sent.', `There is a connection problem. Please try again, or ${callInstead}.`, true);
    return { failed: true };
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

/* ── Quote form ─────────────────────────────────────────────────────── */

const photo = $('quote-photo'), photoName = $('quote-photo-name'), removePhoto = $('quote-photo-remove');
const MAX_PHOTO = 8 * 1024 * 1024;

function showPhoto() {
  const file = photo.files[0];
  photoName.textContent = file?.name ?? '';
  removePhoto.hidden = !file;
  setError(photo, file && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? 'Use a JPG, PNG or WebP photo.' : '');
}
photo.addEventListener('change', showPhoto);
removePhoto.addEventListener('click', () => { photo.value = ''; showPhoto(); photo.focus(); });

/** Shrinks large phone photos before sending; falls back to the original file. */
async function shrink(file) {
  if (file.size < 1_000_000) return file;
  try {
    const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const ratio = Math.min(1, 2000 / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(picture.width * ratio);
    canvas.height = Math.round(picture.height * ratio);
    canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
    const small = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    return small && small.size < file.size ? small : file;
  } catch {
    return file;
  }
}

quote.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!contactIsValid('quote')) return;
  if (photo.getAttribute('aria-invalid') === 'true') return photo.focus();
  const extra = { details: $('quote-details').value.trim() };
  if (photo.files[0]) {
    extra.photo = await shrink(photo.files[0]);
    if (extra.photo.size > MAX_PHOTO) { setError(photo, 'Please use a photo under 8 MB.'); return photo.focus(); }
  }
  const result = await post(quote, '/api/quote', 'quote', extra);
  if (result.failed) return;
  $('quote-details').value = '';
  photo.value = '';
  showPhoto();
  say(quote, 'Request sent.', `${owner} will get back to you with a quote.`);
});

/* ── Booking calendar ───────────────────────────────────────────────── */

const grid = $('days'), times = $('times'), heading = $('picked'), month = $('month'), send = $('booking-send');
const back = $('month-back'), next = $('month-next');
let days = [], date = '', time = '', view = ''; // view is the month on screen, 'YYYY-MM'

const utc = (d) => new Date(`${d}T00:00:00Z`);
const write = (d, options) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options }).format(utc(d));
const clock = (t) => { const [h, m] = t.split(':'); return `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`; };
const isOpen = (day) => day.times.some((t) => t.open);
const el = (tag, props) => Object.assign(document.createElement(tag), props);

function drawCalendar() {
  const months = [...new Set(days.map((d) => d.date.slice(0, 7)))], first = `${view}-01`;
  month.textContent = write(first, { month: 'long', year: 'numeric' });
  back.disabled = view === months[0];
  next.disabled = view === months.at(-1);

  const known = new Map(days.map((d) => [d.date, d])), count = new Date(Date.UTC(+view.slice(0, 4), +view.slice(5), 0)).getUTCDate();
  grid.replaceChildren(...Array.from({ length: count }, (_, i) => {
    const d = `${view}-${String(i + 1).padStart(2, '0')}`, day = known.get(d), open = Boolean(day && isOpen(day));
    const button = el('button', { type: 'button', textContent: i + 1, disabled: !open, className: 'day' });
    button.dataset.date = d;
    button.setAttribute('aria-label', `${write(d, { weekday: 'long', month: 'long', day: 'numeric' })}${open ? '' : ', not available'}`);
    button.setAttribute('aria-pressed', String(d === date));
    if (d === date) button.classList.add('chosen');
    if (i === 0) button.style.gridColumnStart = utc(d).getUTCDay() + 1;
    return button;
  }));

  const day = known.get(date);
  heading.textContent = day ? write(date, { weekday: 'long', month: 'long', day: 'numeric' }) : 'Choose a day';
  times.replaceChildren(...(day?.times ?? []).map((t) => {
    const button = el('button', { type: 'button', textContent: clock(t.time), disabled: !t.open, className: 'time' });
    button.dataset.time = t.time;
    button.setAttribute('aria-pressed', String(t.time === time));
    if (!t.open) button.setAttribute('aria-label', `${clock(t.time)}, taken`);
    if (t.time === time) button.classList.add('chosen');
    return button;
  }));
  send.textContent = date && time ? `Request ${write(date, { month: 'long', day: 'numeric' })}, ${clock(time)}` : 'Request this time';
}

async function loadCalendar() {
  const response = await fetch('/api/availability', { cache: 'no-store' });
  if (!response.ok) throw new Error('availability');
  const data = await response.json();
  token ||= data.token; // keep the first one, so a quick second request is not mistaken for spam
  days = data.days;
  const day = days.find((d) => d.date === date);
  if (!day || !isOpen(day)) { date = ''; time = ''; }
  else if (!day.times.some((t) => t.time === time && t.open)) time = '';
  if (!date) date = days.find(isOpen)?.date ?? '';
  if (!view || !days.some((d) => d.date.startsWith(view))) view = (date || days[0].date).slice(0, 7);
  drawCalendar();
  $('calendar').hidden = false;
  $('calendar-problem').hidden = true;
}

function moveMonth(step) {
  const d = utc(`${view}-01`);
  d.setUTCMonth(d.getUTCMonth() + step);
  view = d.toISOString().slice(0, 7);
  drawCalendar();
}
back.addEventListener('click', () => moveMonth(-1));
next.addEventListener('click', () => moveMonth(1));

function pick(event, attribute) {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  if (attribute === 'date') {
    date = button.dataset.date;
    if (!days.find((d) => d.date === date).times.some((t) => t.time === time && t.open)) time = '';
  } else time = button.dataset.time;
  $('booking-time-error').textContent = '';
  drawCalendar();
  document.querySelector(`[data-${attribute}="${attribute === 'date' ? date : time}"]`)?.focus();
}
grid.addEventListener('click', (e) => pick(e, 'date'));
times.addEventListener('click', (e) => pick(e, 'time'));

booking.addEventListener('submit', async (event) => {
  event.preventDefault();
  const chosen = Boolean(date && time);
  $('booking-time-error').textContent = chosen ? '' : 'Choose a day and a time.';
  if (!contactIsValid('booking')) return;
  if (!chosen) return (times.querySelector('button:enabled') ?? grid.querySelector('button:enabled'))?.focus();
  const result = await post(booking, '/api/booking', 'booking', { date, time });
  if (!result.failed) {
    time = '';
    say(booking, `${result.when} is on hold for you.`, `${owner} will call to confirm. It isn't final until then.`);
  } else if (result.code === 'taken') time = '';
  else return;
  loadCalendar().catch(() => {});
});

loadCalendar().catch(() => {
  $('calendar').hidden = true;
  $('calendar-problem').hidden = false;
});

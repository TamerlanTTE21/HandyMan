// Clicks through the real site in Chrome, on a desktop and a phone screen.
import { expect, test as base } from '@playwright/test';
import sharp from 'sharp';
import config from '../site.config.mjs';

let visitors = 0;
const test = base.extend({
  // Each test is its own visitor, and fails on any script error or blocked resource.
  page: async ({ page }, use, info) => {
    const ip = `10.${info.project.name === 'phone' ? 2 : 1}.${info.workerIndex}.${++visitors}`;
    await page.route(/\/(api|admin)(\/|$)/, (route) => route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': ip } }));
    const problems = [];
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && problems.push(m.text()));
    await use(page);
    expect(problems).toEqual([]);
  },
});

const status = (page, form) => page.locator(`#${form}-form .status[role=status]`);
const picture = (size = 1600) => sharp({ create: { width: size, height: size, channels: 3, background: '#aa7744' } }).jpeg().toBuffer();
const human = (page) => page.waitForTimeout(2100); // the server refuses forms sent faster than a person could
let phones = 100;
const newPhone = (info) => `212${info.project.name === 'phone' ? 556 : 555}0${++phones}`;

async function open(page) {
  await page.goto('/');
  await expect(page.locator('.time').first()).toBeVisible();
}
async function firstOpenTime(page) {
  await page.locator('.time:enabled').first().click();
  return { date: await page.locator('.day.chosen').getAttribute('data-date'), time: await page.locator('.time.chosen').getAttribute('data-time') };
}
async function signIn(page) {
  await page.goto('/admin');
  await page.getByLabel('Password').fill('test password 123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /Bookings to confirm/ })).toBeVisible();
}

test('page: headings, contact links and order of sections', async ({ page }) => {
  await open(page);
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('h1')).toHaveText(`IKEA furniture assembly in ${config.city}`);
  expect(await page.locator('main section[id]').evaluateAll((all) => all.map((s) => s.id))).toEqual(['build', 'services', 'pricing', 'photos', 'about', 'faq', 'quote', 'book']);
  await expect(page.locator(`a[href="tel:${config.phone}"]`).first()).toBeAttached();
  await expect(page.locator('a[href^="https://wa.me/"]').first()).toBeAttached();
  await expect(page.locator('footer')).toContainText('Independent service. Not affiliated with or endorsed by IKEA.');
});

for (const width of [320, 360, 390, 768, 820, 1024, 1440]) {
  test(`page: nothing sticks out sideways at ${width}px`, async ({ page }, info) => {
    test.skip(info.project.name === 'phone');
    await page.setViewportSize({ width, height: 800 });
    await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

test('animation: each step appears in turn while scrolling', async ({ page }) => {
  await open(page);
  await expect(page.locator('#stage')).toHaveClass(/live/);
  const at = async (part) => {
    await page.evaluate((p) => {
      const b = document.getElementById('build'), c = document.getElementById('caps');
      const from = b.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(c).top);
      scrollTo(0, from + (b.offsetHeight - c.offsetHeight) * p);
    }, part);
  };
  for (const [part, text] of [[0.1, `1. Tell ${config.owner} what you bought`], [0.5, '2. Pick a day'], [0.95, '3. He builds it'], [0.5, '2. Pick a day']]) {
    await at(part);
    await expect(page.locator('#caps li.on h2')).toHaveText(text);
  }
});

test('animation: visitors who prefer no motion get a still picture and all steps', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await expect(page.locator('#stage .finished')).toBeVisible();
  await expect(page.locator('#stage canvas')).toBeHidden();
  for (const step of await page.locator('#caps li').all()) await expect(step).toHaveCSS('opacity', '1');
});

test('quote: empty and wrong fields are explained, nothing is sent', async ({ page }) => {
  await open(page);
  let sent = 0;
  page.on('request', (r) => r.method() === 'POST' && sent++);
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.locator('#quote-name-error')).toHaveText('Enter your name.');
  await expect(page.locator('#quote-phone-error')).toHaveText('Enter a 10-digit US phone number.');
  await expect(page.locator('#quote-name')).toBeFocused();
  await page.locator('#quote-name').fill('Anna Lee');
  await page.locator('#quote-phone').pressSequentially('212555');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.locator('#quote-phone-error')).toHaveText('Enter a 10-digit US phone number.');
  await page.locator('#quote-photo').setInputFiles({ name: 'list.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
  await expect(page.locator('#quote-photo-error')).toHaveText('Use a JPG, PNG or WebP photo.');
  expect(sent).toBe(0);
});

test('quote with a photo arrives in the admin page', async ({ page }, info) => {
  const name = `Quote ${info.project.name}`;
  await open(page);
  await page.locator('#quote-name').fill(name);
  await page.locator('#quote-phone').pressSequentially('2125550147');
  await expect(page.locator('#quote-phone')).toHaveValue('(212) 555-0147');
  await page.locator('#quote-details').fill('Two wardrobes <b>and</b> a bed');
  await page.locator('#quote-photo').setInputFiles({ name: 'boxes.jpg', mimeType: 'image/jpeg', buffer: await picture() });
  await expect(page.locator('#quote-photo-name')).toHaveText('boxes.jpg');
  await human(page);
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(status(page, 'quote')).toContainText('Request sent.');

  await signIn(page);
  const card = page.locator('[data-quote]', { hasText: name });
  await expect(card).toContainText('Two wardrobes <b>and</b> a bed'); // shown as text, not run as code
  await expect(card).toContainText('(212) 555-0147');
  await card.locator('img').scrollIntoViewIfNeeded();
  await expect.poll(() => card.locator('img').evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
  await card.getByRole('button', { name: 'Mark as done' }).click();
  await expect(page.getByText('Quote request marked as done.')).toBeVisible();
});

test('booking form copies name and phone until they are edited there', async ({ page }) => {
  await open(page);
  await page.locator('#quote-name').fill('Anna Lee');
  await page.locator('#quote-phone').fill('2125550147');
  await expect(page.locator('#booking-name')).toHaveValue('Anna Lee');
  await expect(page.locator('#booking-phone')).toHaveValue('(212) 555-0147');
  await page.locator('#booking-name').fill('Ben Cole');
  await page.locator('#quote-name').fill('Anna Smith');
  await page.locator('#quote-phone').fill('6465550100');
  await expect(page.locator('#booking-name')).toHaveValue('Ben Cole');
  await expect(page.locator('#booking-phone')).toHaveValue('(646) 555-0100');
  await page.reload();
  await expect(page.locator('#quote-name')).toHaveValue('Anna Smith');
  await expect(page.locator('#booking-name')).toHaveValue('Ben Cole');
});

test('booking: a time, a name and a phone are needed', async ({ page }) => {
  await open(page);
  await page.locator('#booking-send').click();
  await expect(page.locator('#booking-time-error')).toHaveText('Choose a day and a time.');
  await expect(page.locator('#booking-name-error')).toHaveText('Enter your name.');
  await expect(page.locator('#booking-phone-error')).toHaveText('Enter a 10-digit US phone number.');
});

test('booking: pending, taken for others, confirmed and cancelled by the owner', async ({ page, browser }, info) => {
  const name = `Booking ${info.project.name}`;
  await open(page);
  // A second visitor has the calendar open at the same moment.
  const other = await (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': `10.9.0.${++phones}` } })).newPage();
  await other.goto(info.project.use.baseURL);
  await expect(other.locator('.time').first()).toBeVisible();

  const slot = await firstOpenTime(page);
  await page.locator('#booking-name').fill(name);
  await page.locator('#booking-phone').fill(newPhone(info));
  await human(page);
  await page.locator('#booking-send').click();
  await expect(status(page, 'booking')).toContainText('is on hold for you.');
  await expect(status(page, 'booking')).toContainText(`${config.owner} will call to confirm.`);
  await expect(page.locator(`.time[data-time="${slot.time}"]`)).toBeDisabled();

  expect(await firstOpenTime(other)).toEqual(slot); // still looks open there
  await other.locator('#booking-name').fill('Too Late');
  await other.locator('#booking-phone').fill(newPhone(info));
  await other.locator('#booking-send').click();
  await expect(status(other, 'booking')).toContainText('Not sent.');
  await expect(other.locator(`.time[data-time="${slot.time}"]`)).toBeDisabled();
  // Picking another time straight away works.
  await firstOpenTime(other);
  await other.locator('#booking-name').fill('Second Choice');
  await other.locator('#booking-send').click();
  await expect(status(other, 'booking')).toContainText('is on hold for you.');
  await other.close();

  await signIn(page);
  await expect(page.getByText('Too Late')).toHaveCount(0);
  await page.locator('[data-booking]', { hasText: name }).getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Booking confirmed.')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.locator('[data-booking]', { hasText: name }).getByRole('button', { name: 'Cancel booking' }).click();
  await expect(page.getByText('Booking cancelled.')).toBeVisible();
  await open(page);
  await expect(page.locator(`.time[data-time="${slot.time}"]`)).toBeEnabled();
});

test('admin: a blocked day cannot be chosen on the site', async ({ page }) => {
  await open(page);
  const day = await page.locator('.day:enabled').nth(1).getAttribute('data-date');
  await signIn(page);
  await page.getByLabel('First day').fill(day);
  await page.getByRole('button', { name: 'Block', exact: true }).click();
  await expect(page.getByText('Blocked. Clients can no longer choose this.')).toBeVisible();
  await open(page);
  await expect(page.locator(`[data-date="${day}"]`)).toBeDisabled();
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Unblock' }).click();
  await open(page);
  await expect(page.locator(`[data-date="${day}"]`)).toBeEnabled();
});

test('admin: wrong password', async ({ page }) => {
  await page.goto('/admin');
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong password.');
});

test('server down: the visitor is told nothing was sent and what to do', async ({ page }) => {
  await open(page);
  await page.route('**/api/**', (route) => route.abort());
  await page.locator('#quote-name').fill('Anna Lee');
  await page.locator('#quote-phone').fill('2125550147');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(status(page, 'quote')).toContainText('Not sent.');
  await expect(page.locator('#quote-name')).toHaveValue('Anna Lee');
  await page.reload();
  await expect(page.locator('#calendar-problem')).toBeVisible();
});

test('works when the browser blocks storage', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('blocked'); } }));
  await open(page);
  await page.locator('#quote-name').fill('Anna Lee');
  await expect(page.locator('#booking-name')).toHaveValue('Anna Lee');
});

test('privacy page and "not found" page', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.locator('h1')).toHaveCount(1);
  expect((await page.goto('/no-such-page')).status()).toBe(404);
});

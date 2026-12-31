// Everything you are likely to edit lives here. Save, then run `npm start` again.
export default {
  // ── Business details (test data for now) ──────────────────────────────
  name: "Janh's Furniture Assembly",
  owner: 'Janh',
  phone: '+12125550147', // digits only, with +1
  whatsapp: '+12125550147',
  email: 'hello@example.com',
  domain: 'https://example.com', // no slash at the end
  city: 'New York',
  state: 'NY',
  areas: ['Manhattan', 'Brooklyn', 'Queens'],

  // ── Search engines ────────────────────────────────────────────────────
  // true = hidden from Google. Change to false when the real details are in.
  noindex: true,
  seo: {
    title: "IKEA Furniture Assembly in New York | Janh's Furniture Assembly",
    description:
      'Looking for furniture assembly near you? Janh assembles IKEA and other flat-pack furniture at your home in New York. Call for a free quote or book a time online.',
  },

  // ── Working hours, shown on the page and sent to Google ───────────────
  hours: { text: 'Monday to Saturday, 8 AM to 7 PM', opens: '08:00', closes: '19:00' },

  // ── Online booking ────────────────────────────────────────────────────
  booking: {
    timezone: 'America/New_York',
    weekdays: [1, 2, 3, 4, 5, 6], // 0 = Sunday, 1 = Monday ... 6 = Saturday
    times: ['08:00', '10:30', '13:00', '15:30'], // one job per time, 24-hour clock
    firstDay: 1, // 1 = tomorrow is the first day clients can choose
    daysAhead: 60,
    maxPendingPerPhone: 2, // stops one person from holding many times
  },

  // ── Services ──────────────────────────────────────────────────────────
  services: [
    'IKEA wardrobes',
    'Beds',
    'Dressers',
    'Tables and chairs',
    'Desks',
    'Shelving',
    'Other brands',
    'Disassembly and reassembly',
  ],

  // ── Questions and answers ─────────────────────────────────────────────
  faq: [
    { q: 'Do you work for IKEA?', a: 'No. Janh is independent and not affiliated with IKEA. You buy the furniture, Janh assembles it.' },
    { q: 'Do you assemble other brands?', a: 'Yes. If it comes flat-packed with instructions, send the product name or a link.' },
    { q: 'Can you take furniture apart for a move?', a: 'Yes. Janh can take a piece apart and put it back together at the new address.' },
  ],

  // ── Reviews ───────────────────────────────────────────────────────────
  // The section stays hidden while this list is empty. Add only real reviews:
  // { name: 'First name', text: 'What they wrote', source: 'Google' }
  reviews: [],
};

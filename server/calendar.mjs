// Date rules. Dates are plain 'YYYY-MM-DD' text in the business's own time zone.

/** Today's date in the given time zone. */
export const today = (timezone, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** True only for real calendar dates, so 2027-02-30 is refused. */
export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Every date clients may choose from. */
export function bookableDates(rules, now = new Date()) {
  const start = today(rules.timezone, now);
  const dates = [];
  for (let i = rules.firstDay; i <= rules.daysAhead; i++) {
    const date = addDays(start, i);
    if (rules.weekdays.includes(weekday(date))) dates.push(date);
  }
  return dates;
}

export const longDate = (date) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));

export function clock(time) {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

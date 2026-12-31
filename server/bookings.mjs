import { bookableDates } from './calendar.mjs';
import { Refusal } from './http.mjs';

export function createBookings(db, rules) {
  const taken = () => {
    const set = new Set();
    for (const b of db.all("SELECT date, time FROM bookings WHERE status IN ('pending', 'confirmed')")) set.add(`${b.date} ${b.time}`);
    for (const b of db.all('SELECT date, time FROM blocks')) set.add(`${b.date} ${b.time}`);
    return set;
  };

  return {
    /** Every choosable day with its times, marked open or not. Never says who booked. */
    availability() {
      const busy = taken();
      return bookableDates(rules).map((date) => ({
        date,
        times: rules.times.map((time) => ({ time, open: !busy.has(`${date} `) && !busy.has(`${date} ${time}`) })),
      }));
    },

    create({ name, phone, date, time }) {
      if (!bookableDates(rules).includes(date) || !rules.times.includes(time)) {
        throw new Refusal(422, 'Choose one of the open days and times.', { field: 'time' });
      }
      const gone = () => new Refusal(409, 'That time was just taken. Please pick another one.', { field: 'time', code: 'taken' });
      try {
        return db.transaction(() => {
          if (db.get("SELECT 1 FROM blocks WHERE date = ? AND time IN ('', ?)", date, time)) throw gone();
          const held = db.get("SELECT count(*) AS n FROM bookings WHERE phone = ? AND status = 'pending'", phone).n;
          if (held >= rules.maxPendingPerPhone) {
            throw new Refusal(429, 'This number already has requests waiting for a call. Please call to add more.');
          }
          const { lastInsertRowid } = db.run('INSERT INTO bookings (created_at, name, phone, date, time) VALUES (?, ?, ?, ?, ?)', Date.now(), name, phone, date, time);
          return { id: Number(lastInsertRowid), date, time, status: 'pending' };
        });
      } catch (error) {
        // The database's own unique rule has the last word, even if two requests arrive together.
        if (/UNIQUE constraint failed: bookings/.test(error.message)) throw gone();
        throw error;
      }
    },

    /** Moves a booking along; returns false if it was no longer in the expected state. */
    change(id, action) {
      const step = { confirm: ['confirmed', 'pending'], decline: ['declined', 'pending'], cancel: ['cancelled', 'confirmed'] }[action];
      if (!step) return false;
      return db.run('UPDATE bookings SET status = ? WHERE id = ? AND status = ?', step[0], id, step[1]).changes === 1;
    },
  };
}

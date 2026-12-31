import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 3000;

  CREATE TABLE IF NOT EXISTS quotes (
    id INTEGER PRIMARY KEY,
    created_at INTEGER NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    photo TEXT,
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'done'))
  ) STRICT;

  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY,
    created_at INTEGER NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled'))
  ) STRICT;

  -- The rule that makes double booking impossible: one pending or confirmed booking per time.
  CREATE UNIQUE INDEX IF NOT EXISTS one_active_booking_per_time
    ON bookings (date, time) WHERE status IN ('pending', 'confirmed');

  -- time '' means the whole day is blocked
  CREATE TABLE IF NOT EXISTS blocks (
    date TEXT NOT NULL,
    time TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (date, time)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, csrf TEXT NOT NULL, password_tag TEXT NOT NULL, expires_at INTEGER NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS hits (key TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
  CREATE INDEX IF NOT EXISTS hits_by_key ON hits (key, at);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
`;

export function openDatabase(dataDir) {
  mkdirSync(join(dataDir, 'uploads'), { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'site.db'));
  db.exec(SCHEMA);

  db.prepare("INSERT OR IGNORE INTO settings VALUES ('secret', ?)").run(randomBytes(32).toString('hex'));
  const secret = db.prepare("SELECT value FROM settings WHERE key = 'secret'").get().value;

  const cache = new Map();
  const sql = (text) => cache.get(text) ?? cache.set(text, db.prepare(text)).get(text);

  return {
    secret,
    get: (text, ...args) => sql(text).get(...args),
    all: (text, ...args) => sql(text).all(...args),
    run: (text, ...args) => sql(text).run(...args),
    /** All or nothing; takes the write lock first so nothing can slip in between. */
    transaction(work) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = work();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close(),
  };
}

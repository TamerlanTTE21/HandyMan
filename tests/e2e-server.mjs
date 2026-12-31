// The real server on port 3100 with a temporary database and a test password.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import config from '../site.config.mjs';
import { createApp } from '../server/app.mjs';

const dataDir = mkdtempSync(join(tmpdir(), 'site-e2e-'));
createApp({ config, pagesDir: 'dist', dataDir, password: 'test password 123', trustProxy: true }).server.listen(3100, '127.0.0.1');

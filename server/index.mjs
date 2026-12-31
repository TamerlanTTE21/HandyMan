import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import config from '../site.config.mjs';
import { createApp } from './app.mjs';

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
if (existsSync(path('.env'))) process.loadEnvFile(path('.env'));

const env = process.env;
const port = Number(env.PORT || 3000), host = env.HOST || '127.0.0.1';
const { server, adminReady } = createApp({
  config,
  pagesDir: env.PAGES_DIR || path('dist'),
  dataDir: env.DATA_DIR || path('data'),
  password: env.ADMIN_PASSWORD,
  secure: env.SECURE === '1',
  trustProxy: env.TRUST_PROXY === '1',
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `\nPort ${port} is already in use. Is the site already running? Close it, or set another PORT in .env.\n` : error);
  process.exit(1);
});
server.listen(port, host, () => {
  const url = `http://${host === '127.0.0.1' ? 'localhost' : host}:${server.address().port}`;
  console.log(`\n  Site:   ${url}\n  Admin:  ${url}/admin${adminReady ? '' : '   (locked: set ADMIN_PASSWORD in .env, at least 10 characters, then start again)'}\n\n  Press Ctrl+C to stop.\n`);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.close(() => process.exit(0)); server.closeAllConnections(); });

// `npm start`: installs what is missing, builds the pages if something changed, starts everything.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);

const run = (label, command) => {
  console.log(`\n${label}...`);
  if (spawnSync(command, { stdio: 'inherit', shell: true }).status !== 0) {
    console.error(`\n${label} failed. The message above says why.`);
    process.exit(1);
  }
};
const newest = (path) => {
  if (!existsSync(path)) return 0;
  const s = statSync(path);
  return s.isDirectory() ? readdirSync(path).reduce((t, f) => Math.max(t, newest(join(path, f))), s.mtimeMs) : s.mtimeMs;
};

if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error(`Node.js 24 or newer is needed. This is ${process.version}. Get it at https://nodejs.org`);
  process.exit(1);
}
if (!existsSync('.env')) {
  copyFileSync('.env.example', '.env');
  console.log('\nCreated the file .env. Open it and set ADMIN_PASSWORD to unlock the admin page.');
}
if (newest('package-lock.json') > newest('node_modules/.package-lock.json')) run('Installing packages', 'npm install --no-fund --no-audit');
const sources = Math.max(...['src', 'public', 'shared', 'site.config.mjs', 'astro.config.mjs', 'package.json'].map(newest));
if (sources > newest('dist/index.html')) run('Building the site', 'npm run build');
await import('../server/index.mjs');

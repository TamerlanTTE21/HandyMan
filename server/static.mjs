// Serves the built pages. Files are read into memory once at start, so a request can
// only ever reach something that was built, never another file on the computer.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
};
const COMPRESS = new Set(['.html', '.css', '.js', '.xml', '.txt', '.svg', '.json']);

export function loadPages(dir) {
  const files = new Map();
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = join(entry.parentPath, entry.name), ext = extname(entry.name).toLowerCase();
    let path = `/${relative(dir, full).split(sep).join('/')}`;
    const body = readFileSync(full), small = COMPRESS.has(ext);
    const file = {
      body, br: small && brotliCompressSync(body), gzip: small && gzipSync(body),
      etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 20)}"`,
      headers: {
        'content-type': TYPES[ext] ?? 'application/octet-stream',
        'cache-control': path.startsWith('/_astro/') ? 'public, max-age=31536000, immutable' : ext === '.html' ? 'no-cache' : 'public, max-age=3600',
        ...(small && { vary: 'accept-encoding' }),
      },
    };
    if (ext === '.html') path = path.replace(/index\.html$/, '').replace(/\.html$/, '');
    files.set(path, file);
  }
  return files;
}

export function servePage(files, req, res, path, status = 200) {
  const file = files.get(path);
  if (!file) return false;
  if (status === 200 && req.headers['if-none-match'] === file.etag) {
    res.writeHead(304, { etag: file.etag, ...file.headers }).end();
    return true;
  }
  const accepts = req.headers['accept-encoding'] ?? '';
  const encoding = file.br && /\bbr\b/.test(accepts) ? 'br' : file.gzip && /\bgzip\b/.test(accepts) ? 'gzip' : null;
  const body = encoding ? file[encoding] : file.body;
  res.writeHead(status, { ...file.headers, etag: file.etag, 'content-length': body.length, ...(encoding && { 'content-encoding': encoding }) });
  res.end(req.method === 'HEAD' ? undefined : body);
  return true;
}

import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import config from './site.config.mjs';

export default defineConfig({
  site: config.domain,
  output: 'static',
  outDir: process.env.PAGES_DIR || './dist',
  build: { format: 'file', inlineStylesheets: 'always' },
  devToolbar: { enabled: false },
  vite: {
    plugins: [tailwindcss()],
    build: { assetsInlineLimit: 0 }, // keep scripts in files, so the security policy can forbid inline ones
    server: { proxy: { '/api': 'http://127.0.0.1:3000', '/admin': 'http://127.0.0.1:3000' } },
  },
});

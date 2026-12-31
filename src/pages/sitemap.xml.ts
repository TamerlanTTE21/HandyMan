import config from '../../site.config.mjs';

export const GET = () =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/privacy']
      .map((path) => `  <url><loc>${config.domain}${path}</loc></url>`)
      .join('\n')}\n</urlset>\n`,
  );

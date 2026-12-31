import config from '../../site.config.mjs';

// Pages stay readable even while "noindex" is on: search engines have to open a page to see that rule.
export const GET = () => new Response(`User-agent: *\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${config.domain}/sitemap.xml\n`);

import type { MetadataRoute } from 'next';

const SITE = 'https://quorum-os.vercel.app';

// Public pages are indexable; the workspace is per-user and behind sign-in, so crawlers are kept out of it.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/pricing'],
      disallow: ['/api/', '/dashboard', '/documents', '/review', '/analytics', '/search', '/settings', '/admin', '/crawl', '/benchmarks'],
    },
    sitemap: `${SITE}/sitemap.xml`,
  };
}

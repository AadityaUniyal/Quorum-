import type { MetadataRoute } from 'next';

const SITE = 'https://quorum-os.vercel.app';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE}/pricing`, changeFrequency: 'monthly', priority: 0.6 },
  ];
}

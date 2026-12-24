import type { MetadataRoute } from 'next'
import { loadSearchableClinics } from '../lib/load-public-clinic'
import { INDEXED_PATHS, SITE_URL } from '../lib/site'

// Rebuilt at most once an hour. One file holds up to 50,000 addresses (TD-021).
export const revalidate = 3600

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = INDEXED_PATHS.map((path) => ({
    url: `${SITE_URL}${path === '/' ? '' : path}`,
    changeFrequency: path === '/' || path === '/funcionalidades' ? 'weekly' : 'yearly',
    priority: path === '/' ? 1 : path === '/funcionalidades' ? 0.8 : 0.3,
  }))
  let slugs: string[] = []
  try {
    slugs = await loadSearchableClinics()
  } catch (error) {
    // A build never depends on the API; later, a failure keeps the previous sitemap.
    if (process.env.NEXT_PHASE !== 'phase-production-build') throw error
  }
  return [
    ...pages,
    ...slugs.map((slug) => ({
      url: `${SITE_URL}/c/${slug}`,
      changeFrequency: 'weekly' as const,
      priority: 0.6,
    })),
  ]
}

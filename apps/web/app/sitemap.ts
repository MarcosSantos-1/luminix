import type { MetadataRoute } from 'next'
import { INDEXED_PATHS, SITE_URL } from '../lib/site'

export default function sitemap(): MetadataRoute.Sitemap {
  return INDEXED_PATHS.map((path) => ({
    url: `${SITE_URL}${path === '/' ? '' : path}`,
    changeFrequency: path === '/' || path === '/funcionalidades' ? 'weekly' : 'yearly',
    priority: path === '/' ? 1 : path === '/funcionalidades' ? 0.8 : 0.3,
  }))
}

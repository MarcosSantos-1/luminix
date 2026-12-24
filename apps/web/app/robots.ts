import type { MetadataRoute } from 'next'
import { SITE_URL } from '../lib/site'

/**
 * Sites dos espaços (/c/*) e anúncios (/para/*) ficam liberados para leitura. Anúncios ficam fora
 * do Google pela meta `noindex`; cada site de espaço decide a sua (`searchable`). Links pessoais
 * (pagar, confirmar, convite, presente) e a área da cliente não são rastreados.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/api/',
        '/cliente',
        '/acesso',
        '/app-retorno/',
        '/pagar/',
        '/confirmar/',
        '/convite/',
        '/presente/',
        '/c/previa',
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  }
}

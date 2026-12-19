import type { MetadataRoute } from 'next'
import { SITE_URL } from '../lib/site'

/**
 * Sites dos espaços (/c/*) e anúncios (/para/*) ficam liberados para leitura (prévia de link e
 * revisão de anúncios), mas fora do Google pela meta `noindex` de cada página. Links pessoais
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

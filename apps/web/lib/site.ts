import type { Metadata } from 'next'

/**
 * Constantes do site institucional. Ajuste aqui, não nos componentes.
 */

/** Endereço público do site (links absolutos, prévia de link, sitemap). */
export const SITE_URL = 'https://luminix.beauty'

/**
 * Páginas /para/<slug> com prévia própria em public/og/para-<slug>.jpg. As demais usam a da home.
 * Para uma página nova de anúncio, gere a imagem 1200×630 e some o slug aqui.
 */
export const NICHE_PREVIEWS = ['tatuagem', 'estetica', 'cabeleireiras', 'manicures']

/**
 * ID de métricas do Google Analytics 4 (G-XXXXXXXXXX), público por natureza. Vazio = Analytics
 * desligado e o aviso de cookies só informa os essenciais.
 */
export const GA_MEASUREMENT_ID = 'G-40F1VNXZKB'

/**
 * ID do Pixel da Meta (conjunto de dados "Luminix site", Gerenciador de Eventos). Público por
 * natureza. Vazio = Pixel desligado. Roda sob a mesma regra do Analytics (consentimento e só nas
 * páginas de apresentação), para medir os anúncios do próprio Luminix no Instagram e Facebook.
 */
export const META_PIXEL_ID = '1701658998413167'

/**
 * Onde o Analytics pode medir: só as páginas de apresentação do Luminix. Nunca a área da cliente
 * (/cliente), os sites dos espaços (/c), confirmação, pagamento, convite ou presente.
 */
const ANALYTICS_PREFIXES = ['/funcionalidades', '/para/', '/termos', '/privacidade', '/cookies']
export function isAnalyticsPath(pathname: string | null): boolean {
  if (!pathname) return false
  return pathname === '/' || ANALYTICS_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

/** Páginas institucionais que o Google pode indexar (sitemap e robots). */
export const INDEXED_PATHS = ['/', '/funcionalidades', '/termos', '/privacidade', '/cookies']

/**
 * Prévia de link (WhatsApp, Instagram, Facebook) e indexação das páginas de venda do Luminix.
 * Fica só nessas páginas: links de espaços, confirmação e pagamento, que vão para as clientes,
 * não podem mostrar o anúncio do Luminix para donas de espaço.
 */
export function marketingMetadata({
  title,
  description,
  path,
  index = true,
  preview,
}: {
  title: string
  description: string
  path: string
  /** Páginas de anúncio (/para/*) ficam fora do Google, mas com prévia. */
  index?: boolean
  /** Prévia própria da página (1200×630 em public/og); sem ela, a da home. */
  preview?: { src: string; alt: string }
}): Metadata {
  const image = {
    url: preview?.src ?? '/og/luminix.jpg',
    width: 1200,
    height: 630,
    alt:
      preview?.alt ?? 'Luminix: agenda cheia, sem viver no WhatsApp. 12 dias grátis, sem cartão.',
  }
  const shareTitle = title.includes('Luminix') ? title : `${title} | Luminix`
  return {
    title,
    description,
    alternates: index ? { canonical: path } : undefined,
    robots: index ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: {
      type: 'website',
      locale: 'pt_BR',
      siteName: 'Luminix',
      url: path,
      title: shareTitle,
      description,
      images: [image],
    },
    twitter: { card: 'summary_large_image', title: shareTitle, description, images: [image.url] },
  }
}

/** Dias de teste gratuito anunciados nos botões e textos. */
export const TRIAL_DAYS = 12

/** Vídeo de apresentação: horizontal no computador, vertical no celular (arquivos em public/video). */
export const DEMO_VIDEO = {
  desktop: { src: '/video/luminix-desktop.mp4', poster: '/video/poster-desktop.jpg' },
  mobile: { src: '/video/luminix-mobile.mp4', poster: '/video/poster-mobile.jpg' },
} as const

/** Número de suporte e relacionamento (formato wa.me/55DDDNUMERO). */
export const SUPPORT_WHATSAPP_URL =
  'https://wa.me/5511991703410?text=' + encodeURIComponent('Oi! Tenho uma dúvida sobre o Luminix.')

/** E-mail oficial de atendimento e de privacidade (confirmado pelo dono em 2026-12-19). */
export const SUPPORT_EMAIL = 'contato@luminix.beauty'

/** Planos anunciados no site. Valores em reais. */
export const PLAN_MONTHLY_PRICE = 99.9
export const PLAN_YEARLY_PRICE = 900

export function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

/**
 * WhatsApp com IA e marketing com IA (artes, calendário, legendas e publicação no Instagram).
 * Enquanto `false`, o site mostra a etiqueta "Em breve" nesses recursos. No lançamento, troque
 * para `true` (e marque os itens em lib/modules.ts como disponíveis).
 */
export const AI_FEATURES_LIVE: boolean = true

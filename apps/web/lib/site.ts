import type { Metadata } from 'next'

/**
 * Constantes do site institucional. Ajuste aqui, não nos componentes.
 */

/** Endereço público do site (links absolutos, prévia de link, sitemap). */
export const SITE_URL = 'https://luminix.beauty'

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
}: {
  title: string
  description: string
  path: string
  /** Páginas de anúncio (/para/*) ficam fora do Google, mas com prévia. */
  index?: boolean
}): Metadata {
  const image = {
    url: '/og/luminix.jpg',
    width: 1200,
    height: 630,
    alt: 'Luminix: agenda cheia, sem viver no WhatsApp. 12 dias grátis, sem cartão.',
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

/**
 * URL de incorporação do vídeo de apresentação (ex.: https://www.youtube-nocookie.com/embed/ID).
 * Vazio = o modal mostra um aviso de "vídeo em produção".
 */
export const DEMO_VIDEO_EMBED_URL: string = ''

/** Número de suporte e relacionamento (formato wa.me/55DDDNUMERO). */
export const SUPPORT_WHATSAPP_URL =
  'https://wa.me/5511991703410?text=' + encodeURIComponent('Oi! Tenho uma dúvida sobre o Luminix.')

/** PENDENTE: confirmar o e-mail de atendimento. */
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

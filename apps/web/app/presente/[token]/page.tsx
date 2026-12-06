import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { giftContents, giftTokenPattern, loadGift } from '../../../lib/gift'
import { GiftPage } from './gift-view'
import '../gift.css'

// Gift link (ADR-049). The token in the URL is the credential: no index, no referrer.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>
}): Promise<Metadata> {
  const { token } = await params
  const gift = await loadGift(token)
  const name = gift?.recipientName.split(' ')[0]
  const title = gift
    ? `${name}, você ganhou um presente de ${gift.buyerName}`
    : 'Você ganhou um presente'
  const description = gift
    ? `${giftContents(gift)} no ${gift.clinic.name}. Toque para ver e resgatar.`
    : 'Toque para ver o seu presente no Luminix.'
  return {
    // WhatsApp needs the preview picture at an absolute address on the public site.
    ...(process.env.NODE_ENV === 'production'
      ? { metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://luminix.beauty') }
      : {}),
    title,
    description,
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
    openGraph: { title, description, type: 'website', siteName: 'Luminix' },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default async function GiftLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!giftTokenPattern.test(token)) notFound()
  // Read again in the browser: marks it opened and shows the current state.
  return <GiftPage token={token} />
}

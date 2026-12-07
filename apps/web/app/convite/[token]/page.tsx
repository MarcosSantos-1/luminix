import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { InvitePage } from './invite-view'
import '../../presente/gift.css'

// Invite of a record to the app (ADR-050). The token is the credential: no index, no referrer.
export const metadata: Metadata = {
  title: 'Convite para o app',
  description: 'Toque para entrar no app do seu espaço e acompanhar seus horários.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default async function InviteLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) notFound()
  return <InvitePage token={token} />
}

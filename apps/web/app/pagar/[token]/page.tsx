import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PayView } from './pay-view'
import '../../confirmar/confirm.css'
import '../pay.css'

// Link de pagamento do sinal (ADR-052 §6). The token in the URL is the credential: no index,
// no referrer (links opened from here must not receive it).
export const metadata: Metadata = {
  title: 'Pagar sinal',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default async function PayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) notFound()
  // Read in the browser, straight from the API: each person counts against their own IP limit.
  return <PayView token={token} />
}

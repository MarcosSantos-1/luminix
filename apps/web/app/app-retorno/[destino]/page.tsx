import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BackToApp } from './back-to-app'
import '../../presente/gift.css'

// Where Stripe sends someone who paid inside the phone app (presente or visit): the page hands
// her back to the app through its scheme; the in-app browser closes on that address.
export const metadata: Metadata = {
  title: 'Voltando para o app',
  robots: { index: false, follow: false },
}

const destinations = ['presentes', 'agenda'] as const

export default async function AppReturnPage({
  params,
  searchParams,
}: {
  params: Promise<{ destino: string }>
  searchParams: Promise<{ pagamento?: string }>
}) {
  const { destino } = await params
  const { pagamento } = await searchParams
  if (!destinations.includes(destino as (typeof destinations)[number])) notFound()
  const status = pagamento === 'ok' ? 'ok' : 'cancelado'
  return <BackToApp target={`luminix://${destino}?pagamento=${status}`} paid={status === 'ok'} />
}

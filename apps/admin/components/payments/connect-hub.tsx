'use client'

import { Banknote, ChevronRight, CreditCard, Landmark } from 'lucide-react'

/** Once the account is approved: the doors to what the owner checks day to day. */
export function ConnectHub({
  onOpen,
  disabled,
}: {
  onOpen: (purpose: 'management' | 'payments' | 'payouts') => void
  disabled: boolean
}) {
  const doors = [
    {
      purpose: 'payments' as const,
      icon: CreditCard,
      title: 'Pagamentos e reembolsos',
      text: 'Cada pagamento recebido, devoluções e contestações.',
    },
    {
      purpose: 'payouts' as const,
      icon: Banknote,
      title: 'Repasses',
      text: 'Quanto e quando a Stripe depositou na sua conta.',
    },
    {
      purpose: 'management' as const,
      icon: Landmark,
      title: 'Dados e conta bancária',
      text: 'Confira ou altere a conta que recebe e os dados do espaço.',
    },
  ]
  return (
    <section className="connect-hub" aria-label="Pagamento pelo app">
      <div className="connect-hub-doors">
        {doors.map(({ purpose, icon: Icon, title, text }) => (
          <button
            key={purpose}
            type="button"
            className="connect-hub-door"
            disabled={disabled}
            onClick={() => onOpen(purpose)}
          >
            <span className="connect-next-icon" aria-hidden>
              <Icon size={20} />
            </span>
            <span className="connect-hub-door-copy">
              <strong>{title}</strong>
              <span>{text}</span>
            </span>
            <ChevronRight size={18} aria-hidden className="connect-hub-door-arrow" />
          </button>
        ))}
      </div>
    </section>
  )
}

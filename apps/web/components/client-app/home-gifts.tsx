'use client'

import { ArrowRight, Gift, MessageCircle } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { formatMoney } from '../../lib/client-app/format'
import { giftShareText, markGiftSent, pendingGifts } from '../../lib/client-app/gift-share'
import type { Gift as GiftItem } from '../../lib/client-app/types'
import { GiftPix } from './gift-pix'
import { Sheet } from './ui'

const yourGifts = '/cliente/presentes#seus-presentes'

/** Home: gifts waiting for her Pix or to be sent. Once sent they live in "Seus presentes". */
export function HomeGifts({
  slug,
  spaceName,
  gifts,
  onChange,
}: {
  slug: string
  spaceName: string
  gifts: GiftItem[]
  onChange: () => Promise<void> | void
}) {
  const [paying, setPaying] = useState<string | null>(null)
  const [, setSentTick] = useState(0)
  const pending = pendingGifts(gifts)
  if (!gifts.length) return null
  const open = gifts.find((gift) => gift.id === paying && gift.status === 'awaiting')

  return (
    <section className="ca-section" aria-label="Presentes">
      <header>
        <h2>Presentes</h2>
        <Link href={yourGifts} className="ca-more">
          Seus presentes <ArrowRight size={15} aria-hidden />
        </Link>
      </header>
      {pending.length === 0 && <p className="ca-muted">Nenhum presente esperando por você.</p>}
      {pending.length > 0 && (
        <ul className="ca-gift-list">
          {pending.map((gift) => (
            <li key={gift.id} className="ca-gift" data-status={gift.status}>
              <div className="ca-gift-top">
                <span className="ca-gift-avatar" aria-hidden>
                  <Gift size={18} />
                </span>
                <span>
                  <strong>Para {gift.recipientName}</strong>
                  <small>
                    {gift.packageName} · {formatMoney(gift.amountCents)}
                  </small>
                </span>
                <b className="ca-gift-status">
                  {gift.status === 'ready'
                    ? 'Disponível'
                    : gift.directPix?.disputed
                      ? 'Presente não confirmado'
                      : gift.directPix?.reported
                        ? 'Aguardando o espaço'
                        : 'Aguardando pagamento'}
                </b>
              </div>
              {gift.status === 'ready' ? (
                <a
                  className="ca-button ca-gift-whatsapp"
                  href={`https://wa.me/?text=${encodeURIComponent(giftShareText(gift, spaceName))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    markGiftSent(gift)
                    // After the link has opened: the card leaves the home.
                    window.setTimeout(() => setSentTick((tick) => tick + 1), 600)
                  }}
                >
                  <MessageCircle size={18} aria-hidden /> Enviar pelo WhatsApp
                </a>
              ) : gift.directPix ? (
                <button type="button" className="ca-button" onClick={() => setPaying(gift.id)}>
                  {gift.directPix.reported && !gift.directPix.disputed
                    ? 'Acompanhar'
                    : 'Ver código Pix'}
                </button>
              ) : (
                <Link className="ca-button" href={yourGifts}>
                  Concluir pagamento
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <Sheet title="Pix do presente" onClose={() => setPaying(null)}>
          <GiftPix slug={slug} gift={open} onReported={onChange} />
        </Sheet>
      )}
    </section>
  )
}

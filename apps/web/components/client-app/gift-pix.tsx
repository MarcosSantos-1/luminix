'use client'

import { Check, Clock3, Copy, MessageCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { PixReportedDialog } from './pix-reported-dialog'
import { formatMoney } from '../../lib/client-app/format'
import { reportGiftPix } from '../../lib/client-app/store'
import type { Gift } from '../../lib/client-app/types'
import { toast } from './toast'

/**
 * A gift paid by Pix straight to the space (ADR-049): the code on screen, to copy, and
 * "Já fiz o Pix", which warns the space to check its bank.
 */
export function GiftPix({
  slug,
  gift,
  onReported,
}: {
  slug: string
  gift: Gift
  onReported: () => Promise<void> | void
}) {
  const [busy, setBusy] = useState(false)
  const [informed, setInformed] = useState(false)
  const router = useRouter()
  const direct = gift.directPix
  if (!direct) return null
  const waiting = direct.reported && !direct.disputed
  const pix = direct.pix

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pix!.code)
      toast.success('Código Pix copiado', 'Cole no app do seu banco para pagar.')
    } catch {
      toast.error('Não foi possível copiar', 'Selecione o código e copie manualmente.')
    }
  }
  const report = async () => {
    setBusy(true)
    const problem = await reportGiftPix(slug, gift.id)
    setBusy(false)
    // Refreshing now could unmount this screen and its dialog: it runs when she presses Ok.
    if (problem) toast.error('Não foi possível avisar', problem)
    else setInformed(true)
  }
  const finish = async () => {
    setInformed(false)
    await onReported()
    router.push('/cliente')
  }

  return (
    <div className="ca-gift-pix">
      <p className="ca-deposit-note">
        <Clock3 size={15} aria-hidden />
        <span>
          {direct.disputed
            ? 'Presente não confirmado. Entre em contato com a clínica e envie o comprovante.'
            : waiting
              ? 'O espaço vai conferir o pagamento. Depois disso, o link para enviar aparece.'
              : `Pague ${formatMoney(gift.amountCents)} por Pix${pix ? ` para ${pix.holder}` : ''} e toque em “Já fiz o Pix”.`}
        </span>
      </p>
      {!waiting && pix && (
        <>
          <code className="ca-deposit-code">{pix.code}</code>
          <button type="button" className="ca-button" onClick={() => void copy()}>
            <Copy size={18} aria-hidden /> Copiar código Pix
          </button>
          <small className="ca-deposit-key">Chave Pix: {pix.key}</small>
          <button
            type="button"
            className="ca-button ghost"
            disabled={busy}
            onClick={() => void report()}
          >
            <Check size={18} aria-hidden /> {busy ? 'Enviando…' : 'Já fiz o Pix'}
          </button>
        </>
      )}
      <PixReportedDialog open={informed} kind="gift" onDone={() => void finish()} />
      {direct.contactPhone && (
        <a
          className="ca-link"
          href={`https://wa.me/${direct.contactPhone.replace(/\D/g, '')}?text=${encodeURIComponent(`Oi! Paguei um presente de ${formatMoney(gift.amountCents)} por Pix (${gift.packageName}, para ${gift.recipientName}). Pode confirmar?`)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MessageCircle size={16} aria-hidden /> Falar com o espaço
        </a>
      )}
    </div>
  )
}

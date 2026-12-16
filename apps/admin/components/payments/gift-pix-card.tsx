'use client'

import { toast } from '@heroui/react'
import { Gift } from 'lucide-react'
import { useState } from 'react'
import type { ClinicApi } from '@/components/manager/settings/clinic-api'
import type { RulesResponse } from '@/components/manager/settings/rules-settings'
import './receipts.css'

/** The card from the saved rules; it starts over when a save changes them. */
export function GiftCard({ api, data }: { api: ClinicApi; data: RulesResponse }) {
  const hasKey = Boolean(data.pix?.key)
  const inApp = data.giftsApp === true
  const on = data.gifts === true
  return (
    <GiftPixCard
      key={`${on}-${hasKey}-${inApp}`}
      api={api}
      initial={on}
      hasKey={hasKey}
      inApp={inApp}
    />
  )
}

/**
 * "Aceitar presentes": on by default once the space can be paid for them (payments in the app,
 * or a deposit with a Pix key). Paid to the Pix key, the team confirms each one (ADR-049).
 */
export function GiftPixCard({
  api,
  initial,
  hasKey,
  inApp,
}: {
  api: ClinicApi
  /** What is saved, or the default. */
  initial: boolean
  hasKey: boolean
  /** Packages are paid in the app: gifts are paid there too. */
  inApp: boolean
}) {
  const [enabled, setEnabled] = useState(initial)
  const [busy, setBusy] = useState(false)
  const payable = inApp || hasKey
  const on = payable && enabled

  async function change() {
    const next = !on
    setBusy(true)
    setEnabled(next)
    try {
      await api.put('settings/gift-pix', { enabled: next })
      toast.success(next ? 'Presentes ligados.' : 'Presentes desligados.')
    } catch {
      setEnabled(!next)
      toast.danger('Não foi possível salvar. Tente de novo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="gifts-card" aria-label="Aceitar presentes">
      <div className="gifts-card-head">
        <span className="gifts-card-icon" aria-hidden>
          <Gift size={22} />
        </span>
        <div className="gifts-card-title">
          <h3>Aceitar presentes</h3>
          <p>Suas clientes dão tratamentos de presente, por um link.</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Aceitar presentes"
          className="gifts-switch"
          disabled={busy || !payable}
          onClick={() => void change()}
        >
          <span />
        </button>
      </div>
      <p className="gifts-card-note">
        {!payable
          ? 'Para ligar, salve primeiro a sua chave Pix.'
          : !on
            ? 'Desligado: a opção de presentear não aparece para a cliente.'
            : inApp
              ? 'A cliente compra e paga o presente pelo app.'
              : 'A cliente paga na sua chave Pix e você confirma no painel (Início) ou respondendo no WhatsApp. O link só funciona depois disso.'}
      </p>
    </section>
  )
}

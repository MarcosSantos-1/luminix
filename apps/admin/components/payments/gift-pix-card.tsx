'use client'

import { toast } from '@heroui/react'
import { ArrowRight, Gift } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { useClinicResource, type ClinicApi } from '@/components/manager/settings/clinic-api'
import './receipts.css'

/**
 * "Aceitar presentes". With payments in the app, gifts are sold there; without it, they are paid
 * to the space's Pix and confirmed by the team (ADR-049).
 */
export function GiftPixCard({
  api,
  initial,
  hasKey,
  inApp,
  setupHref,
}: {
  api: ClinicApi
  initial: boolean
  hasKey: boolean
  /** Payments in the app are on: gifts are already sold, paid there. */
  inApp: boolean
  /** Where to register the Pix key; absent on the Recebimentos page itself. */
  setupHref?: string
}) {
  const [enabled, setEnabled] = useState(initial)
  const [busy, setBusy] = useState(false)
  const on = inApp || enabled

  async function change() {
    const next = !enabled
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
          disabled={inApp || busy || (!hasKey && !enabled)}
          onClick={() => void change()}
        >
          <span />
        </button>
      </div>
      <p className="gifts-card-note">
        {inApp
          ? 'Ligado: com o pagamento pelo app, a cliente compra e paga o presente ali mesmo.'
          : !hasKey
            ? setupHref
              ? 'Para ligar, cadastre primeiro a sua chave Pix.'
              : 'Para ligar, cadastre sua chave Pix no passo “Sua conta”, logo abaixo, e toque em Salvar.'
            : 'A cliente paga na sua chave Pix e você confirma no painel (Início) ou respondendo no WhatsApp. O link só funciona depois disso.'}
      </p>
      {!inApp && !hasKey && setupHref ? (
        <Link className="gifts-card-action" href={setupHref}>
          Cadastrar chave Pix <ArrowRight size={16} aria-hidden />
        </Link>
      ) : null}
    </section>
  )
}

/** The same card in Financeiro, loading what it needs. */
export function GiftAccess({ api, setupHref }: { api: ClinicApi; setupHref: string }) {
  const rules = useClinicResource<{ giftPix?: boolean; pix?: { key?: string } | null }>(
    api,
    'booking-rules',
  )
  const inApp = useClinicResource<{ active: boolean }>(api, 'payments/in-app')
  if (!rules.data || !inApp.data) return null
  return (
    <GiftPixCard
      api={api}
      initial={rules.data.giftPix === true}
      hasKey={Boolean(rules.data.pix?.key)}
      inApp={inApp.data.active}
      setupHref={setupHref}
    />
  )
}

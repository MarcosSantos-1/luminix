'use client'

import { Button } from '@heroui/react'
import { Check, Clock3, Gift } from 'lucide-react'
import { useState } from 'react'
import { QuickModal } from '../quick-modal'
import type { ClinicApi } from '../settings/clinic-api'
import { money } from './format'

export type PendingGift = {
  id: string
  buyer: string
  recipient: string
  item: string
  cents: number
  reported: boolean
}

/** Gifts paid to the space's own Pix: the link only works after someone checks the bank here. */
export function GiftChecklist({
  api,
  isOpen,
  items,
  onOpenChange,
  onDone,
}: {
  api: ClinicApi
  isOpen: boolean
  items: PendingGift[]
  onOpenChange: (open: boolean) => void
  onDone: (message: string) => void
}) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [asking, setAsking] = useState('')

  async function act(item: PendingGift, action: 'confirm' | 'dispute' | 'cancel', done: string) {
    setBusy(item.id)
    setError('')
    try {
      await api.post(`gifts/${item.id}/pix/${action}`, {})
      setAsking('')
      onDone(done)
    } catch {
      setError('Não foi possível registrar. Tente novamente.')
    } finally {
      setBusy('')
    }
  }

  return (
    <QuickModal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      size="lg"
      badge={
        <>
          <Gift size={14} aria-hidden /> Presente por Pix
        </>
      }
      title="Presentes para conferir"
      subtitle="Confira no extrato pelo valor e pelo nome antes de confirmar. Só então o link do presente é liberado."
    >
      {items.length ? (
        <ul className="deposit-list">
          {items.map((item) => (
            <li key={item.id} className={item.reported ? 'is-reported' : 'is-awaiting'}>
              <div>
                <strong>{item.buyer}</strong>
                <small>
                  {item.item} · para {item.recipient}
                </small>
                <span className="deposit-list-state">
                  {item.reported ? (
                    <>
                      <Check size={13} aria-hidden /> Avisou que pagou
                    </>
                  ) : (
                    <>
                      <Clock3 size={13} aria-hidden /> Aguardando pagamento
                    </>
                  )}
                </span>
              </div>
              <b>{money(item.cents)}</b>
              <Button
                size="sm"
                isDisabled={busy !== ''}
                onPress={() => void act(item, 'confirm', `Presente de ${item.buyer} confirmado.`)}
              >
                {busy === item.id ? 'Registrando…' : 'Confirmar recebido'}
              </Button>
              {asking === item.id ? (
                <div className="deposit-list-ask" role="alert">
                  <span>A cliente é avisada. O que aconteceu?</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() =>
                      void act(item, 'dispute', 'Registrado. O pedido continua aberto.')
                    }
                  >
                    Não localizei ainda
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => void act(item, 'cancel', 'Pedido de presente cancelado.')}
                  >
                    Cancelar o pedido
                  </Button>
                  <Button size="sm" variant="ghost" onPress={() => setAsking('')}>
                    Voltar
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={busy !== ''}
                  onPress={() => setAsking(item.id)}
                >
                  Não recebi
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="settings-muted">Nenhum presente pendente.</p>
      )}
      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : null}
    </QuickModal>
  )
}

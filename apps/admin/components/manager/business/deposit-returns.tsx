'use client'

import { Button } from '@heroui/react'
import { Check, QrCode } from 'lucide-react'
import { useState } from 'react'
import { clock, dayLabel } from '../appointments/model'
import { QuickModal } from '../quick-modal'
import type { ClinicApi } from '../settings/clinic-api'
import { money } from './format'

export type DepositReturn = {
  id: string
  startsAt: string
  client: string
  service: string
  phone: string | null
  cents: number
}

/**
 * Pix deposits the space's own rule sends back (canceled in time, canceled by the space, or a
 * rule that never keeps it). Luminix does not hold the money: the team sends the Pix and marks it.
 */
export function DepositReturns({
  api,
  isOpen,
  items,
  onOpenChange,
  onReturned,
}: {
  api: ClinicApi
  isOpen: boolean
  items: DepositReturn[]
  onOpenChange: (open: boolean) => void
  onReturned: (message: string) => void
}) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function returned(item: DepositReturn) {
    setBusy(item.id)
    setError('')
    try {
      await api.post(`appointments/${item.id}/deposit/returned`, {})
      onReturned(`Devolução para ${item.client} registrada.`)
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
          <QrCode size={14} aria-hidden /> Sinal por Pix
        </>
      }
      title="Sinais para devolver"
      subtitle="Faça o Pix para a cliente e marque aqui. A saída vai para o Financeiro."
    >
      {items.length ? (
        <ul className="deposit-list">
          {items.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.client}</strong>
                <small>
                  {item.service} · {dayLabel(item.startsAt)} às {clock(item.startsAt)}
                  {item.phone ? ` · ${item.phone}` : ''}
                </small>
              </div>
              <b>{money(item.cents)}</b>
              <Button size="sm" isDisabled={busy !== ''} onPress={() => void returned(item)}>
                <Check size={14} aria-hidden /> {busy === item.id ? 'Salvando…' : 'Já devolvi'}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="settings-muted">Nenhuma devolução pendente.</p>
      )}
      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : null}
    </QuickModal>
  )
}

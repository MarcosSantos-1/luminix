'use client'

import { Button } from '@heroui/react'
import { QrCode, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { DepositChecklist, type PendingDeposit } from '../business/deposit-checklist'
import { money } from '../business/format'
import { GiftChecklist, type PendingGift } from '../business/gift-checklist'
import type { ClinicApi } from '../settings/clinic-api'

/** Tells the pages that a Pix was checked here, so they reload their own lists. */
export const pixChecked = 'luminix:pix-checked'

type Pending = {
  gifts: (PendingGift & { reportedAt: string })[]
  deposits: PendingDeposit[]
}

const storageKey = (clinicId: string) => `luminix:pix-alert:${clinicId}`
function readClosed(clinicId: string): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(storageKey(clinicId)) ?? '[]') as string[]
  } catch {
    return []
  }
}

/**
 * On screen, in any page of the panel: a client says she sent a Pix (gift or deposit) and the
 * team confirms it right there. Closing hides that notice only; a new Pix shows up again.
 */
export function PixAlert({
  api,
  clinicId,
  tick,
  onChecked,
}: {
  api: ClinicApi
  clinicId: string
  /** Changes when the workspace refreshes its notices. */
  tick: number
  onChecked: () => void
}) {
  const [pending, setPending] = useState<Pending>({ gifts: [], deposits: [] })
  const [closed, setClosed] = useState<string[]>(() =>
    typeof window === 'undefined' ? [] : readClosed(clinicId),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [details, setDetails] = useState<'gifts' | 'deposits' | null>(null)

  const load = useCallback(() => {
    if (!api.ready || document.visibilityState !== 'visible') return
    void api
      .get<Pending>('pix-pending')
      .then((data) => setPending({ gifts: data.gifts ?? [], deposits: data.deposits ?? [] }))
      .catch(() => undefined)
  }, [api])
  useEffect(() => {
    load()
  }, [load, tick])
  useEffect(() => {
    const timer = window.setInterval(load, 20_000)
    window.addEventListener('focus', load)
    document.addEventListener('visibilitychange', load)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', load)
      document.removeEventListener('visibilitychange', load)
    }
  }, [load])

  const items = [
    ...pending.gifts.map((gift) => ({
      key: `${gift.id}:${gift.reportedAt}`,
      kind: 'gifts' as const,
      title: 'Pix de presente informado',
      name: gift.buyer,
      detail: `${gift.item} · para ${gift.recipient}`,
      cents: gift.cents,
      path: `gifts/${gift.id}/pix/confirm`,
    })),
    ...pending.deposits.map((deposit) => ({
      key: `${deposit.id}:${deposit.reportedAt}`,
      kind: 'deposits' as const,
      title: 'Pix de sinal informado',
      name: deposit.client,
      detail: deposit.service,
      cents: deposit.cents,
      path: `appointments/${deposit.id}/deposit/confirm`,
    })),
  ].filter((item) => !closed.includes(item.key))
  const item = items[0]

  const changed = () => {
    load()
    onChecked()
    window.dispatchEvent(new Event(pixChecked))
  }
  function close(key: string) {
    const next = [...closed, key].slice(-100)
    setClosed(next)
    setError('')
    try {
      sessionStorage.setItem(storageKey(clinicId), JSON.stringify(next))
    } catch {
      // Private mode: it comes back on the next visit.
    }
  }
  async function confirm(path: string) {
    setBusy(true)
    setError('')
    try {
      await api.post(path, {})
      changed()
    } catch {
      setError('Não foi possível confirmar. Toque em "Ver detalhes".')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {item && !details ? (
        <aside className="pix-alert" role="alertdialog" aria-label={item.title}>
          <header>
            <span aria-hidden>
              <QrCode size={18} />
            </span>
            <strong>{item.title}</strong>
            {items.length > 1 ? <small>1 de {items.length}</small> : null}
            <button type="button" aria-label="Fechar aviso" onClick={() => close(item.key)}>
              <X size={16} aria-hidden />
            </button>
          </header>
          <p>
            <b>{item.name}</b> diz que pagou <b>{money(item.cents)}</b>
            <small>{item.detail}</small>
          </p>
          <p className="pix-alert-hint">Confira no extrato do banco antes de confirmar.</p>
          {error ? (
            <p className="apt-error" role="alert">
              {error}
            </p>
          ) : null}
          <div>
            <Button isDisabled={busy} onPress={() => void confirm(item.path)}>
              {busy ? 'Confirmando…' : 'Confirmar recebido'}
            </Button>
            <Button variant="secondary" onPress={() => setDetails(item.kind)}>
              Ver detalhes
            </Button>
          </div>
        </aside>
      ) : null}
      <GiftChecklist
        api={api}
        isOpen={details === 'gifts'}
        items={pending.gifts}
        onOpenChange={(open) => setDetails(open ? 'gifts' : null)}
        onDone={changed}
      />
      <DepositChecklist
        api={api}
        isOpen={details === 'deposits'}
        items={pending.deposits}
        onOpenChange={(open) => setDetails(open ? 'deposits' : null)}
        onConfirmed={changed}
      />
    </>
  )
}

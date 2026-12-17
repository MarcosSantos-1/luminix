'use client'

import { QrCode, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { PendingDeposit } from '../business/deposit-checklist'
import { money } from '../business/format'
import type { PendingGift } from '../business/gift-checklist'
import type { ClinicApi } from '../settings/clinic-api'
import { PixActions, pixChecked } from './pix-actions'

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
      title: 'Pix de presente informado',
      name: gift.buyer,
      detail: `${gift.item} · para ${gift.recipient}`,
      cents: gift.cents,
      path: `gifts/${gift.id}/pix`,
    })),
    ...pending.deposits.map((deposit) => ({
      key: `${deposit.id}:${deposit.reportedAt}`,
      title: 'Pix de sinal informado',
      name: deposit.client,
      detail: deposit.service,
      cents: deposit.cents,
      path: `appointments/${deposit.id}/deposit`,
    })),
  ].filter((item) => !closed.includes(item.key))
  const item = items[0]

  // A Pix checked anywhere (here or on the home) leaves the notice at once.
  useEffect(() => {
    window.addEventListener(pixChecked, load)
    return () => window.removeEventListener(pixChecked, load)
  }, [load])
  function close(key: string) {
    const next = [...closed, key].slice(-100)
    setClosed(next)
    try {
      sessionStorage.setItem(storageKey(clinicId), JSON.stringify(next))
    } catch {
      // Private mode: it comes back on the next visit.
    }
  }
  return item ? (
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
      <PixActions key={item.key} api={api} path={item.path} onDone={onChecked} />
    </aside>
  ) : null
}

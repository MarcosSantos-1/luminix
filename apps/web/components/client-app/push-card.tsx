'use client'

import { useEffect, useState } from 'react'
import { BellRing, BellOff } from 'lucide-react'
import {
  pushPublicKey,
  removePushSubscription,
  savePushSubscription,
} from '../../lib/client-app/store'
import { pushState, subscribePush, unsubscribePush, type PushState } from '../../lib/web-push'
import { toast } from './toast'

/** "Avisos no navegador": confirmations, changes and cancellations even with the tab closed. */
export function PushCard() {
  const [state, setState] = useState<PushState | 'loading'>('loading')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void pushState().then(setState)
  }, [])
  if (state === 'loading' || state === 'unsupported') return null

  async function toggle() {
    setBusy(true)
    try {
      if (state === 'on') {
        const endpoint = await unsubscribePush()
        if (endpoint) await removePushSubscription(endpoint)
        setState('off')
        toast.info('Avisos no navegador desligados.')
      } else {
        const key = await pushPublicKey()
        if (!key) throw new Error('unavailable')
        await savePushSubscription(await subscribePush(key))
        setState('on')
        toast.success('Avisos ligados', 'Você vai receber os avisos dos seus horários aqui.')
      }
    } catch (error) {
      const denied = (error as Error).message === 'denied'
      setState(denied ? 'denied' : await pushState())
      toast.error(
        denied ? 'O navegador bloqueou os avisos' : 'Não foi possível ativar agora',
        denied ? 'Libere nas permissões do site.' : 'Tente de novo em instantes.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="ca-push-card">
      <span className="ca-push-icon" aria-hidden>
        {state === 'on' ? <BellRing size={20} /> : <BellOff size={20} />}
      </span>
      <div>
        <strong>Avisos no navegador</strong>
        <p>
          {state === 'on'
            ? 'Ligados neste aparelho: confirmações, remarcações e cancelamentos.'
            : state === 'denied'
              ? 'Bloqueados pelo navegador. Libere em Permissões do site (cadeado ao lado do endereço).'
              : 'Receba confirmações e mudanças dos seus horários mesmo com o site fechado.'}
        </p>
      </div>
      {state !== 'denied' ? (
        <button type="button" disabled={busy} onClick={() => void toggle()}>
          {busy ? '…' : state === 'on' ? 'Desligar' : 'Ativar'}
        </button>
      ) : null}
    </section>
  )
}

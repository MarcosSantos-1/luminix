'use client'

import { Button } from '@heroui/react'
import { BellRing } from 'lucide-react'
import { useEffect, useState } from 'react'
import { pushState, subscribePush, unsubscribePush, type PushState } from '@/lib/web-push'
import type { ClinicApi } from '../settings/clinic-api'

const categories = [
  { id: 'bookings', label: 'Novos agendamentos pelo app/site' },
  { id: 'cancellations', label: 'Cancelamentos e remarcações da cliente' },
  { id: 'presence', label: 'Presença confirmada' },
  { id: 'deposits', label: 'Sinal informado por Pix' },
] as const
type Category = (typeof categories)[number]['id']

const mutedKey = 'luminix:push-muted'

/**
 * "Avisos neste navegador" inside the bell. Only agenda events become a push: stock, finance and
 * settings never do (they stay in the activity center).
 */
export function PushSettings({ api }: { api: ClinicApi }) {
  const [state, setState] = useState<PushState | 'loading'>('loading')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [muted, setMuted] = useState<Category[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(mutedKey) ?? '[]') as Category[]
    } catch {
      return []
    }
  })
  useEffect(() => {
    void pushState().then(setState)
  }, [])
  if (state === 'loading' || state === 'unsupported') return null

  async function register(next: Category[]) {
    const { publicKey } = await api.get<{ publicKey: string | null }>('push/config')
    if (!publicKey) throw new Error('unavailable')
    await api.put('push/subscription', { ...(await subscribePush(publicKey)), muted: next })
  }

  async function toggle() {
    setBusy(true)
    setMessage('')
    try {
      if (state === 'on') {
        const endpoint = await unsubscribePush()
        if (endpoint) await api.post('push/unsubscribe', { endpoint })
        setState('off')
      } else {
        await register(muted)
        setState('on')
        setMessage('Ligado. Os avisos chegam mesmo com o Luminix fechado.')
      }
    } catch (error) {
      const denied = (error as Error).message === 'denied'
      setState(denied ? 'denied' : await pushState())
      setMessage(
        denied
          ? 'O navegador bloqueou. Libere em Permissões do site (cadeado ao lado do endereço).'
          : 'Não foi possível ativar agora. Tente de novo.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function flip(id: Category) {
    const next = muted.includes(id) ? muted.filter((item) => item !== id) : [...muted, id]
    setMuted(next)
    try {
      localStorage.setItem(mutedKey, JSON.stringify(next))
    } catch {
      // Private mode: the choice lasts for this page only.
    }
    if (state === 'on') await register(next).catch(() => setMessage('Não foi possível salvar.'))
  }

  return (
    <section className="ws-push" aria-label="Avisos neste navegador">
      <div className="ws-push-head">
        <BellRing size={16} aria-hidden />
        <div>
          <strong>Avisos neste navegador</strong>
          <small>
            {state === 'on'
              ? 'Ligados'
              : state === 'denied'
                ? 'Bloqueados pelo navegador'
                : 'Receba os eventos da agenda como notificação'}
          </small>
        </div>
        {state !== 'denied' ? (
          <Button
            size="sm"
            variant={state === 'on' ? 'ghost' : 'primary'}
            isDisabled={busy}
            onPress={() => void toggle()}
          >
            {busy ? '…' : state === 'on' ? 'Desligar' : 'Ativar'}
          </Button>
        ) : null}
      </div>
      {state === 'on' ? (
        <ul className="ws-push-list">
          {categories.map((item) => (
            <li key={item.id}>
              <label>
                <input
                  type="checkbox"
                  checked={!muted.includes(item.id)}
                  onChange={() => void flip(item.id)}
                />
                {item.label}
              </label>
            </li>
          ))}
          <li className="ws-push-note">Estoque, financeiro e ajustes nunca viram notificação.</li>
        </ul>
      ) : null}
      {message ? <p className="ws-push-msg">{message}</p> : null}
    </section>
  )
}

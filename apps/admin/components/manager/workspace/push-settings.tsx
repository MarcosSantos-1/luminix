'use client'

import { Button } from '@heroui/react'
import { BellOff, BellRing, Check, Settings } from 'lucide-react'
import { useEffect, useState } from 'react'
import { pushState, subscribePush, unsubscribePush, type PushState } from '@/lib/web-push'
import { QuickModal } from '../quick-modal'
import { showToast } from '@/components/ui/toast-notice'
import { notifyFirstSteps } from '@/lib/first-steps'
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
export function PushSettings({
  api,
  hideWhenOn = false,
  className,
}: {
  api: ClinicApi
  /** In the bell: once on, the card leaves (it lives in Configurações → Personalização). */
  hideWhenOn?: boolean
  className?: string
}) {
  const [state, setState] = useState<PushState | 'loading'>('loading')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [showTypes, setShowTypes] = useState(false)
  const [confirmOff, setConfirmOff] = useState(false)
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
  if (hideWhenOn && state === 'on' && !busy) return null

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
        setShowTypes(false)
        setConfirmOff(false)
        setMessage('Desligado. Você pode ativar de novo quando quiser.')
      } else {
        await register(muted)
        setState('on')
        setMessage('Ligado. Os avisos chegam mesmo com o Luminix fechado.')
        if (hideWhenOn)
          showToast('Avisos ligados! Para mudar depois, vá em Configurações → Personalização.')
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
      notifyFirstSteps()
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
    <section
      className={`ws-push${className ? ` ${className}` : ''}`}
      aria-label="Avisos neste navegador"
    >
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
        {state === 'on' ? (
          <div className="ws-push-actions">
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              className="ws-push-gear"
              aria-label="Escolher quais avisos receber"
              aria-expanded={showTypes}
              aria-controls="ws-push-types"
              onPress={() => setShowTypes((open) => !open)}
            >
              <Settings size={16} />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="ws-push-off"
              isDisabled={busy}
              onPress={() => setConfirmOff(true)}
            >
              <BellOff size={14} aria-hidden /> Desligar
            </Button>
          </div>
        ) : state !== 'denied' ? (
          <Button size="sm" isDisabled={busy} onPress={() => void toggle()}>
            <BellRing size={14} aria-hidden /> {busy ? 'Ativando…' : 'Ativar'}
          </Button>
        ) : null}
      </div>
      {state === 'on' && showTypes ? (
        <ul className="ws-push-list" id="ws-push-types">
          {categories.map((item) => {
            const on = !muted.includes(item.id)
            return (
              <li key={item.id}>
                <label className={on ? 'is-on' : undefined}>
                  <input type="checkbox" checked={on} onChange={() => void flip(item.id)} />
                  <span className="ws-push-check" aria-hidden>
                    {on ? <Check size={12} /> : null}
                  </span>
                  {item.label}
                </label>
              </li>
            )
          })}
          <li className="ws-push-note">Estoque, financeiro e ajustes nunca viram notificação.</li>
        </ul>
      ) : null}
      <QuickModal
        isOpen={confirmOff}
        onOpenChange={(open) => !open && !busy && setConfirmOff(false)}
        title="Desligar avisos neste navegador?"
        subtitle="Novos agendamentos, cancelamentos e confirmações deixam de chegar como notificação aqui. Eles continuam no sino do Luminix."
        footer={
          <>
            <Button variant="ghost" isDisabled={busy} onPress={() => setConfirmOff(false)}>
              Continuar recebendo
            </Button>
            <Button variant="danger" isDisabled={busy} onPress={() => void toggle()}>
              <BellOff size={15} aria-hidden /> {busy ? 'Desligando…' : 'Desligar avisos'}
            </Button>
          </>
        }
      >
        <p className="settings-muted">
          Vale só para este navegador. Outros aparelhos com os avisos ligados continuam recebendo.
        </p>
      </QuickModal>
      {message ? <p className="ws-push-msg">{message}</p> : null}
    </section>
  )
}

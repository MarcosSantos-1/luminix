'use client'

import { Button } from '@heroui/react'
import { Copy, MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { inviteFirstName } from '@/lib/contacts-import'
import { whatsapp } from '../business/format'
import { ClinicApiError, type ClinicApi } from '../settings/clinic-api'

/**
 * Convite da ficha para o app (ADR-050): the team sends, from its own WhatsApp, a link that ties
 * the client's Luminix account to this record. The same link comes back when sent again.
 */
export function InviteClientActions({
  api,
  clientId,
  name,
  phone,
  compact = false,
  copyOnly = false,
}: {
  api: ClinicApi
  clientId: string
  name: string
  phone: string | null
  compact?: boolean
  /** The message already went out on its own; only the link to copy stays. */
  copyOnly?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')

  async function link() {
    const { url } = await api.post<{ url: string }>(`clients/${clientId}/invite`, {})
    return url
  }
  const message = (url: string) =>
    `Oi, ${inviteFirstName(name)}! Agora você pode agendar, remarcar e acompanhar seus horários pelo nosso app. Seu cadastro já está pronto, é só entrar: ${url}`

  async function run(kind: 'whatsapp' | 'copy') {
    if (busy) return
    setBusy(true)
    setStatus('')
    // A window opened before the request, so the browser does not block it as a pop-up.
    const opened = kind === 'whatsapp' ? window.open('', '_blank') : null
    try {
      const url = await link()
      if (kind === 'whatsapp') {
        const target =
          whatsapp(phone, message(url)) ?? `https://wa.me/?text=${encodeURIComponent(message(url))}`
        if (opened) opened.location.href = target
        else window.location.href = target
        setStatus('Convite aberto no WhatsApp.')
      } else {
        await navigator.clipboard.writeText(message(url))
        setStatus('Convite copiado. Cole na conversa com a cliente.')
      }
    } catch (caught) {
      opened?.close()
      setStatus(
        caught instanceof ClinicApiError && caught.body?.error === 'Already linked'
          ? 'Esta cliente já tem conta ligada ao espaço.'
          : 'Não foi possível gerar o convite agora.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={compact ? 'invite-actions is-compact' : 'invite-actions'}>
      {copyOnly ? null : (
        <Button isDisabled={busy} onPress={() => void run('whatsapp')}>
          <MessageCircle size={17} aria-hidden /> Enviar pelo meu WhatsApp
        </Button>
      )}
      <Button variant="ghost" isDisabled={busy} onPress={() => void run('copy')}>
        <Copy size={17} aria-hidden /> Copiar convite
      </Button>
      {status ? (
        <small className="invite-status" role="status">
          {status}
        </small>
      ) : null}
    </div>
  )
}

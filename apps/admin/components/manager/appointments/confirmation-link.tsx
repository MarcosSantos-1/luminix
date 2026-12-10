'use client'

import { Button } from '@heroui/react'
import {
  CalendarClock,
  CalendarX2,
  Check,
  Copy,
  Link2,
  Send,
  MessageCircle,
  UserX,
} from 'lucide-react'
import { useState } from 'react'
import { whatsapp } from '../business/format'
import { ClinicApiError, type ClinicApi } from '../settings/clinic-api'
import { presenceConfirmed, reminderText, type AppointmentView } from './model'

type Issued = { url: string }

const at = (value: string) =>
  new Date(value).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

/** Where the confirmation of this visit stands: sent to the client, and answered or not. */
function confirmationState(item: AppointmentView) {
  const answer = item.link?.answer
  const sent = [
    item.whatsappSent?.confirmationAt
      ? `Confirmação enviada em ${at(item.whatsappSent.confirmationAt)}`
      : null,
    item.whatsappSent?.reminderAt ? `Lembrete em ${at(item.whatsappSent.reminderAt)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const history = sent || 'Nenhuma mensagem enviada ainda.'
  if (answer === 'reschedule')
    return {
      tone: 'wait',
      icon: CalendarClock,
      title: 'Pediu para remarcar',
      hint: 'Chame a cliente para combinar outro horário.',
    }
  if (answer === 'canceled')
    return {
      tone: 'bad',
      icon: CalendarX2,
      title: 'Cancelado pela cliente',
      hint: 'O horário foi liberado na agenda.',
    }
  if (answer === 'not_me')
    return {
      tone: 'bad',
      icon: UserX,
      title: 'Quem recebeu o link disse que não é a cliente',
      hint: 'Confira o celular do cadastro antes de mandar de novo.',
    }
  if (presenceConfirmed(item)) {
    const when = item.link?.answeredAt
    return {
      tone: 'ok',
      icon: Check,
      title: 'Presença confirmada',
      hint: when
        ? `A cliente confirmou em ${at(when)}. ${sent}`
        : 'A própria cliente marcou o horário.',
    }
  }
  if (sent)
    return { tone: 'wait', icon: Send, title: 'Enviado, aguardando resposta', hint: history }
  return { tone: 'idle', icon: Link2, title: 'Confirmação não enviada', hint: history }
}

/**
 * Confirmation of an upcoming visit: what was sent and whether the client answered. A link can
 * still be generated to be copied or sent from the person's own WhatsApp.
 */
export function ConfirmationLink({
  item,
  api,
  today,
  canSend,
}: {
  item: AppointmentView
  api: ClinicApi
  today: string
  canSend: boolean
}) {
  const [issued, setIssued] = useState<Issued | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState(false)
  const state = confirmationState(item)
  // Read once when the sheet opens (no clock reads during render).
  const [upcoming] = useState(() => Date.parse(item.startsAt) > Date.now())
  if (state.tone === 'idle' && (!canSend || !upcoming)) return null

  async function issue() {
    setBusy(true)
    setNote('')
    try {
      setIssued(await api.post<Issued>(`appointments/${item.id}/confirmation-link`, {}))
    } catch (caught) {
      const body = caught instanceof ClinicApiError ? (caught.body as { error?: string }) : null
      setNote(
        body?.error === 'Appointment closed'
          ? 'Este horário já passou ou foi encerrado.'
          : 'Não foi possível criar o link agora.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setNote('Não deu para copiar: selecione o link e copie.')
    }
  }

  const message = issued
    ? `${reminderText(item, today)} Confirme ou remarque por aqui: ${issued.url}`
    : ''
  const wa = issued ? whatsapp(item.phone, message) : null
  const Icon = state.icon

  return (
    <section className={`sh-link is-${state.tone}`} aria-label="Confirmação do atendimento">
      <span className="sh-link-icon" aria-hidden>
        <Icon size={19} />
      </span>
      <div>
        <strong>{state.title}</strong>
        <small>{issued ? 'Mande pelo WhatsApp ou copie o link abaixo.' : state.hint}</small>
        {issued ? (
          <code className="sh-link-url" title={issued.url}>
            {issued.url}
          </code>
        ) : null}
        {note ? <small role="status">{note}</small> : null}
      </div>
      {canSend && upcoming ? (
        <div className="sh-link-actions">
          {issued ? (
            <>
              <Button size="sm" variant="secondary" onPress={() => void copy(issued.url)}>
                {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
                {copied ? 'Copiado' : 'Copiar'}
              </Button>
              {wa ? (
                <a className="sh-link-wa" href={wa} target="_blank" rel="noopener noreferrer">
                  <MessageCircle size={15} aria-hidden /> WhatsApp
                </a>
              ) : null}
            </>
          ) : (
            <Button size="sm" variant="secondary" isDisabled={busy} onPress={() => void issue()}>
              <Link2 size={15} aria-hidden /> Gerar link
            </Button>
          )}
        </div>
      ) : null}
    </section>
  )
}

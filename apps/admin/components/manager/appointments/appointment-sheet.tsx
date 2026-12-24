'use client'

import { Button, Popover, Spinner } from '@heroui/react'
import {
  AlertTriangle,
  CreditCard,
  Gift,
  ArrowLeft,
  BellRing,
  CalendarClock,
  CalendarDays,
  CalendarX2,
  Check,
  ChevronDown,
  CircleDollarSign,
  History,
  Layers,
  LogIn,
  MessageCircle,
  QrCode,
  RotateCcw,
  UserRound,
  UserX,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { showToast } from '@/components/ui/toast-notice'
import type { Answers } from '@luminix/contracts/anamnesis'
import { ClientAvatar } from '../client-photo'
import { AnamnesisAlerts } from '../clients/anamnesis'
import { ConfirmationLink } from './confirmation-link'
import { HomeVisitCard } from './home-visit-card'
import { ReschedulePicker } from './reschedule-picker'
import { CheckboxField, TextAreaField } from '@/components/ui/fields'
import { formatBrPhone } from '@/lib/phone'
import { appointmentStatus, dateBr, money } from '../business/format'
import { whatsapp } from '../business/format'
import { ClinicApiError, type ClinicApi } from '../settings/clinic-api'
import { QuickModal } from '../quick-modal'
import { useRevealWarning } from '../use-reveal-warning'
import { ChargeVisit } from './charge-visit'
import { CompleteVisit, payment } from './complete-visit'
import {
  clock,
  dayLabel,
  awaitingHomeApproval,
  isOpen,
  needsAgreedPrice,
  presenceConfirmed,
  visitBadge,
  serviceTitle,
  localDate,
  warningCopy,
  type AppointmentAccess,
  type AppointmentView,
  type BookingWarning,
} from './model'

type ClientDetail = {
  client: {
    contact_phone: string | null
    contact_email: string | null
    birth_date: string | null
    notes: string | null
  }
  history: { id: string; starts_at: string; status: string; service_name?: string }[]
  /** Present for who can read the record (`client:manage`); null when there is none yet. */
  anamnesis?: { record: { answers?: Answers } | null }
}

function age(birth: string) {
  const [year, month, day] = birth.slice(0, 10).split('-').map(Number)
  const now = new Date()
  const had = now.getMonth() + 1 > month || (now.getMonth() + 1 === month && now.getDate() >= day)
  return now.getFullYear() - year - (had ? 0 : 1)
}

/** Birthday on the visit's day or up to 3 days around it; null otherwise. */
function birthdayNear(birth: string, visit: string, today: string) {
  const [year, month, day] = visit.split('-').map(Number)
  const at = Date.UTC(year, month - 1, day)
  const [, birthMonth, birthDay] = birth.slice(0, 10).split('-').map(Number)
  // The neighbour years cover a visit around New Year.
  const days = [year - 1, year, year + 1]
    .map((each) => Math.round((Date.UTC(each, birthMonth - 1, birthDay) - at) / 86400000))
    .find((diff) => Math.abs(diff) <= 3)
  if (days === undefined) return null
  if (days === 0)
    return visit === today ? 'Hoje é aniversário!' : 'Faz aniversário no dia do atendimento!'
  const when = `${String(birthDay).padStart(2, '0')}/${String(birthMonth).padStart(2, '0')}`
  const count = Math.abs(days) === 1 ? '1 dia' : `${Math.abs(days)} dias`
  return `Aniversário em ${when}, ${count} ${days > 0 ? 'depois' : 'antes'} do atendimento.`
}

/** Big action card (used by the client sheet). */
export function Action({
  icon: Icon,
  title,
  hint,
  tone,
  href,
  disabled,
  onPress,
}: {
  icon: LucideIcon
  title: string
  hint: string
  tone?: 'good' | 'warn' | 'danger' | 'whats'
  href?: string
  disabled?: boolean
  onPress?: () => void
}) {
  const body = (
    <>
      <span className="apt-action-icon">
        <Icon size={22} strokeWidth={1.75} aria-hidden />
      </span>
      <span className="apt-action-copy">
        <strong>{title}</strong>
        <small>{hint}</small>
      </span>
    </>
  )
  const className = `apt-action${tone ? ` is-${tone}` : ''}`
  return href ? (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer">
      {body}
    </a>
  ) : (
    <button type="button" className={className} disabled={disabled} onClick={onPress}>
      {body}
    </button>
  )
}

export function Fact({
  label,
  children,
  tone,
}: {
  label: string
  children: ReactNode
  tone?: string
}) {
  return (
    <div className={`apt-fact${tone ? ` is-${tone}` : ''}`}>
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  )
}

/** Collapsible row of the sheet ("Ver dados do cliente", "Histórico recente"). */
function Fold({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon
  title: ReactNode
  children: ReactNode
}) {
  return (
    <details className="sh-fold">
      <summary>
        <Icon size={19} aria-hidden />
        <span>{title}</span>
        <ChevronDown className="sh-chevron" size={18} aria-hidden />
      </summary>
      <div className="sh-fold-body">{children}</div>
    </details>
  )
}

/**
 * One appointment as a small profile: who, when, how much, and the next step. Details of the
 * client and the history fold away; the rare actions hide behind the WhatsApp button and the
 * cancel step.
 */
export function AppointmentSheet({
  api,
  item,
  access,
  today,
  onClose,
  onChanged,
  onOpenClient,
  initialView,
}: {
  api: ClinicApi
  item: AppointmentView | null
  /** "Registrar pagamento" from a list: opens straight on the payment. */
  initialView?: 'pay'
  access: AppointmentAccess
  /** Clinic "today" as YYYY-MM-DD. */
  today: string
  onClose: () => void
  /** Something was saved; the caller reloads its list and may show the message. */
  onChanged: (message: string) => void
  onOpenClient?: (client: { id: string; name: string }) => void
}) {
  // Keeps the last appointment on screen while the pop-up animates out.
  const [last, setLast] = useState(item)
  if (item && item !== last) setLast(item)
  const { shown, send, sending } = useWhatsApp(api, last, Boolean(item), onChanged)
  const status = shown ? (appointmentStatus[shown.status] ?? appointmentStatus.confirmed) : null
  return (
    <QuickModal
      isOpen={Boolean(item)}
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      className="apt-sheet sh"
      title={
        shown && status ? (
          <span className="sh-head">
            <ClientAvatar
              name={shown.client}
              photoUrl={shown.photoUrl}
              largeUrl={shown.photoLargeUrl}
              account={shown.accountPhoto ? { api, clientId: shown.clientId } : null}
              size="lg"
              viewable
            />
            {onOpenClient && access.openClients ? (
              <button
                type="button"
                className="sh-who sh-client-link"
                onClick={() => {
                  onClose()
                  onOpenClient({ id: shown.clientId, name: shown.client })
                }}
              >
                {shown.client}
              </button>
            ) : (
              <span className="sh-who">{shown.client}</span>
            )}
            <span className={`sh-status is-${visitBadge(shown).key}`}>
              {visitBadge(shown).key === 'here' ? (
                <LogIn size={15} aria-hidden />
              ) : visitBadge(shown).tone !== 'pending' && visitBadge(shown).tone !== 'bad' ? (
                <Check size={15} aria-hidden />
              ) : null}
              {visitBadge(shown).label}
            </span>
            <WhatsAppMenu item={shown} sending={sending} onSend={send} />
          </span>
        ) : (
          'Atendimento'
        )
      }
    >
      {shown ? (
        <SheetBody
          key={shown.id}
          api={api}
          item={shown}
          access={access}
          today={today}
          onClose={onClose}
          onChanged={onChanged}
          onOpenClient={onOpenClient}
          initialView={initialView}
        />
      ) : null}
    </QuickModal>
  )
}

type SendKind = 'confirm' | 'reminder'

const sendProblem: Record<string, string> = {
  already_claimed: 'Essa mensagem acabou de ser enviada.',
  no_phone: 'A cliente está sem WhatsApp no cadastro.',
  closed: 'Este horário já passou ou foi encerrado.',
  template_unavailable: 'Esse modelo de mensagem ainda está em análise na Meta.',
  unavailable: 'O envio automático não está disponível para esta cliente. Use "Abrir conversa".',
}

/**
 * Keeps the open appointment up to date: sends the WhatsApp messages and, while the client has
 * not confirmed, looks again every few seconds so her SIM turns the dot green on screen.
 */
function useWhatsApp(
  api: ClinicApi,
  base: AppointmentView | null,
  isOpened: boolean,
  onChanged: (message: string) => void,
) {
  const [fresh, setFresh] = useState<{ id: string; patch: Partial<AppointmentView> } | null>(null)
  const [sending, setSending] = useState(false)
  const shown = base && fresh?.id === base.id ? { ...base, ...fresh.patch } : base
  const waiting = Boolean(isOpened && shown && isOpen(shown.status) && !presenceConfirmed(shown))
  const notify = useRef(onChanged)
  useEffect(() => {
    notify.current = onChanged
  })

  const id = base?.id
  const startsAt = base?.startsAt
  useEffect(() => {
    if (!waiting || !id || !startsAt) return
    const at = Date.parse(startsAt)
    let active = true
    const look = () =>
      void api
        .get<{ appointments: Record<string, string | null>[] }>('agenda', {
          from: new Date(at - 3600000).toISOString(),
          to: new Date(at + 3600000).toISOString(),
        })
        .then((data) => {
          const row = data.appointments.find((entry) => entry.id === id)
          if (!active || !row) return
          const link =
            row.link_answer || row.link_opened_at
              ? {
                  answer: row.link_answer as 'confirmed' | 'reschedule' | null,
                  answeredAt: row.link_answered_at,
                  openedAt: row.link_opened_at,
                }
              : null
          setFresh({
            id,
            patch: {
              status: String(row.status),
              awaitingConfirmation: Boolean(row.awaiting_confirmation),
              awaitingApproval: Boolean(row.awaiting_approval),
              link,
              whatsappSent: {
                confirmationAt: row.whatsapp_confirmation_sent_at,
                reminderAt: row.whatsapp_reminder_sent_at,
              },
            },
          })
          if (link?.answer === 'confirmed') notify.current(`${row.client_name} confirmou presença.`)
        })
        .catch(() => undefined)
    const timer = setInterval(look, 10000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [api, waiting, id, startsAt])

  async function send(kind: SendKind) {
    if (!shown) return
    setSending(true)
    try {
      const { status } = await api.post<{ status: string }>(`appointments/${shown.id}/whatsapp`, {
        kind,
      })
      if (status !== 'accepted')
        return showToast(sendProblem[status] ?? 'Não foi possível enviar agora.', 'error')
      const sent = shown.whatsappSent ?? { confirmationAt: null, reminderAt: null }
      const now = new Date().toISOString()
      setFresh({
        id: shown.id,
        patch: {
          ...(fresh?.id === shown.id ? fresh.patch : {}),
          whatsappSent:
            kind === 'confirm' ? { ...sent, confirmationAt: now } : { ...sent, reminderAt: now },
        },
      })
      onChanged(
        `${kind === 'confirm' ? 'Pedido de confirmação' : 'Lembrete'} enviado para ${shown.client}.`,
      )
    } catch {
      showToast('Não foi possível enviar agora.', 'error')
    } finally {
      setSending(false)
    }
  }

  return { shown, send, sending }
}

/**
 * Confirmation and reminder by WhatsApp, sent by the space's channel. The dot shows where it
 * stands: green when the client confirmed, amber while it waits.
 */
function WhatsAppMenu({
  item,
  sending,
  onSend,
}: {
  item: AppointmentView
  sending: boolean
  onSend: (kind: SendKind) => void
}) {
  const [menu, setMenu] = useState(false)
  const phone = item.phone
  if (!phone || !isOpen(item.status)) return null
  // Green only when the client herself confirmed (own booking, SIM or the link), never by default.
  const confirmed = presenceConfirmed(item)
  const send = (kind: SendKind) => {
    setMenu(false)
    onSend(kind)
  }
  return (
    <Popover isOpen={menu} onOpenChange={setMenu}>
      <Button
        isIconOnly
        variant="ghost"
        className="sh-whats"
        isDisabled={sending}
        aria-label={confirmed ? 'WhatsApp: presença confirmada' : 'WhatsApp: confirmação pendente'}
      >
        <MessageCircle size={21} aria-hidden />
        <i className={confirmed ? 'is-ok' : 'is-wait'} aria-hidden />
      </Button>
      <Popover.Content className="filter-popover sh-whats-menu" placement="bottom end">
        <Popover.Dialog aria-label="WhatsApp">
          <p className="sh-whats-state">
            {confirmed ? (
              <>
                <Check size={15} aria-hidden /> Presença confirmada
              </>
            ) : (
              <>
                <BellRing size={15} aria-hidden /> Aguardando confirmação
              </>
            )}
          </p>
          <button type="button" className="filter-option" onClick={() => send('confirm')}>
            <MessageCircle size={17} aria-hidden />
            <span>{confirmed ? 'Pedir confirmação de novo' : 'Pedir confirmação'}</span>
          </button>
          <button type="button" className="filter-option" onClick={() => send('reminder')}>
            <BellRing size={17} aria-hidden />
            <span>Enviar lembrete</span>
          </button>
          <a
            className="filter-option"
            href={whatsapp(phone, '') ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
          >
            <UserRound size={17} aria-hidden />
            <span>Abrir conversa</span>
          </a>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  )
}

function SheetBody({
  api,
  item,
  access,
  today,
  onClose,
  onChanged,
  onOpenClient,
  initialView,
}: {
  api: ClinicApi
  item: AppointmentView
  access: AppointmentAccess
  today: string
  onClose: () => void
  onChanged: (message: string) => void
  onOpenClient?: (client: { id: string; name: string }) => void
  initialView?: 'pay'
}) {
  const [view, setView] = useState<
    'main' | 'move' | 'cancel' | 'noshow' | 'pay' | 'checkin' | 'complete'
  >(initialView ?? 'main')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [detail, setDetail] = useState<ClientDetail | null>(null)
  // Nothing chosen: a new day and time are always picked from the calendar.
  const [move, setMove] = useState({ date: '', time: '' })
  const [warnings, setWarnings] = useState<BookingWarning[]>([])
  const { attach: showMoveWarning, ready: moveWarningSeen } = useRevealWarning(
    warnings.length ? warnings : null,
  )
  // A package asked for in the app is sold when the visit is completed (it becomes session 1).
  const [sold, setSold] = useState<AppointmentView['package']>(null)
  const visit: AppointmentView = sold
    ? { ...item, package: sold, priceCents: 0, requestedPackage: null }
    : item
  const paid = payment(item)
  // "Registrar pagamento" at any time (also before the visit), when there is money to settle.
  const canRegisterPay =
    access.charge &&
    item.status !== 'canceled' &&
    item.status !== 'no_show' &&
    (paid.remaining > 0 || needsAgreedPrice(item))
  const [cancelNote, setCancelNote] = useState('')

  useEffect(() => {
    if (!access.openClients) return
    let active = true
    void api
      .get<ClientDetail>(`clients/${item.clientId}`)
      .then((data) => active && setDetail(data))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [api, access.openClients, item.clientId])

  const open = isOpen(item.status)
  const depositPending = item.deposit?.status === 'awaiting' || item.deposit?.status === 'reported'
  const depositExpired = item.deposit?.status === 'expired'
  const phone = item.phone ?? detail?.client.contact_phone ?? null
  const clientNotes = item.clientNotes ?? detail?.client.notes ?? null
  const birth = detail?.client.birth_date ?? null
  const birthdayText = birth ? birthdayNear(birth, localDate(item.startsAt), today) : null
  const history = (detail?.history ?? []).filter((entry) => entry.id !== item.id)
  const visits = history.filter((entry) => entry.status === 'completed').length
  const attention = [
    ...(clientNotes ? [{ title: 'Ficha', text: clientNotes }] : []),
    ...(item.notes ? [{ title: 'Este atendimento', text: item.notes }] : []),
    ...item.warnings.map((code) => ({ title: 'Aviso', text: warningCopy[code] ?? code })),
  ]
  // Booked by the team: first the check-in, then completing. Booked by the client: complete.
  const needsCheckIn = open && item.bookingSource !== 'client' && !item.checkedInAt
  // A visit of a later day: check-in or completing it now is probably a slip, so ask first.
  const day = localDate(item.startsAt)
  const later = day > today
  const [early, setEarly] = useState<'checkin' | 'complete' | null>(null)
  const checkIn = () =>
    // "A combinar"/"a partir de": the amount is set (and may be paid) on arrival.
    access.charge && needsAgreedPrice(item)
      ? setView('checkin')
      : void run(() => api.put(`appointments/${item.id}/check-in`, {}), `${item.client} chegou.`)

  async function startComplete() {
    if (!item.requestedPackage || item.package || sold) return setView('complete')
    setBusy(true)
    setError('')
    try {
      const result = await api.post<{ package: AppointmentView['package'] }>(
        `appointments/${item.id}/requested-package`,
        {},
      )
      setSold(result.package)
      setView('complete')
    } catch {
      setError('Não foi possível registrar o pacote agora. Tente de novo.')
    } finally {
      setBusy(false)
    }
  }

  async function run(work: () => Promise<unknown>, message: string) {
    setBusy(true)
    setError('')
    try {
      await work()
      onChanged(message)
      onClose()
    } catch (caught) {
      const body =
        caught instanceof ClinicApiError
          ? (caught.body as { warnings?: BookingWarning[]; error?: string })
          : null
      if (caught instanceof ClinicApiError && caught.status === 409 && body?.warnings) {
        setWarnings(body.warnings)
        return
      }
      setError(
        body?.error === 'Equipment busy'
          ? 'O aparelho já está em uso nesse horário. Escolha outro.'
          : body?.error === 'Equipment unavailable'
            ? 'O aparelho não está disponível neste dia. Escolha outra data de locação.'
            : body?.error === 'Outside manager booking window'
              ? 'O atendimento precisa caber entre 2 horas antes da abertura e 4 horas depois do fechamento.'
              : 'Não foi possível salvar. Tente de novo.',
      )
    } finally {
      setBusy(false)
    }
  }

  const [byClient, setByClient] = useState(false)
  const setStatus = (next: string, message: string, note?: string) =>
    run(
      () =>
        api.put(`appointments/${item.id}/status`, {
          status: next,
          ...(note?.trim() ? { note: note.trim() } : {}),
          ...(next === 'canceled' && byClient ? { byClient: true } : {}),
        }),
      message,
    )

  // Home request still waiting: only the place and Aprovar/Recusar (0096).
  const homePending = awaitingHomeApproval(item)
  // A request still waiting (at home or at the space): only Aprovar/Recusar.
  const requestPending = homePending || item.awaitingApproval === true
  const markNoShow = () => void setStatus('no_show', `Falta registrada para ${item.client}.`)
  // What was paid (app or Pix) and what the space's rule keeps.
  const paidAhead = item.money?.via ? item.money : null
  const late = item.money?.late === true
  const moneyNote = (kept: number | undefined) => {
    if (!paidAhead || paidAhead.paidCents == null) return null
    const back = Math.max(0, paidAhead.paidCents - (kept ?? 0))
    const how =
      paidAhead.via === 'app'
        ? 'O estorno sai na hora e não dá para desfazer pelo painel.'
        : 'A devolução é por Pix, feita por você; o painel lembra o valor.'
    if (back === 0) return `Sem estorno: ${money(paidAhead.paidCents)} ficam com o espaço.`
    return kept
      ? `Estorno parcial: ${money(back)} voltam para a cliente e ${money(kept)} ficam com o espaço. ${how}`
      : `Estorno total de ${money(back)} para a cliente. ${how}`
  }

  function submitMove(confirmed: boolean) {
    if (
      !move.date ||
      move.date < today ||
      !move.time ||
      (item.rentalDates && !item.rentalDates.includes(move.date))
    ) {
      setError('Escolha a nova data e o horário.')
      return
    }
    void run(
      () =>
        api.put(`appointments/${item.id}/${item.atHome ? 'home-proposal' : 'reschedule'}`, {
          localStartsAt: `${move.date}T${move.time}`,
          confirmedWarnings: confirmed ? warnings.map((warning) => warning.code) : [],
        }),
      item.atHome
        ? `Sugestão enviada: ${dateBr(move.date)} às ${move.time}. ${item.client} aceita ou recusa no app.`
        : `${item.client} remarcada para ${dateBr(move.date)} às ${move.time}.`,
    )
  }

  const back = (
    <button
      type="button"
      className="apt-back"
      onClick={() => {
        setView('main')
        setError('')
        setWarnings([])
      }}
    >
      <ArrowLeft size={16} aria-hidden /> Voltar
    </button>
  )

  if (view === 'checkin' || view === 'pay')
    return (
      <div className="apt-sheet-body sh-body">
        <ChargeVisit
          api={api}
          item={item}
          intent={view}
          back={back}
          onDone={(message) => {
            onChanged(message)
            onClose()
          }}
        />
      </div>
    )

  if (view === 'complete')
    return (
      <CompleteVisit
        api={api}
        item={visit}
        access={access}
        today={today}
        back={back}
        onDone={(message) => {
          onChanged(message)
          onClose()
        }}
      />
    )

  return (
    <div className="apt-sheet-body sh-body">
      <div className="sh-summary">
        <span className="sh-summary-icon" aria-hidden>
          <CalendarDays size={22} />
        </span>
        <div className="sh-visit">
          <strong className="sh-when">
            {localDate(item.startsAt) === today ? 'Hoje' : dayLabel(item.startsAt)},{' '}
            {clock(item.startsAt)}
            {item.endsAt ? `–${clock(item.endsAt)}` : ''}
          </strong>
          <span>
            <Layers size={15} aria-hidden />
            {serviceTitle(item)}
          </span>
          {item.professional && (
            <span>
              <UserRound size={15} aria-hidden />
              Profissional: {item.professional}
            </span>
          )}
        </div>
        {item.priceCents != null || item.package?.priceCents != null ? (
          <span className="sh-money">
            <strong>{paid.headline}</strong>
            {item.status === 'canceled' && paid.tone !== 'on' ? (
              // Cancelado: não há o que cobrar, o aviso fica riscado.
              <em className="is-void">
                <s>{paid.label}</s>
              </em>
            ) : (
              <em className={`is-${paid.tone}`}>{paid.label}</em>
            )}
            {canRegisterPay && access.manage ? (
              <button type="button" className="sh-pay-link" onClick={() => setView('pay')}>
                Registrar pagamento
              </button>
            ) : null}
          </span>
        ) : null}
      </div>

      {item.previousStartsAt ? (
        <p className="apt-moved">
          <RotateCcw size={15} aria-hidden /> Remarcado — antes era{' '}
          {dayLabel(item.previousStartsAt)} às {clock(item.previousStartsAt)}.
        </p>
      ) : null}
      {item.status === 'canceled' && item.statusNote ? (
        <p className="apt-moved">
          <CalendarX2 size={15} aria-hidden /> Cancelado: {item.statusNote}
        </p>
      ) : null}
      {item.atHome ? (
        <HomeVisitCard
          api={api}
          item={item}
          pending={homePending}
          busy={busy}
          onApprove={
            view === 'main' && access.manage
              ? () => void setStatus('confirmed', `Atendimento em casa de ${item.client} aprovado.`)
              : undefined
          }
          onDecline={view === 'main' && access.manage ? () => setView('cancel') : undefined}
          onPropose={view === 'main' && access.manage ? () => setView('move') : undefined}
        />
      ) : null}
      {item.awaitingApproval && view === 'main' && access.manage ? (
        <div className="sh-home-decide">
          <p>{item.client} pediu este horário. Você confirma?</p>
          <div>
            <Button
              size="sm"
              isDisabled={busy}
              onPress={() => void setStatus('confirmed', `Horário de ${item.client} aprovado.`)}
            >
              <Check size={16} aria-hidden /> Aprovar
            </Button>
            <Button size="sm" variant="secondary" onPress={() => setView('move')}>
              <CalendarClock size={16} aria-hidden /> Outro horário
            </Button>
            <Button size="sm" variant="secondary" onPress={() => setView('cancel')}>
              <X size={16} aria-hidden /> Recusar
            </Button>
          </div>
        </div>
      ) : null}
      {birthdayText ? (
        <p className="sh-attention sh-birthday">
          <span aria-hidden>🎂</span>
          <span>{birthdayText}</span>
        </p>
      ) : null}
      {attention.length ? (
        <p className="sh-attention">
          <AlertTriangle size={16} aria-hidden />
          <span>{attention.map((entry) => entry.text).join(' · ')}</span>
        </p>
      ) : null}
      {detail?.anamnesis?.record?.answers ? (
        <AnamnesisAlerts answers={detail.anamnesis.record.answers} compact />
      ) : null}

      <div className="sh-folds">
        <Fold icon={UserRound} title="Ver dados do cliente">
          <dl className="apt-client">
            <div>
              <dt>WhatsApp</dt>
              <dd>{phone ? formatBrPhone(phone) : 'Não informado'}</dd>
            </div>
            {birth ? (
              <div>
                <dt>Nascimento</dt>
                <dd>
                  {dateBr(birth)} · {age(birth)} anos
                </dd>
              </div>
            ) : null}
            {detail?.client.contact_email ? (
              <div>
                <dt>E-mail</dt>
                <dd>{detail.client.contact_email}</dd>
              </div>
            ) : null}
          </dl>
          {attention.map((entry, index) => (
            <p key={index} className="sh-note">
              <strong>{entry.title}:</strong> {entry.text}
            </p>
          ))}
          {onOpenClient && access.openClients ? (
            <Button
              variant="secondary"
              size="sm"
              onPress={() => {
                onClose()
                onOpenClient({ id: item.clientId, name: item.client })
              }}
            >
              <UserRound size={15} aria-hidden /> Abrir ficha completa e anamnese
            </Button>
          ) : null}
        </Fold>
        {access.openClients ? (
          <Fold
            icon={History}
            title={
              <>
                Histórico recente
                {detail ? (
                  <small>
                    {' '}
                    · {visits} {visits === 1 ? 'atendimento' : 'atendimentos'}
                  </small>
                ) : null}
              </>
            }
          >
            {!detail ? (
              <Spinner size="sm" aria-label="Carregando" />
            ) : history.length ? (
              <ul className="cli-history">
                {history.slice(0, 5).map((entry) => (
                  <li key={entry.id}>
                    <div>
                      <span>{entry.service_name ?? 'Atendimento'}</span>
                      <small>{dateBr(entry.starts_at.slice(0, 10))}</small>
                    </div>
                    <span className={`sh-mini is-${entry.status}`}>
                      {appointmentStatus[entry.status]?.label ?? entry.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="apt-hint">Primeira vez aqui.</p>
            )}
          </Fold>
        ) : null}
      </div>

      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : null}

      {view === 'main' && item.deposit && item.deposit.status !== 'confirmed' ? (
        <section className={`sh-deposit is-${item.deposit.status}`} aria-label="Sinal por Pix">
          <span className="sh-deposit-icon" aria-hidden>
            <QrCode size={20} />
          </span>
          <div>
            <strong>
              {item.deposit.status === 'expired'
                ? 'Sinal não confirmado. Horário liberado.'
                : item.deposit.status === 'reported'
                  ? `A cliente disse que pagou o sinal de ${money(item.deposit.cents)}`
                  : `Aguardando sinal de ${money(item.deposit.cents)} por Pix`}
            </strong>
            <small>
              {item.deposit.status === 'expired'
                ? 'Se o Pix chegar depois, combine com a cliente e agende de novo.'
                : 'Confira no extrato. O horário fica reservado até você confirmar ou cancelar.'}
            </small>
          </div>
          {depositPending && access.manage && open ? (
            <Button
              size="sm"
              isDisabled={busy}
              onPress={() =>
                void run(
                  () => api.post(`appointments/${item.id}/deposit/confirm`, {}),
                  `Sinal de ${item.client} confirmado.`,
                )
              }
            >
              <Check size={16} aria-hidden /> Confirmar sinal recebido
            </Button>
          ) : null}
        </section>
      ) : null}

      {view === 'main' && item.depositReturn ? (
        <section className="sh-deposit" aria-label="Devolução do sinal">
          <span className="sh-deposit-icon" aria-hidden>
            <QrCode size={20} />
          </span>
          <div>
            <strong>
              {item.depositReturn.returned
                ? `Sinal de ${money(item.depositReturn.cents)} devolvido`
                : `Devolva ${money(item.depositReturn.cents)} do sinal por Pix`}
            </strong>
            <small>
              {item.depositReturn.returned
                ? 'Saída lançada no Financeiro.'
                : 'Pela sua regra, este valor volta para a cliente. Faça o Pix e marque aqui.'}
            </small>
          </div>
          {!item.depositReturn.returned && access.manage ? (
            <Button
              size="sm"
              isDisabled={busy}
              onPress={() =>
                void run(
                  () => api.post(`appointments/${item.id}/deposit/returned`, {}),
                  `Devolução para ${item.client} registrada.`,
                )
              }
            >
              <Check size={16} aria-hidden /> Já devolvi
            </Button>
          ) : null}
        </section>
      ) : null}

      {view === 'main' && item.requestedPackage && !item.package ? (
        <section className="sh-deposit" aria-label="Pacote pedido">
          <span className="sh-deposit-icon" aria-hidden>
            <Gift size={20} />
          </span>
          <div>
            <strong>
              Primeira sessão do pacote {item.requestedPackage.name} (1/
              {item.requestedPackage.sessions})
            </strong>
            <small>
              {item.requestedPackage.priceCents != null
                ? `${money(item.requestedPackage.priceCents)} em ${item.requestedPackage.sessions} sessões. `
                : ''}
              A cliente pediu pelo app e acerta no espaço. Ao concluir, o pacote é registrado e você
              escolhe como ela pagou: à vista, parcelado ou a cada sessão.
            </small>
          </div>
        </section>
      ) : null}

      {view === 'main' &&
      item.deposit?.status === 'confirmed' &&
      !item.paid &&
      item.status !== 'canceled' &&
      item.onlinePayment?.status !== 'refunded' ? (
        <section className="sh-deposit is-paid" aria-label="Sinal pago">
          <span className="sh-deposit-icon" aria-hidden>
            <Check size={20} />
          </span>
          <div>
            <strong>
              Sinal de {money(item.deposit.cents)} pago
              {item.onlinePayment?.kind === 'deposit' ? ' pelo app' : ''}
            </strong>
            <small>
              {item.priceCents != null && item.paidCents != null
                ? `Falta receber ${money(Math.max(0, item.priceCents - item.paidCents))} no atendimento.`
                : 'O restante é pago no atendimento.'}
            </small>
          </div>
        </section>
      ) : null}

      {view === 'main' &&
      item.onlinePayment &&
      item.onlinePayment.status !== 'awaiting' &&
      item.onlinePayment.status !== 'expired' ? (
        <section
          className={`sh-online is-${item.onlinePayment.refundStatus ?? item.onlinePayment.status}`}
          aria-label="Pagamento pelo app"
        >
          <CreditCard size={18} aria-hidden />
          <div>
            <strong>
              {item.onlinePayment.status === 'refunded' ||
              item.onlinePayment.refundStatus === 'refunded'
                ? 'Pagamento pelo app estornado'
                : item.onlinePayment.refundStatus === 'failed'
                  ? 'O estorno falhou'
                  : item.onlinePayment.refundStatus === 'pending'
                    ? 'Estorno em andamento'
                    : item.onlinePayment.refundStatus === 'retained' ||
                        item.onlinePayment.refundStatus === 'partial' ||
                        item.onlinePayment.status === 'partially_refunded'
                      ? 'Sinal ficou com o espaço'
                      : item.onlinePayment.kind === 'deposit'
                        ? 'Sinal pago pelo app'
                        : item.onlinePayment.kind === 'package'
                          ? 'Pacote pago pelo app'
                          : 'Pago pelo app'}
            </strong>
            {/* O que acontece com o dinheiro só aparece depois de cancelar ou faltar. */}
            {item.status === 'canceled' ||
            item.status === 'no_show' ||
            item.onlinePayment.refundStatus ||
            item.onlinePayment.status === 'refunded' ||
            item.onlinePayment.status === 'partially_refunded' ? (
              <small>
                {item.onlinePayment.status === 'refunded' ||
                item.onlinePayment.refundStatus === 'refunded'
                  ? 'O valor voltou para a cliente. A taxa da Stripe fica com o espaço.'
                  : item.onlinePayment.refundStatus === 'failed'
                    ? 'O dinheiro ainda não voltou. Tente de novo; se continuar, use o painel da Stripe.'
                    : item.onlinePayment.refundStatus === 'retained'
                      ? 'Pela regra de devolução, o valor ficou com o espaço.'
                      : item.onlinePayment.refundStatus === 'partial' ||
                          item.onlinePayment.status === 'partially_refunded'
                        ? 'A regra de devolução ficou com o sinal. O que passou dele voltou.'
                        : 'A devolução segue a regra do espaço.'}
              </small>
            ) : null}
          </div>
          {/* A devolução é automática; o botão só repete uma que a Stripe recusou. */}
          {access.charge && item.onlinePayment.refundStatus === 'failed' ? (
            <Button
              size="sm"
              variant="secondary"
              isDisabled={busy}
              onPress={() =>
                void run(
                  () => api.post(`appointments/${item.id}/refund`, {}),
                  `Devolução para ${item.client} enviada à Stripe.`,
                )
              }
            >
              Tentar de novo
            </Button>
          ) : null}
        </section>
      ) : null}

      {view === 'main' && !requestPending && (open || item.link) ? (
        <ConfirmationLink item={item} api={api} today={today} canSend={access.manage && open} />
      ) : null}

      {view === 'main' && access.manage && !requestPending && !depositPending && !depositExpired ? (
        <section className="sh-actions" aria-label="Ações do atendimento">
          {open ? (
            <>
              {needsCheckIn ? (
                <Button
                  className="sh-primary"
                  isDisabled={busy}
                  onPress={() => (later ? setEarly('checkin') : checkIn())}
                >
                  <Check size={20} aria-hidden /> Confirmar check-in
                </Button>
              ) : (
                <Button
                  className="sh-primary"
                  isDisabled={busy}
                  onPress={() => (later ? setEarly('complete') : void startComplete())}
                >
                  <Check size={20} aria-hidden /> Concluir atendimento
                </Button>
              )}
              <div className="sh-row">
                <Button className="sh-move" variant="secondary" onPress={() => setView('move')}>
                  <CalendarClock size={18} aria-hidden />{' '}
                  {item.atHome ? 'Sugerir outro horário' : 'Remarcar'}
                </Button>
                <Button
                  className="sh-miss"
                  variant="secondary"
                  isDisabled={busy}
                  onPress={() => setView('noshow')}
                >
                  <UserX size={18} aria-hidden /> Não veio
                </Button>
                <Button className="sh-cancel" variant="secondary" onPress={() => setView('cancel')}>
                  <CalendarX2 size={18} aria-hidden /> Cancelar
                </Button>
              </div>
              {needsCheckIn ? (
                <p className="sh-next">
                  <Layers size={18} aria-hidden />
                  <span>
                    <strong>Depois do check-in: concluir atendimento</strong>
                    <small>Registrar pagamento, produtos usados e fotos</small>
                  </span>
                </p>
              ) : null}
            </>
          ) : (
            <div className="sh-row is-closed">
              {!canRegisterPay ? null : (
                <Button onPress={() => setView('pay')}>
                  <CircleDollarSign size={18} aria-hidden /> Registrar pagamento
                </Button>
              )}
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() =>
                  void setStatus('confirmed', `Atendimento de ${item.client} reaberto.`)
                }
              >
                <RotateCcw size={18} aria-hidden /> Reabrir atendimento
              </Button>
            </div>
          )}
        </section>
      ) : null}

      {view === 'move' ? (
        <section className="apt-step">
          {back}
          <h3>{item.atHome ? 'Sugerir outro horário' : 'Para quando?'}</h3>
          {item.atHome ? (
            <p>
              {item.client} recebe a sugestão no app e aceita ou recusa. Se aceitar, o atendimento
              passa para o novo horário já aprovado; se recusar, continua como está.
            </p>
          ) : null}
          <ReschedulePicker
            api={api}
            item={item}
            today={today}
            value={move}
            onChange={(next) => {
              setMove(next)
              setWarnings([])
              setError('')
            }}
          />
          {warnings.length ? (
            <div ref={showMoveWarning} className="manager-warning-box" role="alert">
              <div>
                <AlertTriangle size={20} />
                <strong>Confira antes de remarcar</strong>
              </div>
              {warnings.map((warning) => (
                <p key={warning.code}>
                  <strong>{warning.title}.</strong> {warning.detail}
                </p>
              ))}
            </div>
          ) : null}
          <div className="apt-step-foot">
            <Button
              isDisabled={busy || !moveWarningSeen || !move.date || !move.time}
              onPress={() => submitMove(warnings.length > 0)}
            >
              {busy
                ? 'Salvando…'
                : item.atHome
                  ? warnings.length
                    ? 'Sugerir mesmo assim'
                    : 'Enviar sugestão'
                  : warnings.length
                    ? 'Remarcar mesmo assim'
                    : 'Remarcar'}
            </Button>
          </div>
        </section>
      ) : null}

      {view === 'noshow' ? (
        <section className="apt-step">
          {back}
          <h3>{item.client} não veio?</h3>
          <p>
            O atendimento fica como falta no histórico. Se a cliente tem e-mail no cadastro, ela é
            avisada.
          </p>
          {paidAhead ? (
            <div className="manager-warning-box" role="alert">
              <div>
                <AlertTriangle size={20} />
                <strong>Atenção ao dinheiro</strong>
              </div>
              <p>{moneyNote(paidAhead.noShowKeptCents) ?? 'Vale a sua regra de devolução.'}</p>
            </div>
          ) : null}
          <div className="apt-step-foot">
            <Button className="sh-move" variant="secondary" onPress={() => setView('main')}>
              Voltar
            </Button>
            <Button
              className="sh-cancel"
              variant="secondary"
              isDisabled={busy}
              onPress={markNoShow}
            >
              <UserX size={16} aria-hidden /> {busy ? 'Salvando…' : 'Confirmar falta'}
            </Button>
          </div>
        </section>
      ) : null}

      {view === 'cancel' ? (
        <section className="apt-step">
          {back}
          <h3>
            {homePending
              ? 'Recusar o pedido em domicílio?'
              : requestPending
                ? 'Recusar o pedido?'
                : 'Cancelar este atendimento?'}
          </h3>
          {requestPending ? (
            <p>
              O horário de {clock(item.startsAt)} fica livre e a cliente recebe o aviso com o seu
              recado. Se puder em outro horário, diga no recado.
            </p>
          ) : (
            <p>
              O horário de {clock(item.startsAt)} fica livre e o atendimento continua no histórico
              como cancelado. Se a cliente só não apareceu, use “Não veio”; se quer outro dia, use
              “Remarcar”.
            </p>
          )}
          <TextAreaField
            label="Motivo"
            description="A cliente vê este recado no app e no aviso do cancelamento."
            isRequired
            rows={2}
            maxLength={300}
            placeholder="Ex.: imprevisto na agenda, podemos remarcar para outro dia"
            value={cancelNote}
            onChange={setCancelNote}
          />
          {late || paidAhead ? (
            <CheckboxField
              label="Foi a cliente que pediu para cancelar"
              description={
                late
                  ? 'O prazo combinado já passou: vale a sua regra de retenção.'
                  : 'Ainda dentro do prazo: o que foi pago volta inteiro.'
              }
              isSelected={byClient}
              onChange={setByClient}
            />
          ) : null}
          {late || paidAhead ? (
            <div className="manager-warning-box" role="alert">
              <div>
                <AlertTriangle size={20} />
                <strong>
                  {late ? 'Cancelamento fora do prazo combinado' : 'Há valor já pago'}
                </strong>
              </div>
              <p>
                {moneyNote(byClient && late ? paidAhead?.lateKeptCents : 0) ??
                  (paidAhead ? 'Vale a sua regra de devolução.' : 'Nada foi pago antes.')}{' '}
                A cliente recebe o aviso por e-mail.
              </p>
            </div>
          ) : null}
          <div className="apt-step-foot">
            <Button className="sh-move" variant="secondary" onPress={() => setView('move')}>
              <CalendarClock size={16} aria-hidden />{' '}
              {item.atHome ? 'Sugerir outro horário' : 'Remarcar'}
            </Button>
            <Button
              className="sh-cancel"
              variant="secondary"
              isDisabled={busy || !cancelNote.trim()}
              onPress={() =>
                void setStatus(
                  'canceled',
                  homePending
                    ? `Pedido em domicílio de ${item.client} recusado.`
                    : requestPending
                      ? `Pedido de ${item.client} recusado.`
                      : `Atendimento de ${item.client} cancelado.`,
                  cancelNote,
                )
              }
            >
              {busy ? 'Cancelando…' : 'Cancelar atendimento'}
            </Button>
          </div>
        </section>
      ) : null}
      <QuickModal
        isOpen={early !== null}
        onOpenChange={(open) => {
          if (!open) setEarly(null)
        }}
        size="md"
        badge={
          <>
            <CalendarClock size={14} aria-hidden /> Não é de hoje
          </>
        }
        title={`Este atendimento é de ${dateBr(day)}`}
        subtitle={
          early === 'checkin'
            ? `Confirmar o check-in agora registra que ${item.client} chegou hoje, antes do dia marcado. Deseja continuar?`
            : `Concluir agora encerra o atendimento de ${item.client} antes do dia marcado. Deseja continuar?`
        }
        footer={
          <>
            <Button variant="secondary" onPress={() => setEarly(null)}>
              Voltar
            </Button>
            <Button
              isDisabled={busy}
              onPress={() => {
                const action = early
                setEarly(null)
                if (action === 'checkin') checkIn()
                else void startComplete()
              }}
            >
              {early === 'checkin' ? 'Confirmar check-in' : 'Continuar e concluir'}
            </Button>
          </>
        }
      >
        <p className="apt-hint">
          {clock(item.startsAt)} · {serviceTitle(item)}
          {item.professional ? ` · ${item.professional}` : ''}
        </p>
      </QuickModal>
    </div>
  )
}

export { ClientAvatar }

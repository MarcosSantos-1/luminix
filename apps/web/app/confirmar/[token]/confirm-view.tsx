'use client'

import {
  CalendarCheck2,
  CalendarClock,
  CalendarPlus,
  CalendarX2,
  Check,
  ChevronRight,
  ExternalLink,
  Flower2,
  Info,
  Clock3,
  MapPin,
  ShieldAlert,
  Smartphone,
  UserRound,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { expiresAt, type Level } from '@luminix/contracts/anamnesis'
import { clinicTheme } from '../../../lib/public-clinic'
import { claimVisit, useClient } from '../../../lib/client-app/store'

type Answer = 'confirmed' | 'reschedule' | 'not_me' | 'canceled'

type Clinic = {
  name: string
  slug: string | null
  theme: string | null
  logoUrl: string | null
  address: string | null
}

type Terms = {
  canCancel: boolean
  late: boolean
  canReschedule: boolean
  via: 'app' | 'pix' | null
  paidCents: number
  lateKeptCents: number
}

type Link = {
  terms: Terms | null
  answer: Answer | null
  clinic: Clinic
  appointment: {
    firstName: string
    service: string
    professional: string | null
    startsAt: string
    endsAt: string
    status: string
    cancelUntil: string | null
    awaitingDeposit: boolean
  } | null
  anamnesis: {
    requiredLevel: number
    record: { level: number; answeredAt: string } | null
  } | null
}

type State =
  { kind: 'loading' } | { kind: 'missing' } | { kind: 'error' } | { kind: 'ready'; link: Link }

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'https://luminix-api.fly.dev').replace(
  /\/$/,
  '',
)
const zone = 'America/Sao_Paulo'

const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: zone,
  })
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: zone })
const weekday = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { weekday: 'short', timeZone: zone }).replace('.', '')
const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: zone })

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((word) => word.length > 2 || /^[A-ZÀ-Ú]/.test(word))
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('') || name.slice(0, 1).toUpperCase()

/** Apple opens the .ics straight into Calendar; elsewhere Google Calendar's own screen works. */
function calendarHref(link: Link, token: string) {
  if (/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent))
    return `${API_URL}/client/appointment-links/${token}/calendar.ics`
  const visit = link.appointment!
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${visit.service} · ${link.clinic.name}`,
    dates: `${stamp(visit.startsAt)}/${stamp(visit.endsAt)}`,
    ...(link.clinic.address ? { location: link.clinic.address } : {}),
  })
  return `https://calendar.google.com/calendar/render?${query}`
}

const brl = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** What cancelling does with the time and the money, said before she confirms. */
function cancelText(terms: Terms | null) {
  if (!terms?.canCancel)
    return 'Este espaço não permite cancelar online. Se você não puder ir, o horário é registrado como falta.'
  if (!terms.via || !terms.paidCents)
    return terms.late
      ? 'O prazo combinado já passou, mas não há valor pago: nada será cobrado.'
      : 'O horário fica livre para outra pessoa. Nada será cobrado.'
  const kept = terms.late ? terms.lateKeptCents : 0
  const back = Math.max(0, terms.paidCents - kept)
  if (!back)
    return `O prazo sem custo já passou. Não há estorno: o espaço fica com os ${brl(terms.paidCents)} pagos.`
  const how =
    terms.via === 'app'
      ? 'No Pix volta na hora; no cartão, em alguns dias.'
      : 'A devolução é feita pelo espaço, por Pix.'
  return kept
    ? `O prazo sem custo já passou. Você recebe ${brl(back)} de volta e o espaço fica com ${brl(kept)}. ${how}`
    : `Você recebe os ${brl(back)} pagos de volta. ${how}`
}

/** Whether the space asks for a health record (levels II–III) this person lacks or let expire. */
function recordPending(anamnesis: Link['anamnesis']) {
  if (!anamnesis || anamnesis.requiredLevel < 2) return false
  const record = anamnesis.record
  if (!record || record.level < anamnesis.requiredLevel) return true
  const level = Math.min(3, Math.max(1, record.level)) as Level
  const end = expiresAt({ level, answeredAt: record.answeredAt })
  return Boolean(end && end.getTime() < Date.now())
}

export function ConfirmView({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [busy, setBusy] = useState<Answer | null>(null)
  const [failure, setFailure] = useState('')
  const [asking, setAsking] = useState<'not_me' | 'canceled' | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${API_URL}/client/appointment-links/${token}`, {
      signal: controller.signal,
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
      .then(async (response) => {
        if (response.status === 404) return setState({ kind: 'missing' })
        if (!response.ok) return setState({ kind: 'error' })
        setState({ kind: 'ready', link: (await response.json()) as Link })
      })
      .catch((error: unknown) => {
        if ((error as Error).name !== 'AbortError') setState({ kind: 'error' })
      })
    return () => controller.abort()
  }, [token])

  async function answer(value: Answer) {
    if (state.kind !== 'ready') return
    setBusy(value)
    setFailure('')
    try {
      const response = await fetch(`${API_URL}/client/appointment-links/${token}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answer: value }),
        referrerPolicy: 'no-referrer',
      })
      if (response.status === 409) {
        const body = (await response.json().catch(() => ({}))) as { error?: string }
        setAsking(null)
        setFailure(
          body.error === 'Cancellation closed'
            ? 'Este espaço não permite cancelar online.'
            : 'Este horário já passou ou foi encerrado.',
        )
        return
      }
      if (response.status === 404) return setState({ kind: 'missing' })
      if (!response.ok) throw new Error('answer failed')
      setAsking(null)
      const visit = state.link.appointment
      setState({
        kind: 'ready',
        link: {
          ...state.link,
          answer: value,
          appointment: visit && {
            ...visit,
            status:
              value === 'canceled'
                ? 'canceled'
                : value === 'confirmed' && !visit.awaitingDeposit
                  ? 'confirmed'
                  : visit.status,
          },
        },
      })
    } catch {
      setFailure('Não foi possível enviar agora. Tente de novo em instantes.')
    } finally {
      setBusy(null)
    }
  }

  const clinic = state.kind === 'ready' ? state.link.clinic : null

  return (
    <main className="confirm" data-theme={clinicTheme(clinic?.theme ?? 'rosa')}>
      <div className="confirm-lights" aria-hidden>
        <i />
        <i />
        <i />
      </div>
      <header className="confirm-hero">
        {clinic ? (
          <>
            <span className="confirm-logo" aria-hidden={!clinic.logoUrl}>
              {clinic.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- remote media, any size
                <img src={clinic.logoUrl} alt={`Logo de ${clinic.name}`} />
              ) : (
                initials(clinic.name)
              )}
            </span>
            <p className="confirm-space">{clinic.name}</p>
          </>
        ) : (
          <span className="confirm-logo is-placeholder" aria-hidden />
        )}
      </header>

      <div className="confirm-card">
        {state.kind === 'loading' ? (
          <div className="confirm-skeleton" role="status" aria-label="Carregando seu horário">
            <i />
            <i />
            <i />
          </div>
        ) : state.kind === 'missing' ? (
          <Message
            icon={<CalendarClock size={26} aria-hidden />}
            title="Este link não vale mais"
            text="O horário já passou, mudou ou existe um link mais novo. Seus horários ficam na área do cliente."
            action={{ href: '/cliente/agenda', label: 'Ver meus horários' }}
          />
        ) : state.kind === 'error' ? (
          <Message
            icon={<ShieldAlert size={26} aria-hidden />}
            title="Não conseguimos abrir agora"
            text="Verifique sua internet e tente de novo em alguns instantes."
          />
        ) : (
          <Ready
            token={token}
            link={state.link}
            busy={busy}
            failure={failure}
            asking={asking}
            onAsk={setAsking}
            onAnswer={(value) => void answer(value)}
          />
        )}
      </div>
      <p className="confirm-footer">Enviado pelo Luminix em nome do espaço</p>
    </main>
  )
}

function Message({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode
  title: string
  text: string
  action?: { href: string; label: string }
}) {
  return (
    <section className="confirm-message">
      <span className="confirm-message-icon">{icon}</span>
      <h1>{title}</h1>
      <p>{text}</p>
      {action ? (
        <a className="confirm-primary" href={action.href}>
          {action.label}
        </a>
      ) : null}
    </section>
  )
}

function Ready({
  token,
  link,
  busy,
  failure,
  asking,
  onAsk,
  onAnswer,
}: {
  token: string
  link: Link
  busy: Answer | null
  failure: string
  asking: 'not_me' | 'canceled' | null
  onAsk: (value: 'not_me' | 'canceled' | null) => void
  onAnswer: (value: Answer) => void
}) {
  // Confirming, moving or canceling asks for her Luminix account; "não sou eu" never does.
  const { ready, account } = useClient()
  const router = useRouter()
  const [moving, setMoving] = useState(false)
  const [moveProblem, setMoveProblem] = useState('')
  const visit = link.appointment
  if (!visit) return null
  const back = `?voltar=${encodeURIComponent(`/confirmar/${token}`)}`
  const canceled = visit.status === 'canceled' || link.answer === 'canceled'
  const open = !canceled && ['scheduled', 'confirmed'].includes(visit.status)
  const confirmed = open && link.answer === 'confirmed'
  const maps = link.clinic.address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(link.clinic.address)}`
    : null

  async function move() {
    setMoving(true)
    setMoveProblem('')
    const result = await claimVisit(token)
    if (result.appointmentId)
      return router.push(`/cliente/agendar?remarcar=${result.appointmentId}`)
    setMoving(false)
    setMoveProblem(
      'Este horário está ligado a outra conta. Entre com a conta em que você recebeu o convite.',
    )
  }

  const status = canceled
    ? { tone: 'bad', icon: CalendarX2, label: 'Horário cancelado' }
    : confirmed
      ? { tone: 'ok', icon: CalendarCheck2, label: 'Presença confirmada' }
      : { tone: 'wait', icon: Clock3, label: 'Aguardando sua confirmação' }
  const StatusIcon = status.icon

  return (
    <>
      <span className={`confirm-seal is-${status.tone}`} aria-hidden>
        {canceled ? (
          <CalendarX2 size={34} />
        ) : confirmed ? (
          <Check size={40} strokeWidth={3.2} />
        ) : (
          <Clock3 size={34} />
        )}
      </span>
      {confirmed ? (
        <span className="confirm-sparks" aria-hidden>
          {Array.from({ length: 10 }, (_, index) => (
            <i key={index} />
          ))}
        </span>
      ) : null}
      <p className={`confirm-status is-${status.tone}`} role="status">
        <StatusIcon size={15} aria-hidden /> {status.label}
      </p>
      <h1 className="confirm-title">
        {canceled ? (
          <>
            Pronto, <em>{visit.firstName}</em>. Horário cancelado.
          </>
        ) : confirmed ? (
          <>
            Te esperamos, <em>{visit.firstName}!</em>
          </>
        ) : (
          <>
            Oi, <em>{visit.firstName}!</em> Confirma seu horário?
          </>
        )}
      </h1>
      {canceled ? null : (
        <p className="confirm-lead">
          {confirmed
            ? 'Seu horário está confirmado. Confira os detalhes:'
            : 'Confira os detalhes do seu atendimento:'}
        </p>
      )}

      <div className={`confirm-ticket${canceled ? ' is-void' : ''}`}>
        <div className="confirm-date" aria-hidden>
          <small>{weekday(visit.startsAt)}</small>
          <strong>{shortDay(visit.startsAt)}</strong>
          <span>
            <Clock3 size={13} /> {clock(visit.startsAt)}
          </span>
          <Flower2 className="confirm-petal" size={96} strokeWidth={1} />
        </div>
        <dl className="confirm-visit">
          <div>
            <i aria-hidden>
              <Flower2 size={19} />
            </i>
            <dt>Serviço</dt>
            <dd>{visit.service}</dd>
          </div>
          <div>
            <i aria-hidden>
              <CalendarCheck2 size={19} />
            </i>
            <dt>Quando</dt>
            <dd>
              {dayLabel(visit.startsAt)}
              <small>
                {clock(visit.startsAt)} – {clock(visit.endsAt)}
              </small>
            </dd>
          </div>
          {visit.professional ? (
            <div>
              <i aria-hidden>
                <UserRound size={19} />
              </i>
              <dt>Com</dt>
              <dd>{visit.professional}</dd>
            </div>
          ) : null}
          {link.clinic.address ? (
            <div>
              <i aria-hidden>
                <MapPin size={19} />
              </i>
              <dt>Onde</dt>
              <dd>{link.clinic.address}</dd>
              {maps ? (
                <a
                  className="confirm-map"
                  href={maps}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Abrir no mapa"
                >
                  <ExternalLink size={16} aria-hidden />
                </a>
              ) : null}
            </div>
          ) : null}
        </dl>
      </div>

      {open ? (
        <div className="confirm-tiles">
          <a href={calendarHref(link, token)} target="_blank" rel="noopener noreferrer">
            <CalendarPlus size={20} aria-hidden /> Adicionar à agenda
          </a>
          {maps ? (
            <a href={maps} target="_blank" rel="noopener noreferrer">
              <MapPin size={20} aria-hidden /> Como chegar
            </a>
          ) : null}
        </div>
      ) : null}

      {link.clinic.slug ? (
        <a
          className={`confirm-client-area ${confirmed ? 'confirm-primary' : 'confirm-secondary'}`}
          href={`/cliente?espaco=${encodeURIComponent(link.clinic.slug)}`}
        >
          <Smartphone size={20} aria-hidden />
          <span>Ir para a área do cliente</span>
          <ChevronRight size={20} aria-hidden />
        </a>
      ) : null}

      {link.answer === 'confirmed' && visit.awaitingDeposit && open ? (
        <p className="confirm-note">
          O espaço ainda vai conferir o sinal por Pix. Assim que conferir, o horário fica
          confirmado.
        </p>
      ) : null}
      {canceled ? (
        <>
          <p className="confirm-note">O horário ficou livre. Quando quiser, é só agendar outro.</p>
          <a className="confirm-primary" href="/cliente/agendar">
            <CalendarPlus size={19} aria-hidden /> Agendar outro horário
          </a>
        </>
      ) : null}
      {open && recordPending(link.anamnesis) ? (
        <p className="confirm-note is-record">
          <ShieldAlert size={16} aria-hidden />
          <span>
            Este espaço pede uma ficha de saúde antes do atendimento.{' '}
            <a href="/cliente/anamnese">Preencher agora</a>
          </span>
        </p>
      ) : null}

      {failure || moveProblem ? (
        <p className="confirm-error" role="alert">
          {failure || moveProblem}
        </p>
      ) : null}

      {open && !account && confirmed ? (
        <a className="confirm-help" href={`/cliente/entrar${back}`}>
          <Info size={22} aria-hidden />
          <span>
            <strong>Precisa reagendar ou cancelar?</strong>
            Entre na sua conta e cuide dos seus horários com facilidade.
          </span>
          <ChevronRight size={20} aria-hidden />
        </a>
      ) : open && !account ? (
        <div className="confirm-actions">
          {ready ? (
            <>
              <a className="confirm-primary" href={`/cliente/entrar${back}`}>
                <Check size={19} aria-hidden /> Entrar e confirmar
              </a>
              <a className="confirm-secondary" href={`/cliente/cadastro${back}`}>
                <UserRound size={18} aria-hidden /> Criar minha conta
              </a>
              <p className="confirm-fine">
                Com a conta você confirma, remarca ou cancela, e volta direto para este horário.
              </p>
            </>
          ) : (
            <p className="confirm-note" role="status">
              Carregando…
            </p>
          )}
        </div>
      ) : open ? (
        <div className="confirm-actions">
          {!confirmed ? (
            <button
              type="button"
              className="confirm-primary"
              disabled={Boolean(busy)}
              onClick={() => onAnswer('confirmed')}
            >
              <Check size={19} aria-hidden />
              {busy === 'confirmed' ? 'Confirmando…' : 'Confirmar presença'}
            </button>
          ) : null}
          {link.terms?.canReschedule ? (
            <button
              type="button"
              className="confirm-secondary"
              disabled={moving || Boolean(busy)}
              onClick={() => void move()}
            >
              <CalendarClock size={18} aria-hidden />
              {moving ? 'Abrindo…' : 'Remarcar'}
            </button>
          ) : null}
          <button type="button" className="confirm-cancel" onClick={() => onAsk('canceled')}>
            <CalendarX2 size={18} aria-hidden /> Cancelar horário
          </button>
          {link.terms && !link.terms.canReschedule ? (
            <p className="confirm-fine">O prazo para remarcar este horário já passou.</p>
          ) : null}
        </div>
      ) : null}

      {link.answer === 'not_me' ? (
        <p className="confirm-note" role="status">
          <Check size={16} aria-hidden /> Obrigado! Avisamos o espaço para conferir o cadastro.
        </p>
      ) : open ? (
        <button type="button" className="confirm-link" onClick={() => onAsk('not_me')}>
          Não sou eu
        </button>
      ) : null}

      {open && asking ? (
        <div className="confirm-overlay" onClick={() => onAsk(null)}>
          <div
            className="confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            onClick={(event) => event.stopPropagation()}
          >
            <span className="confirm-message-icon" aria-hidden>
              {asking === 'canceled' ? <CalendarX2 size={26} /> : <UserRound size={26} />}
            </span>
            <h2 id="confirm-dialog-title">
              {asking === 'canceled' ? 'Cancelar este horário?' : 'Este horário não é seu?'}
            </h2>
            {asking === 'canceled' ? (
              <>
                <p>
                  {visit.service}, {dayLabel(visit.startsAt)} às {clock(visit.startsAt)}.
                </p>
                <p className={link.terms?.late ? 'confirm-dialog-warn' : undefined}>
                  {cancelText(link.terms)}
                </p>
                {visit.cancelUntil ? (
                  <p className="confirm-fine">
                    Sem custo até {shortDay(visit.cancelUntil)} às {clock(visit.cancelUntil)}.
                  </p>
                ) : null}
              </>
            ) : (
              <p>Vamos só avisar o espaço para conferir o cadastro.</p>
            )}
            {asking === 'not_me' || link.terms?.canCancel ? (
              <button
                type="button"
                className="confirm-danger"
                disabled={Boolean(busy)}
                onClick={() => onAnswer(asking)}
              >
                {busy ? 'Enviando…' : asking === 'canceled' ? 'Sim, cancelar' : 'Sim, não sou eu'}
              </button>
            ) : null}
            <button type="button" className="confirm-secondary" onClick={() => onAsk(null)}>
              Voltar
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}

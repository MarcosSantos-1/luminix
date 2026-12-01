'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  CalendarCheck,
  CalendarDays,
  Check,
  Clock3,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react'
import {
  book,
  linkSpace,
  rememberPendingSpace,
  signIn,
  signInWith,
  signUp,
  useClient,
  visitorAvailability,
  visitorOpenDays,
} from '../../../lib/client-app/store'
import type { Availability } from '../../../lib/client-app/types'
import { fetchSpace } from '../../../components/client-app/use-clinic'
import type { PublicService } from '../../../lib/public-clinic'

type Step = 'service' | 'day' | 'professional' | 'time' | 'confirm' | 'done'
const ANY = '*'

const weekday = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' })
const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  })
const fullDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })

/** "Agendar avaliação" on the clinic site: service → day → professional → time → confirm. */
export function ClinicBookingButton({
  slug,
  name,
  services,
  fallbackUrl,
}: {
  slug: string
  name: string
  services: PublicService[]
  /** WhatsApp link used when the space has nothing bookable online. */
  fallbackUrl: string | null
}) {
  const bookable = services.filter((service) => service.bookingMode !== 'manual_release')
  const [open, setOpen] = useState(false)
  if (!bookable.length)
    return (
      <a
        className="clinic-button"
        href={fallbackUrl ?? '#visita'}
        target={fallbackUrl ? '_blank' : undefined}
        rel={fallbackUrl ? 'noopener noreferrer' : undefined}
      >
        <CalendarDays size={17} aria-hidden />
        {fallbackUrl ? 'Agendar avaliação' : 'Consultar atendimento'}
      </a>
    )
  return (
    <>
      <button className="clinic-button" type="button" onClick={() => setOpen(true)}>
        <CalendarDays size={17} aria-hidden /> Agendar avaliação
      </button>
      {open && (
        <BookingDialog slug={slug} name={name} services={bookable} onClose={() => setOpen(false)} />
      )}
    </>
  )
}

function BookingDialog({
  slug,
  name,
  services,
  onClose,
}: {
  slug: string
  name: string
  services: PublicService[]
  onClose: () => void
}) {
  const { ready, account } = useClient()
  // An "avaliação" service, when the space has one, is the natural first pick.
  const preset =
    services.length === 1
      ? services[0]
      : (services.find((service) => /avalia/i.test(service.name)) ?? null)
  const [service, setService] = useState<PublicService | null>(preset)
  const [rawStep, setStep] = useState<Step>(preset ? 'day' : 'service')
  // Loaded results are keyed by what they answer, so a new pick simply shows "loading".
  const [loadedDays, setDays] = useState<{ key: string; days: string[] } | null>(null)
  const [day, setDay] = useState<string | null>(null)
  const [loadedSlots, setSlots] = useState<{ key: string; slots: Availability | null } | null>(null)
  const [professional, setProfessional] = useState<string | null>(null)
  const [time, setTime] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<'confirmed' | 'scheduled' | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onClose])

  useEffect(() => {
    if (!service) return
    let alive = true
    void visitorOpenDays(slug, service.id).then((found) => {
      if (alive) setDays({ key: service.id, days: found?.days ?? [] })
    })
    return () => {
      alive = false
    }
  }, [slug, service])

  useEffect(() => {
    if (!service || !day) return
    let alive = true
    void visitorAvailability(slug, service.id, day).then((found) => {
      if (alive) setSlots({ key: `${service.id}|${day}`, slots: found })
    })
    return () => {
      alive = false
    }
  }, [slug, service, day])
  const days = service && loadedDays?.key === service.id ? loadedDays.days : null
  const slotsReady = Boolean(service && day && loadedSlots?.key === `${service.id}|${day}`)
  const slots = slotsReady ? (loadedSlots?.slots ?? null) : null

  // Professionals with at least one free time that day; one or none skips the step.
  const team = useMemo(
    () =>
      slots?.choose
        ? slots.professionals.filter((item) => (slots.slots[item.id] ?? []).length > 0)
        : [],
    [slots],
  )
  const times = useMemo(() => {
    if (!slots) return []
    if (professional && professional !== ANY) return slots.slots[professional] ?? []
    return [...new Set(Object.values(slots.slots).flat())].sort()
  }, [slots, professional])
  const picker = team.length > 1
  // A team of two or more asks who comes first, once the day's times are known.
  const step: Step =
    rawStep === 'time' && picker && professional === null ? 'professional' : rawStep
  const who =
    professional && professional !== ANY
      ? team.find((item) => item.id === professional)?.name
      : null

  const flow: Step[] = [
    ...(services.length > 1 ? (['service'] as const) : []),
    'day',
    ...(picker ? (['professional'] as const) : []),
    'time',
    'confirm',
  ]
  const position = flow.indexOf(step)

  function back() {
    setError('')
    if (position > 0) setStep(flow[position - 1])
  }

  function pickDay(value: string) {
    setDay(value)
    setTime(null)
    setProfessional(null)
    setStep('time')
  }

  async function confirm() {
    if (!service || !day || !time) return
    setBusy(true)
    setError('')
    if (account && !account.spaces[slug]) {
      const found = await fetchSpace(slug)
      const failure = found ? await linkSpace(found.summary, true) : 'Espaço indisponível.'
      if (failure) {
        setBusy(false)
        return setError(failure)
      }
    }
    const booked = await book(
      slug,
      {
        serviceId: service.id,
        professionalId: professional && professional !== ANY ? professional : null,
        start: `${day}T${time}`,
      },
      'local',
    )
    setBusy(false)
    if (booked.error) return setError(booked.error)
    setResult(booked.status ?? 'scheduled')
    setStep('done')
  }

  const needsRecord = /ficha/i.test(error)

  return (
    <div className="clinic-booking-backdrop" onClick={onClose}>
      <div
        className="clinic-booking"
        role="dialog"
        aria-modal="true"
        aria-labelledby="clinic-booking-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="clinic-booking-head">
          {position > 0 && step !== 'done' ? (
            <button type="button" onClick={back} aria-label="Voltar">
              <ArrowLeft size={18} aria-hidden />
            </button>
          ) : (
            <span />
          )}
          <div>
            <small>{name}</small>
            <h2 id="clinic-booking-title">
              {step === 'done' ? 'Tudo certo!' : 'Agendar avaliação'}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar">
            <X size={18} aria-hidden />
          </button>
        </header>
        {step !== 'done' && (
          <ol className="clinic-booking-progress" aria-label="Etapas">
            {flow.map((item, index) => (
              <li
                key={item}
                data-state={index < position ? 'done' : index === position ? 'now' : ''}
              />
            ))}
          </ol>
        )}

        <div className="clinic-booking-body" key={step}>
          {step === 'service' && (
            <>
              <p className="clinic-booking-lead">Qual atendimento você quer agendar?</p>
              <div className="clinic-booking-list">
                {services.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={service?.id === item.id}
                    onClick={() => {
                      setService(item)
                      setDay(null)
                      setStep('day')
                    }}
                  >
                    <Sparkles size={16} aria-hidden />
                    <span>
                      <strong>{item.name}</strong>
                      <small>
                        {item.category} · {item.durationMinutes} min
                      </small>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 'day' && (
            <>
              <p className="clinic-booking-lead">
                Escolha o dia{service ? ` para ${service.name}` : ''}
              </p>
              {days === null ? (
                <Loading text="Buscando dias livres…" />
              ) : days.length ? (
                <div className="clinic-booking-days">
                  {days.slice(0, 28).map((item) => (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={day === item}
                      onClick={() => pickDay(item)}
                    >
                      <small>{weekday(item).replace('.', '')}</small>
                      <strong>{dayLabel(item).replace('.', '')}</strong>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="clinic-booking-empty">
                  Sem dias livres nas próximas semanas. Fale com o espaço pelas informações da
                  página.
                </p>
              )}
            </>
          )}

          {step === 'professional' && (
            <>
              <p className="clinic-booking-lead">Com quem você prefere?</p>
              <div className="clinic-booking-list">
                <button
                  type="button"
                  onClick={() => {
                    setProfessional(ANY)
                    setStep('time')
                  }}
                >
                  <span className="clinic-booking-avatar">
                    <UserRound size={18} aria-hidden />
                  </span>
                  <span>
                    <strong>Sem preferência</strong>
                    <small>Mais horários disponíveis</small>
                  </span>
                </button>
                {team.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={professional === item.id}
                    onClick={() => {
                      setProfessional(item.id)
                      setTime(null)
                      setStep('time')
                    }}
                  >
                    <span className="clinic-booking-avatar">
                      {item.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.photoUrl} alt="" />
                      ) : (
                        item.name.slice(0, 1)
                      )}
                    </span>
                    <span>
                      <strong>{item.name}</strong>
                      {item.role && <small>{item.role}</small>}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 'time' && day && (
            <>
              <p className="clinic-booking-lead">
                Horários em <b>{fullDay(day)}</b>
                {who ? ` com ${who}` : ''}
              </p>
              {!slotsReady ? (
                <Loading text="Buscando horários…" />
              ) : times.length ? (
                <div className="clinic-booking-times">
                  {times.map((item) => (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={time === item}
                      onClick={() => {
                        setTime(item)
                        setStep('confirm')
                      }}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="clinic-booking-empty">Esse dia lotou. Volte e escolha outro.</p>
              )}
            </>
          )}

          {step === 'confirm' && service && day && time && (
            <>
              <dl className="clinic-booking-summary">
                <div>
                  <dt>
                    <Sparkles size={15} aria-hidden /> Atendimento
                  </dt>
                  <dd>{service.name}</dd>
                </div>
                <div>
                  <dt>
                    <CalendarDays size={15} aria-hidden /> Dia
                  </dt>
                  <dd>{fullDay(day)}</dd>
                </div>
                <div>
                  <dt>
                    <Clock3 size={15} aria-hidden /> Horário
                  </dt>
                  <dd>
                    {time} · {slots?.durationMinutes ?? service.durationMinutes} min
                  </dd>
                </div>
                {who && (
                  <div>
                    <dt>
                      <UserRound size={15} aria-hidden /> Profissional
                    </dt>
                    <dd>{who}</dd>
                  </div>
                )}
              </dl>
              {!ready ? (
                <Loading text="Verificando sua conta…" />
              ) : account ? (
                <>
                  <div className="clinic-booking-me">
                    <span className="clinic-booking-avatar">
                      {(account.name || account.email).slice(0, 1).toUpperCase()}
                    </span>
                    <span>
                      <small>Agendando como</small>
                      <strong>{account.name || account.email}</strong>
                      <small>{account.email}</small>
                    </span>
                  </div>
                  <p className="clinic-booking-note">
                    Você recebe a confirmação e os lembretes na sua conta Luminix (e no app, se
                    estiver instalado).
                  </p>
                  {error && (
                    <p className="clinic-booking-error" role="alert">
                      {error}
                      {needsRecord && (
                        <Link
                          href={`/cliente/anamnese?espaco=${encodeURIComponent(slug)}&entrar=1`}
                          onClick={() => rememberPendingSpace(slug)}
                        >
                          Preencher a ficha
                        </Link>
                      )}
                    </p>
                  )}
                  <button
                    type="button"
                    className="clinic-booking-primary"
                    disabled={busy}
                    onClick={() => void confirm()}
                  >
                    <CalendarCheck size={17} aria-hidden />
                    {busy ? 'Agendando…' : 'Confirmar agendamento'}
                  </button>
                </>
              ) : (
                <GuestAuth />
              )}
            </>
          )}

          {step === 'done' && service && day && time && (
            <div className="clinic-booking-done">
              <span className="clinic-booking-check">
                <Check size={30} aria-hidden />
              </span>
              <h3>{result === 'confirmed' ? 'Agendamento confirmado' : 'Pedido enviado'}</h3>
              <p>
                {service.name} em {fullDay(day)}, às {time}
                {who ? `, com ${who}` : ''}.
                {result === 'confirmed'
                  ? ' Te esperamos!'
                  : ' O espaço vai confirmar e você recebe o aviso na sua conta.'}
              </p>
              <Link className="clinic-booking-primary" href="/cliente/agenda">
                Ver minha agenda
              </Link>
              <button type="button" className="clinic-booking-link" onClick={onClose}>
                Voltar ao site
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Loading({ text }: { text: string }) {
  return (
    <p className="clinic-booking-loading" role="status">
      <span aria-hidden /> {text}
    </p>
  )
}

/** Sign in or create the account without leaving the site; the choice stays on screen. */
function GuestAuth() {
  const [mode, setMode] = useState<'cadastro' | 'entrar'>('cadastro')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function social(kind: 'google' | 'apple') {
    setError('')
    const problem = await signInWith(kind)
    if (problem) setError(problem)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const value = (key: string) => String(data.get(key) ?? '')
    setBusy(true)
    setError('')
    const problem =
      mode === 'cadastro'
        ? !data.get('terms')
          ? 'Aceite os termos para criar a conta.'
          : await signUp({
              name: value('name'),
              email: value('email'),
              phone: value('phone'),
              password: value('password'),
            })
        : await signIn(value('email'), value('password'))
    setBusy(false)
    if (problem) setError(problem)
  }

  return (
    <div className="clinic-booking-auth">
      <p className="clinic-booking-note">
        Para confirmar, use sua conta Luminix. É rápido, vale para todos os espaços e você recebe
        lembretes do horário.
      </p>
      <div className="clinic-booking-social">
        <button type="button" onClick={() => void social('google')}>
          Continuar com Google
        </button>
        <button type="button" onClick={() => void social('apple')}>
          Continuar com Apple
        </button>
      </div>
      <form onSubmit={(event) => void submit(event)}>
        {mode === 'cadastro' && (
          <>
            <input name="name" placeholder="Seu nome" autoComplete="name" required />
            <input
              name="phone"
              type="tel"
              placeholder="Celular com DDD"
              autoComplete="tel"
              inputMode="tel"
            />
          </>
        )}
        <input name="email" type="email" placeholder="E-mail" autoComplete="email" required />
        <input
          name="password"
          type="password"
          placeholder={mode === 'cadastro' ? 'Crie uma senha (8+ letras)' : 'Senha'}
          autoComplete={mode === 'cadastro' ? 'new-password' : 'current-password'}
          required
        />
        {mode === 'cadastro' && (
          <label className="clinic-booking-terms">
            <input type="checkbox" name="terms" />
            <span>
              Aceito os <Link href="/termos">termos</Link> e a{' '}
              <Link href="/privacidade">privacidade</Link>
            </span>
          </label>
        )}
        {error && (
          <p className="clinic-booking-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="clinic-booking-primary" disabled={busy}>
          {busy
            ? 'Aguarde…'
            : mode === 'cadastro'
              ? 'Criar conta e continuar'
              : 'Entrar e continuar'}
        </button>
      </form>
      <button
        type="button"
        className="clinic-booking-link"
        onClick={() => setMode(mode === 'cadastro' ? 'entrar' : 'cadastro')}
      >
        {mode === 'cadastro' ? 'Já tenho conta: entrar' : 'Não tenho conta: criar agora'}
      </button>
    </div>
  )
}

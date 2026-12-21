'use client'

import './clinic-booking.css'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type CSSProperties,
} from 'react'
import { ClinicPortal } from './clinic-portal'
import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowLeft,
  BadgeCheck,
  CalendarCheck,
  CalendarDays,
  Check,
  ClipboardPen,
  Clock3,
  Copy,
  House,
  Lock,
  Mail,
  Moon,
  Phone,
  QrCode,
  Store,
  Sun,
  Sunrise,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import {
  book,
  finishRedirectSignIn,
  linkSpace,
  setWhatsappConsent,
  signIn,
  signInWith,
  signOut,
  signUp,
  useClient,
  visitorAvailability,
  visitorOpenDays,
  refreshSpace,
  reportDeposit,
} from '../../../lib/client-app/store'
import {
  AddressSearch,
  placeText,
  type HomePlace,
} from '../../../components/client-app/address-search'
import { depositOf } from '../../../components/client-app/ui'
import {
  clearBookingDraft,
  readBookingDraft,
  saveBookingDraft,
  type BookingDraft,
} from '../../../lib/client-app/booking-draft'
import { IdentityChoice } from '../../../components/client-app/identity-choice'
import { voucherFor } from '../../../lib/client-app/voucher'
import { VoucherToggle } from '../../../components/client-app/voucher-toggle'
import type { Availability, Deposit } from '../../../lib/client-app/types'
import { fetchSpace } from '../../../components/client-app/use-clinic'
import { serviceCategoryArt } from '../../../lib/clinic-categories'
import { isEvaluation, type PublicClinic, type PublicService } from '../../../lib/public-clinic'

type HomeOffer = NonNullable<PublicClinic['homeService']>
const money = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
// Paying only the deposit online needs at least R$ 0,50; below that it is the full price.
const MIN_ONLINE = 50

type Step = 'service' | 'day' | 'professional' | 'time' | 'confirm' | 'done'
const ANY = '*'
const stepLabels: Record<Exclude<Step, 'done'>, string> = {
  service: 'Serviço',
  day: 'Dia',
  professional: 'Profissional',
  time: 'Horário',
  confirm: 'Confirmar',
}

const utc = (day: string) => new Date(`${day}T12:00:00Z`)
const format = (day: string, options: Intl.DateTimeFormatOptions) =>
  utc(day)
    .toLocaleDateString('pt-BR', { ...options, timeZone: 'UTC' })
    .replace('.', '')
const fullDay = (day: string) => format(day, { weekday: 'long', day: 'numeric', month: 'long' })

/** A page has more than one booking button: only one of them reopens a saved booking. */
let resumer: object | null = null

/** "Agendar avaliação" on the clinic site: service → day → professional → time → confirm. */
export function ClinicBookingButton({
  slug,
  name,
  services,
  fallbackUrl,
  logoUrl = null,
  className = 'clinic-button',
  label = 'Agendar avaliação',
  style,
  homeService = null,
}: {
  style?: CSSProperties
  /** Home visits (0095): which services go to the client, the fee and, with no studio, homeOnly. */
  homeService?: PublicClinic['homeService']
  slug: string
  name: string
  services: PublicService[]
  /** WhatsApp link used when the space has nothing bookable online. */
  fallbackUrl: string | null
  logoUrl?: string | null
  className?: string
  label?: string
}) {
  // No studio (0186): only what is done at the client's home can be booked.
  const bookable = services.filter(
    (service) =>
      service.bookingMode !== 'manual_release' &&
      (!homeService?.homeOnly || homeService.serviceIds.includes(service.id)),
  )
  const [open, setOpen] = useState(false)
  const [resume, setResume] = useState<BookingDraft | null>(null)
  const self = useRef({})
  const offered = bookable.map((service) => service.id).join()
  useEffect(() => {
    const me = self.current
    const draft = readBookingDraft(slug)
    if (!draft || !offered.split(',').includes(draft.serviceId) || (resumer && resumer !== me))
      return
    resumer = me
    setResume(draft)
    setOpen(true)
    return () => {
      resumer = null
    }
  }, [slug, offered])
  const close = () => {
    clearBookingDraft()
    setResume(null)
    setOpen(false)
  }
  if (!bookable.length)
    return (
      <a
        className={className}
        style={style}
        href={fallbackUrl ?? '#visita'}
        target={fallbackUrl ? '_blank' : undefined}
        rel={fallbackUrl ? 'noopener noreferrer' : undefined}
      >
        <CalendarDays size={17} aria-hidden />
        <span>{fallbackUrl ? label : 'Consultar atendimento'}</span>
      </a>
    )
  return (
    <>
      <button className={className} style={style} type="button" onClick={() => setOpen(true)}>
        <CalendarDays size={17} aria-hidden />
        <span>{label}</span>
      </button>
      {open && (
        <BookingDialog
          slug={slug}
          name={name}
          logoUrl={logoUrl}
          services={bookable}
          resume={resume}
          homeService={homeService}
          onClose={close}
        />
      )}
    </>
  )
}

function BookingDialog({
  slug,
  name,
  logoUrl,
  services: offered,
  resume,
  homeService,
  onClose,
}: {
  slug: string
  name: string
  logoUrl: string | null
  services: PublicService[]
  resume: BookingDraft | null
  homeService: PublicClinic['homeService']
  onClose: () => void
}) {
  const { ready, account } = useClient()
  // A linked client only sees what the space does for her.
  const blocked = account?.spaces[slug]?.blockedServiceIds
  const services = offered.filter((item) => !blocked?.includes(item.id))
  const [useVoucher, setUseVoucher] = useState(true)
  const linked = Boolean(account?.spaces[slug])
  // Vouchers come with the space's data, loaded here for a linked client.
  useEffect(() => {
    if (linked) void refreshSpace(slug)
  }, [linked, slug])
  // Evaluations first: they are the door for someone who does not know the space yet.
  const evaluations = services.filter(isEvaluation)
  const others = services.filter((service) => !isEvaluation(service))
  const preset =
    services.length === 1 ? services[0] : evaluations.length === 1 ? evaluations[0] : null
  const resumed = resume ? (offered.find((item) => item.id === resume.serviceId) ?? null) : null
  const [service, setService] = useState<PublicService | null>(resumed ?? preset)
  const [rawStep, setStep] = useState<Step>(resumed ? 'confirm' : preset ? 'day' : 'service')
  const [loadedDays, setDays] = useState<{ key: string; days: string[] } | null>(null)
  const [day, setDay] = useState<string | null>(resumed ? resume!.day : null)
  const [loadedSlots, setSlots] = useState<{ key: string; slots: Availability | null } | null>(null)
  const [professional, setProfessional] = useState<string | null>(
    resumed ? resume!.professional : null,
  )
  const [time, setTime] = useState<string | null>(resumed ? resume!.time : null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<'confirmed' | 'scheduled' | null>(null)
  const [showOthers, setShowOthers] = useState(evaluations.length === 0)
  // Home visit (0095/0186): "Na minha casa" for the services the space does there; always so
  // when there is no studio. The address is asked on the confirmation, after the sign-in.
  const [homeChoice, setHomeChoice] = useState(false)
  const [place, setPlace] = useState<HomePlace | null>(null)
  const [placeError, setPlaceError] = useState('')
  const [booked, setBooked] = useState<{ id: string; deposit: Deposit } | null>(null)
  const homeOffer: HomeOffer | null =
    service && homeService?.serviceIds.includes(service.id) ? homeService : null
  const homeOnly = homeOffer?.homeOnly === true
  const atHome = Boolean(homeOffer && (homeOnly || homeChoice))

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
    void visitorAvailability(slug, service.id, day, atHome).then((found) => {
      if (alive) setSlots({ key: `${service.id}|${day}|${atHome}`, slots: found })
    })
    return () => {
      alive = false
    }
  }, [slug, service, day, atHome])
  const openDays = service && loadedDays?.key === service.id ? loadedDays.days : null
  // At home only the weekdays the space goes out.
  const days =
    openDays && atHome && homeOffer
      ? openDays.filter((item) => homeOffer.days.includes(utc(item).getUTCDay()))
      : openDays
  const slotsReady = Boolean(
    service && day && loadedSlots?.key === `${service.id}|${day}|${atHome}`,
  )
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
  const basePrice = service ? (service.promoPriceCents ?? service.priceCents) : 0
  const voucher = service
    ? voucherFor(account?.spaces[slug]?.vouchers ?? [], service, basePrice, day)
    : null
  const who =
    professional && professional !== ANY ? team.find((item) => item.id === professional) : null
  // Deposit (ADR-042): at the space only; a home visit is approved first and paid on the day.
  const depositRule = !atHome && slots?.deposit ? slots.deposit : null
  const depositCents =
    service && depositRule
      ? depositOf(service, null, { percent: depositRule.percent, cents: depositRule.cents })
      : null
  const depositOnline = Boolean(depositRule?.online && depositCents)
  const depositPix = Boolean(depositRule && !depositRule.online && depositRule.pix && depositCents)

  const flow: Exclude<Step, 'done'>[] = [
    ...(services.length > 1 ? (['service'] as const) : []),
    'day',
    ...(picker ? (['professional'] as const) : []),
    'time',
    'confirm',
  ]
  const position = step === 'done' ? flow.length : flow.indexOf(step)
  const months = useMemo(() => {
    const groups = new Map<string, string[]>()
    for (const item of (days ?? []).slice(0, 35)) {
      const key = format(item, { month: 'long', year: 'numeric' })
      groups.set(key, [...(groups.get(key) ?? []), item])
    }
    return [...groups]
  }, [days])

  function back() {
    setError('')
    if (position > 0) setStep(flow[position - 1])
  }
  function pickService(item: PublicService) {
    setService(item)
    setDay(null)
    setTime(null)
    setProfessional(null)
    setStep('day')
  }
  function pickDay(value: string) {
    setDay(value)
    setTime(null)
    setProfessional(null)
    setStep('time')
  }

  // Saved only right before the page is left, so a closed modal never comes back by itself.
  function keepDraft() {
    if (service && day && time)
      saveBookingDraft({ slug, serviceId: service.id, day, time, professional })
  }

  async function confirm() {
    if (!service || !day || !time) return
    if (atHome && !place) return setPlaceError('Busque e escolha o seu endereço na lista.')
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
    const result = await book(
      slug,
      { serviceId: service.id, professionalId: who ? who.id : null, start: `${day}T${time}` },
      // A deposit in the app goes to the Stripe page; the space's Pix comes back as a code.
      depositOnline ? 'pix' : 'local',
      depositOnline && (depositCents ?? 0) >= MIN_ONLINE ? 'deposit' : 'full',
      null,
      atHome && place ? placeText(place) : null,
      atHome && place ? { lat: place.match.lat, lng: place.match.lng } : null,
      null,
      useVoucher ? (voucher?.id ?? null) : null,
    )
    if (result.error) {
      setBusy(false)
      return setError(result.error)
    }
    clearBookingDraft()
    if (result.paymentUrl) {
      window.location.assign(result.paymentUrl)
      return
    }
    setBusy(false)
    setBooked(result.id && result.deposit ? { id: result.id, deposit: result.deposit } : null)
    setResult(result.status ?? 'scheduled')
    setStep('done')
  }

  const needsRecord = /ficha/i.test(error)
  const periods = [
    { label: 'Manhã', icon: Sunrise, items: times.filter((item) => item < '12:00') },
    {
      label: 'Tarde',
      icon: Sun,
      items: times.filter((item) => item >= '12:00' && item < '18:00'),
    },
    { label: 'Noite', icon: Moon, items: times.filter((item) => item >= '18:00') },
  ].filter((period) => period.items.length)

  return (
    <ClinicPortal>
      <div className="cb-backdrop" onClick={onClose}>
        <div
          className="cb"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cb-title"
          onClick={(event) => event.stopPropagation()}
        >
          <header className="cb-head">
            <div className="cb-head-bar">
              {position > 0 && step !== 'done' ? (
                <button type="button" className="cb-round" onClick={back} aria-label="Voltar">
                  <ArrowLeft size={18} aria-hidden />
                </button>
              ) : (
                <span />
              )}
              <button type="button" className="cb-round" onClick={onClose} aria-label="Fechar">
                <X size={18} aria-hidden />
              </button>
            </div>
            <div className="cb-brand">
              <span className="cb-logo">
                {logoUrl ? (
                  <Image src={logoUrl} alt="" width={52} height={52} unoptimized />
                ) : (
                  name.trim().slice(0, 1).toLocaleUpperCase('pt-BR')
                )}
              </span>
              <div>
                <small>{name}</small>
                <h2 id="cb-title">{step === 'done' ? 'Tudo certo!' : 'Agendar avaliação'}</h2>
              </div>
            </div>
            {step !== 'done' && (
              <ol className="cb-steps" aria-label="Etapas">
                {flow.map((item, index) => (
                  <li
                    key={item}
                    data-state={index < position ? 'done' : index === position ? 'now' : ''}
                  >
                    <span>
                      {index < position ? <Check size={11} strokeWidth={3} /> : index + 1}
                    </span>
                    <small>{stepLabels[item]}</small>
                  </li>
                ))}
              </ol>
            )}
          </header>

          <div className="cb-body" key={step}>
            {step === 'service' && (
              <>
                {evaluations.length > 0 && (
                  <>
                    <p className="cb-lead">
                      <BadgeCheck size={17} aria-hidden /> Recomendado para a primeira visita
                    </p>
                    <div className="cb-list">
                      {evaluations.map((item) => (
                        <ServiceOption
                          key={item.id}
                          service={item}
                          featured
                          selected={service?.id === item.id}
                          onPick={() => pickService(item)}
                        />
                      ))}
                    </div>
                  </>
                )}
                {others.length > 0 &&
                  (showOthers ? (
                    <>
                      <p className="cb-lead cb-lead-soft">
                        {evaluations.length ? 'Outros serviços' : 'Qual atendimento você quer?'}
                      </p>
                      <div className="cb-list">
                        {others.map((item) => (
                          <ServiceOption
                            key={item.id}
                            service={item}
                            selected={service?.id === item.id}
                            onPick={() => pickService(item)}
                          />
                        ))}
                      </div>
                    </>
                  ) : (
                    <button type="button" className="cb-more" onClick={() => setShowOthers(true)}>
                      Ver outros {others.length} serviços
                    </button>
                  ))}
              </>
            )}

            {step === 'day' && (
              <>
                {homeOffer && !homeOnly ? (
                  <div className="cb-where" role="radiogroup" aria-label="Onde será o atendimento">
                    {[false, true].map((home) => (
                      <button
                        key={String(home)}
                        type="button"
                        role="radio"
                        aria-checked={homeChoice === home}
                        onClick={() => {
                          setHomeChoice(home)
                          setDay(null)
                          setTime(null)
                          setProfessional(null)
                        }}
                      >
                        {home ? <House size={18} aria-hidden /> : <Store size={18} aria-hidden />}
                        <span>
                          <strong>{home ? 'Na minha casa' : 'No espaço'}</strong>
                          <small>
                            {!home
                              ? name
                              : homeOffer.feeCents
                                ? `Deslocamento ${money(homeOffer.feeCents)}`
                                : 'Sem taxa de deslocamento'}
                          </small>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : homeOnly ? (
                  <p className="cb-note cb-home-note">
                    <House size={15} aria-hidden /> Atendimento na sua casa
                    {homeOffer?.feeCents ? ` · deslocamento ${money(homeOffer.feeCents)}` : ''}
                  </p>
                ) : null}
                <p className="cb-lead">
                  <CalendarDays size={17} aria-hidden /> Escolha o dia
                  {service && <span className="cb-chip">{service.name}</span>}
                </p>
                {days === null ? (
                  <Skeleton count={8} kind="day" />
                ) : days.length ? (
                  months.map(([month, list]) => (
                    <section key={month} className="cb-month">
                      <h3>{month}</h3>
                      <div className="cb-days">
                        {list.map((item) => (
                          <button
                            key={item}
                            type="button"
                            aria-pressed={day === item}
                            onClick={() => pickDay(item)}
                          >
                            <small>{format(item, { weekday: 'short' })}</small>
                            <strong>{format(item, { day: '2-digit' })}</strong>
                          </button>
                        ))}
                      </div>
                    </section>
                  ))
                ) : (
                  <Empty>
                    Sem dias livres nas próximas semanas. Fale com o espaço pelas informações da
                    página.
                  </Empty>
                )}
              </>
            )}

            {step === 'professional' && (
              <>
                <p className="cb-lead">
                  <Users size={17} aria-hidden /> Com quem você prefere?
                </p>
                <div className="cb-team">
                  <button
                    type="button"
                    aria-pressed={professional === ANY}
                    onClick={() => {
                      setProfessional(ANY)
                      setStep('time')
                    }}
                  >
                    <span className="cb-avatar is-any">
                      <Users size={22} aria-hidden />
                    </span>
                    <strong>Sem preferência</strong>
                    <small>Mais horários</small>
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
                      <span className="cb-avatar">
                        {item.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.photoUrl} alt="" />
                        ) : (
                          item.name.slice(0, 1)
                        )}
                      </span>
                      <strong>{item.name}</strong>
                      <small>{item.role ?? 'Profissional'}</small>
                    </button>
                  ))}
                </div>
              </>
            )}

            {step === 'time' && day && (
              <>
                <p className="cb-lead">
                  <Clock3 size={17} aria-hidden /> {fullDay(day)}
                  {who && <span className="cb-chip">com {who.name}</span>}
                </p>
                {!slotsReady ? (
                  <Skeleton count={8} kind="time" />
                ) : periods.length ? (
                  periods.map(({ label, icon: Icon, items }) => (
                    <section key={label} className="cb-month">
                      <h3>
                        <Icon size={14} aria-hidden /> {label}
                      </h3>
                      <div className="cb-times">
                        {items.map((item) => (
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
                    </section>
                  ))
                ) : (
                  <Empty>
                    Esse dia lotou. Escolha outro para continuar.
                    <button type="button" className="cb-other-day" onClick={() => setStep('day')}>
                      Escolher outro dia
                    </button>
                  </Empty>
                )}
              </>
            )}

            {step === 'confirm' && service && day && time && (
              <>
                <div className="cb-ticket">
                  <ServiceArt service={service} />
                  <div>
                    <strong>{service.name}</strong>
                    <span>
                      <CalendarDays size={14} aria-hidden /> {fullDay(day)}
                    </span>
                    <span>
                      <Clock3 size={14} aria-hidden /> {time} ·{' '}
                      {slots?.durationMinutes ?? service.durationMinutes} min
                    </span>
                    {who && (
                      <span>
                        <UserRound size={14} aria-hidden /> {who.name}
                      </span>
                    )}
                  </div>
                </div>
                {!ready ? (
                  <Skeleton count={1} kind="row" />
                ) : account ? (
                  <>
                    <div className="cb-me">
                      <span className="cb-avatar">
                        {(account.name || account.email).slice(0, 1).toUpperCase()}
                      </span>
                      <span>
                        <small>Agendando como</small>
                        <strong>{account.name || account.email}</strong>
                        <small>{account.email}</small>
                      </span>
                      <Check size={18} className="cb-me-check" aria-hidden />
                    </div>
                    <button type="button" className="cb-switch" onClick={signOut}>
                      Não é você? Trocar de conta
                    </button>
                    <p className="cb-note">
                      Você recebe a confirmação e os lembretes na sua conta Luminix (e no app, se
                      estiver instalado).
                    </p>
                    {atHome ? (
                      <div className="cb-home">
                        <AddressSearch
                          value={place}
                          error={placeError}
                          onChange={(value) => {
                            setPlace(value)
                            if (value) setPlaceError('')
                          }}
                        />
                        <p className="cb-note">
                          {homeOffer?.feeCents
                            ? `Taxa de deslocamento: ${money(homeOffer.feeCents)}, somada ao valor. `
                            : ''}
                          O espaço confirma o horário e o endereço antes. O pagamento é feito no
                          dia.
                        </p>
                      </div>
                    ) : null}
                    {depositCents && (depositOnline || depositPix) ? (
                      <div className="cb-deposit-info">
                        <QrCode size={18} aria-hidden />
                        <p>
                          <strong>Sinal de {money(depositCents)} para reservar</strong>
                          {depositOnline
                            ? 'Pago agora pelo app, no Pix ou cartão. O valor é descontado do total.'
                            : 'Pago por Pix logo depois de agendar. O valor é descontado do total.'}
                        </p>
                      </div>
                    ) : null}
                    {voucher && (
                      <VoucherToggle
                        voucher={voucher}
                        baseCents={basePrice}
                        checked={useVoucher}
                        onChange={setUseVoucher}
                      />
                    )}
                    {needsRecord ? (
                      <>
                        <div className="cb-record" role="alert">
                          <span aria-hidden>📝</span>
                          <p>
                            <strong>Falta só um passinho 💖</strong>
                            Para facilitarmos o seu agendamento, preencha por gentileza a sua
                            anamnese e informações. É rápido e fácil, e o horário que você escolheu
                            fica guardado aqui ✨
                          </p>
                        </div>
                        <Link
                          className="cb-primary"
                          href={`/cliente/anamnese?espaco=${encodeURIComponent(slug)}&entrar=1&voltar=${encodeURIComponent(
                            typeof window === 'undefined' ? `/c/${slug}` : window.location.pathname,
                          )}`}
                          onClick={keepDraft}
                        >
                          <ClipboardPen size={18} aria-hidden /> Preencher minha anamnese
                        </Link>
                      </>
                    ) : (
                      <>
                        {error && (
                          <p className="cb-error" role="alert">
                            {error}
                          </p>
                        )}
                        <button
                          type="button"
                          className="cb-primary"
                          disabled={busy || !slotsReady}
                          onClick={() => void confirm()}
                        >
                          {busy ? (
                            <span className="cb-spinner" aria-hidden />
                          ) : (
                            <CalendarCheck size={18} aria-hidden />
                          )}
                          {busy
                            ? 'Agendando…'
                            : depositOnline
                              ? 'Agendar e pagar o sinal'
                              : 'Confirmar agendamento'}
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <GuestAuth onLeave={keepDraft} />
                )}
              </>
            )}

            {step === 'done' && service && day && time && (
              <div className="cb-done">
                <span className="cb-burst" aria-hidden>
                  <span className="cb-check">
                    <Check size={34} strokeWidth={3} />
                  </span>
                </span>
                <h3>{result === 'confirmed' ? 'Agendamento confirmado' : 'Pedido enviado'}</h3>
                <p>
                  <strong>{service.name}</strong>
                  <br />
                  {fullDay(day)}, às {time}
                  {who ? `, com ${who.name}` : ''}
                </p>
                <p className="cb-note">
                  {booked
                    ? 'Falta só o sinal: pague pelo Pix abaixo para garantir o horário.'
                    : atHome
                      ? 'O espaço vai confirmar o horário e o endereço. Você recebe o aviso na sua conta.'
                      : result === 'confirmed'
                        ? 'Te esperamos! Você recebe um lembrete antes do horário.'
                        : 'O espaço vai confirmar e você recebe o aviso na sua conta.'}
                </p>
                {booked ? (
                  <DepositPixCard slug={slug} appointmentId={booked.id} deposit={booked.deposit} />
                ) : null}
                <Link className="cb-primary" href="/cliente/agenda">
                  <CalendarCheck size={18} aria-hidden /> Ver minha agenda
                </Link>
                <button type="button" className="cb-link" onClick={onClose}>
                  Voltar ao site
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </ClinicPortal>
  )
}

const pixKeyLabels: Record<string, string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  email: 'E-mail',
  phone: 'Celular',
  random: 'Chave aleatória',
}

/** The deposit by the space's Pix, inside the dialog: copy the code, then "Já paguei". */
function DepositPixCard({
  slug,
  appointmentId,
  deposit,
}: {
  slug: string
  appointmentId: string
  deposit: Deposit
}) {
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reported, setReported] = useState(deposit.status === 'reported')
  const [problem, setProblem] = useState('')
  return (
    <div className="cb-pix">
      <p className="cb-pix-title">
        <QrCode size={18} aria-hidden /> Sinal de {money(deposit.cents)} por Pix
      </p>
      {deposit.pix ? (
        <>
          <code className="cb-pix-code">{deposit.pix.code}</code>
          <button
            type="button"
            className="cb-primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(deposit.pix!.code)
                setCopied(true)
                setTimeout(() => setCopied(false), 2500)
              } catch {
                setProblem('Não deu para copiar. Selecione o código e copie manualmente.')
              }
            }}
          >
            <Copy size={18} aria-hidden /> {copied ? 'Código copiado!' : 'Copiar Pix copia e cola'}
          </button>
          <small className="cb-pix-key">
            {pixKeyLabels[deposit.pix.keyType] ?? 'Chave'}: {deposit.pix.key} · {deposit.pix.holder}
          </small>
        </>
      ) : null}
      {reported ? (
        <p className="cb-note">
          Avisamos o espaço. Assim que o Pix for conferido, você recebe a confirmação.
        </p>
      ) : (
        <button
          type="button"
          className="cb-link"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            const failure = await reportDeposit(slug, appointmentId)
            setBusy(false)
            setProblem(failure ?? '')
            if (!failure) setReported(true)
          }}
        >
          {busy ? 'Enviando…' : 'Já paguei'}
        </button>
      )}
      {problem ? (
        <p className="cb-error" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  )
}

function ServiceArt({ service }: { service: PublicService }) {
  const art = serviceCategoryArt(service)
  return (
    <span className="cb-art" aria-hidden>
      {art ? (
        <Image src={art} alt="" width={56} height={56} unoptimized />
      ) : (
        <CalendarDays size={22} />
      )}
    </span>
  )
}

function ServiceOption({
  service,
  featured = false,
  selected,
  onPick,
}: {
  service: PublicService
  featured?: boolean
  selected: boolean
  onPick: () => void
}) {
  return (
    <button
      type="button"
      className={`cb-service${featured ? ' is-featured' : ''}`}
      aria-pressed={selected}
      onClick={onPick}
    >
      <ServiceArt service={service} />
      <span className="cb-service-copy">
        {featured && <em>Recomendado</em>}
        <strong>{service.name}</strong>
        <small>
          <Clock3 size={12} aria-hidden /> {service.durationMinutes} min · {service.category}
        </small>
      </span>
      <span className="cb-radio" aria-hidden>
        <Check size={13} strokeWidth={3} />
      </span>
    </button>
  )
}

function Skeleton({ count, kind }: { count: number; kind: 'day' | 'time' | 'row' }) {
  return (
    <div className={`cb-skeleton is-${kind}`} role="status" aria-label="Carregando">
      {Array.from({ length: count }, (_, index) => (
        <span key={index} style={{ animationDelay: `${index * 60}ms` }} />
      ))}
    </div>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="cb-empty">
      <CalendarDays size={28} aria-hidden />
      <p>{children}</p>
    </div>
  )
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  )
}

function AppleLogo() {
  return (
    <svg width="17" height="17" viewBox="0 0 384 512" aria-hidden fill="currentColor">
      <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
    </svg>
  )
}

/** Sign in or create the account without leaving the site; the choice stays on screen. */
function GuestAuth({ onLeave }: { onLeave: () => void }) {
  const [mode, setMode] = useState<'cadastro' | 'entrar'>('cadastro')
  const [busy, setBusy] = useState<'' | 'form' | 'google' | 'apple'>('')
  const [error, setError] = useState('')
  const [whatsapp, setWhatsapp] = useState(true)

  async function social(kind: 'google' | 'apple') {
    setError('')
    setWhatsappConsent(whatsapp)
    setBusy(kind)
    onLeave()
    const problem = await signInWith(kind)
    setBusy('')
    if (problem) setError(problem)
  }

  // Back from Google/Apple in the same window: a failure shows here.
  useEffect(() => {
    void finishRedirectSignIn().then((problem) => problem && setError(problem))
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const value = (key: string) => String(data.get(key) ?? '')
    setBusy('form')
    setError('')
    setWhatsappConsent(whatsapp)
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
    setBusy('')
    if (problem) setError(problem)
  }

  return (
    <div className="cb-auth">
      <IdentityChoice />
      <p className="cb-note">
        Para confirmar, use sua conta Luminix. É rápido, vale para todos os espaços e você recebe
        lembretes do horário.
      </p>
      <label className="cb-terms">
        <input
          type="checkbox"
          checked={whatsapp}
          onChange={(event) => setWhatsapp(event.target.checked)}
        />
        <span className="cb-box" aria-hidden>
          <Check size={12} strokeWidth={3} />
        </span>
        <span>Quero receber confirmações e lembretes pelo WhatsApp</span>
      </label>
      <div className="cb-social">
        <button
          type="button"
          className="cb-google"
          disabled={busy !== ''}
          onClick={() => void social('google')}
        >
          {busy === 'google' ? <span className="cb-spinner" aria-hidden /> : <GoogleLogo />}
          Continuar com Google
        </button>
        <button
          type="button"
          className="cb-apple"
          disabled={busy !== ''}
          onClick={() => void social('apple')}
        >
          {busy === 'apple' ? <span className="cb-spinner" aria-hidden /> : <AppleLogo />}
          Continuar com Apple
        </button>
      </div>
      <div className="cb-divider">
        <span>ou com e-mail</span>
      </div>
      <div className="cb-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'cadastro'}
          onClick={() => setMode('cadastro')}
        >
          Criar conta
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'entrar'}
          onClick={() => setMode('entrar')}
        >
          Já tenho conta
        </button>
      </div>
      <form onSubmit={(event) => void submit(event)} key={mode}>
        {mode === 'cadastro' && (
          <>
            <Field icon={<UserRound size={16} />}>
              <input name="name" placeholder="Seu nome" autoComplete="name" required />
            </Field>
            <Field icon={<Phone size={16} />}>
              <input
                name="phone"
                type="tel"
                placeholder="Celular com DDD"
                autoComplete="tel"
                inputMode="tel"
              />
            </Field>
          </>
        )}
        <Field icon={<Mail size={16} />}>
          <input name="email" type="email" placeholder="E-mail" autoComplete="email" required />
        </Field>
        <Field icon={<Lock size={16} />}>
          <input
            name="password"
            type="password"
            placeholder={mode === 'cadastro' ? 'Crie uma senha (8+ caracteres)' : 'Senha'}
            autoComplete={mode === 'cadastro' ? 'new-password' : 'current-password'}
            required
            minLength={mode === 'cadastro' ? 8 : undefined}
          />
        </Field>
        {mode === 'cadastro' && (
          <label className="cb-terms">
            <input type="checkbox" name="terms" />
            <span className="cb-box" aria-hidden>
              <Check size={12} strokeWidth={3} />
            </span>
            <span>
              Aceito os <Link href="/termos">termos</Link> e a{' '}
              <Link href="/privacidade">política de privacidade</Link>
            </span>
          </label>
        )}
        {error && (
          <p className="cb-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="cb-primary" disabled={busy !== ''}>
          {busy === 'form' && <span className="cb-spinner" aria-hidden />}
          {busy === 'form'
            ? 'Aguarde…'
            : mode === 'cadastro'
              ? 'Criar conta e continuar'
              : 'Entrar e continuar'}
        </button>
      </form>
    </div>
  )
}

function Field({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <label className="cb-field">
      <span aria-hidden>{icon}</span>
      {children}
    </label>
  )
}

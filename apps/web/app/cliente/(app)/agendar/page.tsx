'use client'

import { AppDialog } from '../../../../components/client-app/dialog'
import { DepositPix } from '../../../../components/client-app/deposit-pix'
import { deadlineText, noticeText } from '../../../../lib/client-app/cancel-note'
import { useChosenDiscount } from '../../../../components/client-app/voucher-cards'
import { VoucherToggle } from '../../../../components/client-app/voucher-toggle'
import { voucherDiscount, voucherFor } from '../../../../lib/client-app/voucher'
import {
  AddressSearch,
  placeText,
  type HomePlace,
} from '../../../../components/client-app/address-search'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Moon,
  QrCode,
  ShieldCheck,
  Store,
  Sun,
  Sunrise,
  Users,
  Wallet,
  House,
} from 'lucide-react'
import {
  book,
  loadAvailability,
  loadOpenDays,
  loadOwnPackages,
  loadPackages,
  reschedule,
  useClient,
} from '../../../../lib/client-app/store'
import {
  addDays,
  dateLabel,
  dayKey,
  durationLabel,
  effectivePrice,
  formatMoney,
  priceLabel,
} from '../../../../lib/client-app/format'
import type {
  Availability,
  OpenDays,
  Payment,
  Deposit,
  OwnPackage,
  SpacePackages,
} from '../../../../lib/client-app/types'
import { useClinic } from '../../../../components/client-app/use-clinic'
import {
  Avatar,
  Empty,
  PageHeader,
  depositOf,
  depositRefundNote,
} from '../../../../components/client-app/ui'
import { toast } from '../../../../components/client-app/toast'

const methods = [
  { value: 'local', label: 'Pagar no espaço', hint: 'No dia do atendimento', icon: Store },
  { value: 'pix', label: 'Pix', hint: 'Paga agora, na hora', icon: QrCode },
  { value: 'card', label: 'Cartão', hint: 'Paga agora, à vista', icon: CreditCard },
] as const

/** "" = no preference: the space gives the time to the first professional free. */
const ANY = ''
/** Stripe does not charge less than R$ 0,50. */
const MIN_ONLINE = 50

/** Times grouped by part of the day, like the space's own day: manhã, tarde, noite. */
const periods = [
  { label: 'Manhã', icon: Sunrise, has: (slot: string) => slot < '12:00' },
  { label: 'Tarde', icon: Sun, has: (slot: string) => slot >= '12:00' && slot < '18:00' },
  { label: 'Noite', icon: Moon, has: (slot: string) => slot >= '18:00' },
]
const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const monthOf = (value: string) => value.slice(0, 7)

type Stage = 'pro' | 'time' | 'pay' | 'review'
const stageTitles: Record<Stage, string> = {
  pro: 'Profissional',
  time: 'Horário',
  pay: 'Pagamento',
  review: 'Confirmar',
}

export default function BookingPage() {
  const router = useRouter()
  const { space } = useClient()
  const { clinic } = useClinic(space?.summary.slug ?? null)
  const [params, setParams] = useState<{
    service: string | null
    move: string | null
    pack: string | null
    /** A package she already has (0106): the visit uses one of its sessions. */
    own: string | null
  } | null>(null)
  const [owned, setOwned] = useState<OwnPackage | null>(null)
  const [packages, setPackages] = useState<SpacePackages | null>(null)
  const [professional, setProfessional] = useState<string | null>(null)
  // The day the client picked on the calendar; its times show only after the pick.
  const [chosenDay, setDay] = useState<string | null>(null)
  const [month, setMonth] = useState<string | null>(null)
  const [openDays, setOpenDays] = useState<{ key: string; data: OpenDays | null } | null>(null)
  const [time, setTime] = useState<string | null>(null)
  const [homeChoice, setHomeChoice] = useState(false)
  // Home visit (0098): the address picked in the Google search, with its map point.
  const [place, setPlace] = useState<HomePlace | null>(null)
  const [placeError, setPlaceError] = useState('')
  const placeInput = useRef<HTMLInputElement>(null)
  const [method, setMethod] = useState<Payment['method']>('local')
  const [amount, setAmount] = useState<'deposit' | 'full'>('deposit')
  // Before a new booking is sent, a dialog states the deposit and the cancellation rule.
  const [rulesOpen, setRulesOpen] = useState(false)
  const [availability, setAvailability] = useState<{
    key: string
    data: Availability | null
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [useVoucher, setUseVoucher] = useState(true)
  const [at, setAt] = useState<Stage>('time')
  const [done, setDone] = useState<{
    start: string
    confirmed: boolean
    who: string | null
    id?: string
    deposit?: Deposit | null
  } | null>(null)

  useEffect(() => {
    const search = new URLSearchParams(window.location.search)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL after hydration
    setParams({
      service: search.get('servico'),
      move: search.get('remarcar'),
      pack: search.get('pacote'),
      own: search.get('meu-pacote'),
    })
    // Nothing chosen (an old banner link, with its search): Serviços has the list.
    if (!['servico', 'pacote', 'meu-pacote', 'remarcar'].some((key) => search.get(key))) {
      const typed = search.get('busca')?.slice(0, 80)
      router.replace(`/cliente/servicos${typed ? `?q=${encodeURIComponent(typed)}` : ''}`)
    }
  }, [router])

  const slug = space?.summary.slug ?? null
  // Packages are booked as a whole: one choice, every session and service in it (ADR-044).
  useEffect(() => {
    if (!slug) return
    let active = true
    void loadPackages(slug).then((data) => {
      if (active) setPackages(data)
    })
    return () => {
      active = false
    }
  }, [slug])
  const ownId = params?.own ?? null
  useEffect(() => {
    if (!slug || !ownId) return
    let active = true
    void loadOwnPackages(slug).then((list) => {
      if (active) setOwned(list?.find((item) => item.id === ownId) ?? null)
    })
    return () => {
      active = false
    }
  }, [slug, ownId])
  const packId = params?.pack ?? null
  const pack = packId ? (packages?.packages.find((item) => item.id === packId) ?? null) : null
  const moving = space?.appointments.find((item) => item.id === params?.move) ?? null
  const ownPack = !moving && ownId && owned?.id === ownId ? owned : null
  // A package opens its visit with its first service.
  const chosenId =
    moving?.serviceId ??
    pack?.items[0]?.serviceId ??
    params?.service ??
    ownPack?.items.find((item) => item.left > 0)?.serviceId ??
    null
  const allServices = useMemo(() => clinic?.services ?? [], [clinic])
  const [discount] = useChosenDiscount(space?.vouchers ?? [])
  const service = allServices.find((item) => item.id === chosenId) ?? null
  const dates = (moving?.rentalDates ?? service?.rentalDates)?.filter(
    (value) => value >= dayKey(new Date()),
  )
  // Home visit (0095): only for a single service the space also does at the client's home.
  const homeOffer =
    !pack && !ownPack && !moving && chosenId && clinic?.homeService?.serviceIds.includes(chosenId)
      ? clinic.homeService
      : null
  // No studio (0186): the visit is always at home, so there is no place to choose.
  const homeOnly = homeOffer?.homeOnly === true
  const atHome = moving ? moving.atHome === true : Boolean(homeOffer && (homeChoice || homeOnly))
  const homeDays = atHome ? (clinic?.homeService?.days ?? null) : null
  // Days the calendar offers: the service's own dates (rental agenda) or the days the space
  // opens inside its booking window.
  const openKey = slug && chosenId ? `${slug}|${chosenId}` : null
  const openData = openDays && openDays.key === openKey ? openDays.data : undefined
  // [] while they load; if they cannot be loaded, the next 60 days (each day says if it is full).
  const open: string[] =
    dates ??
    (openData === undefined
      ? []
      : (openData?.days ??
        Array.from({ length: 60 }, (_, index) => dayKey(addDays(new Date(), index)))))
  const offered = homeDays
    ? open.filter((value) => homeDays.includes(new Date(`${value}T12:00:00`).getDay()))
    : open
  const picked = chosenDay && offered.includes(chosenDay) ? chosenDay : null
  // Before a pick, the first open day still tells who works and how it is paid.
  const day = picked ?? offered[0] ?? dayKey(new Date())
  // A combo she has books with the catalog combo's visit length.
  const visitPack = moving
    ? null
    : (pack?.id ?? (ownPack?.kind === 'combo' ? ownPack.catalogId : null))
  const key =
    slug && chosenId
      ? `${slug}|${chosenId}|${day}|${moving?.id ?? ''}|${visitPack ?? ''}|${atHome}`
      : null

  useEffect(() => {
    if (!slug || !chosenId || !openKey) return
    let active = true
    void loadOpenDays(slug, chosenId).then((data) => {
      if (active) setOpenDays({ key: openKey, data })
    })
    return () => {
      active = false
    }
  }, [slug, chosenId, openKey])

  useEffect(() => {
    if (!slug || !chosenId || !key) return
    let active = true
    void loadAvailability(slug, chosenId, day, moving?.id, visitPack ?? undefined, atHome).then(
      (data) => {
        if (active) setAvailability({ key, data })
      },
    )
    return () => {
      active = false
    }
  }, [slug, chosenId, day, moving?.id, key, visitPack, atHome])

  if (!space || !params) return null

  const current = availability && availability.key === key ? availability.data : undefined
  const team = current?.professionals ?? []
  // Rescheduling keeps the same professional; a single professional is chosen for the client.
  const agenda = moving
    ? (moving.professionalId ?? ANY)
    : current && !current.choose
      ? (team[0]?.id ?? ANY)
      : professional
  const slots = !current
    ? []
    : agenda === null
      ? []
      : agenda === ANY && team.length
        ? [...new Set(team.flatMap((item) => current.slots[item.id] ?? []))].sort()
        : (current.slots[agenda] ?? [])
  // Where a combo that pauses over the break ends, for this time.
  const endOf = (slot: string) =>
    (agenda === ANY && team.length ? team.map((item) => item.id) : [agenda ?? ''])
      .map((id) => current?.ends?.[id]?.[slot])
      .find(Boolean) ?? null
  // Calendar month: the picked day's, else the first open day's.
  const today = dayKey(new Date())
  const shownMonth = month ?? monthOf(picked ?? offered[0] ?? today)
  const firstMonth = monthOf(offered[0] ?? today)
  const lastMonth = monthOf(offered[offered.length - 1] ?? today)
  const monthStart = new Date(`${shownMonth}-01T12:00:00`)
  const calendar = (() => {
    const lead = monthStart.getDay()
    const length = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate()
    return Array.from({ length: Math.ceil((lead + length) / 7) * 7 }, (_, index) =>
      index < lead || index >= lead + length ? null : addDays(monthStart, index - lead),
    )
  })()
  const moveMonth = (direction: 1 | -1) =>
    setMonth(
      dayKey(new Date(monthStart.getFullYear(), monthStart.getMonth() + direction, 1, 12)).slice(
        0,
        7,
      ),
    )

  const leave = () => router.push(moving ? '/cliente/agenda' : '/cliente/servicos')

  const noDates = Boolean(
    chosenId &&
    service &&
    ((dates && dates.length === 0) || (openData && openData.days.length === 0)),
  )
  if (!done && !moving && !service)
    return !chosenId || (clinic && packages) ? (
      <div className="ca-page ca-done">
        <Empty title="Escolha um serviço para agendar">
          <Link className="ca-button" href="/cliente/servicos">
            Ver serviços
          </Link>
        </Empty>
      </div>
    ) : null

  if (noDates)
    return (
      <div className="ca-page ca-done">
        <span className="ca-done-mark">
          <CalendarClock size={30} aria-hidden />
        </span>
        <h1>Ainda não há datas disponíveis</h1>
        <p className="ca-lead">
          {pack?.name ?? service?.name} está sem datas disponíveis para agendamento. Consulte
          novamente mais tarde ou fale com o espaço.
        </p>
        <button className="ca-button" type="button" onClick={leave}>
          Voltar
        </button>
      </div>
    )

  if (done)
    return (
      <div className="ca-page ca-done">
        <span className="ca-done-mark">
          <Check size={30} aria-hidden />
        </span>
        <h1>
          {moving
            ? 'Horário remarcado'
            : done.deposit
              ? 'Falta o sinal'
              : done.confirmed
                ? 'Horário confirmado'
                : 'Pedido enviado'}
        </h1>
        <p className="ca-lead">
          {pack && !moving ? pack.name : (service?.name ?? moving?.serviceName)} ·{' '}
          {dateLabel(done.start)} às {done.start.slice(11, 16)}
          {endOf(done.start.slice(11, 16))
            ? ` até ${endOf(done.start.slice(11, 16))}, com pausa no intervalo`
            : ''}
          {done.who ? ` com ${done.who}` : ''}.
          {!done.confirmed &&
            !moving &&
            !done.deposit &&
            ' O espaço confirma em seguida e você recebe um aviso.'}
        </p>
        {done.deposit && done.id ? (
          <DepositPix slug={space.summary.slug} appointmentId={done.id} deposit={done.deposit} />
        ) : null}
        <Link
          className="ca-button"
          href={
            done.id
              ? `/cliente/agenda?horario=${done.id}`
              : moving
                ? `/cliente/agenda?horario=${moving.id}`
                : `/cliente/agenda?dia=${done.start.slice(0, 10)}`
          }
        >
          Ver na agenda
        </Link>
        <Link className="ca-link" href="/cliente">
          Voltar ao início
        </Link>
      </div>
    )

  // A session of her own package is already paid: nothing to charge.
  const priced =
    !ownPack &&
    (Boolean(pack) ||
      Boolean(service && service.priceType !== 'quote' && effectivePrice(service) > 0))
  // "A partir de" and "sob consulta": the space sets the amount at the visit, paid there.
  const variable = !pack && Boolean(service && service.priceType !== 'fixed')
  // A package is paid as a whole: its price, not the session's.
  // The travel fee joins the amount of a home visit.
  const homeFee = atHome && homeOffer ? homeOffer.feeCents : 0
  const fullPrice = pack
    ? pack.priceCents
    : service && priced
      ? effectivePrice(service) + homeFee
      : 0
  const voucher =
    service && priced && !pack && !moving
      ? voucherFor(
          // The discount she switched on in the list wins over the best one.
          discount ? [discount] : space.vouchers,
          service,
          effectivePrice(service),
          picked,
        )
      : null
  const applied = voucher && useVoucher ? voucher : null
  const price =
    applied && service ? fullPrice - voucherDiscount(applied, effectivePrice(service)) : fullPrice
  // Covered by the voucher (or below Stripe's minimum): nothing to pay ahead.
  const free = Boolean(applied) && price < MIN_ONLINE
  const packApp = Boolean(pack && packages?.payment.app)
  const packClinic = Boolean(pack && (packages?.payment.clinic ?? true))
  const start = picked && time ? `${picked}T${time}` : null
  // Deposit of this service (ADR-042), in the app (Stripe) or by the space's own Pix.
  const depositRule = !moving && priced && !pack && !free ? (current?.deposit ?? null) : null
  const depositCents =
    service && depositRule
      ? depositOf({ ...service, priceCents: price, promoPriceCents: null }, null, {
          percent: depositRule.percent,
          cents: depositRule.cents,
        })
      : null
  const depositOnline = Boolean(depositRule?.online)
  const depositPix = Boolean(depositRule && !depositRule.online && depositRule.pix)
  // Paying only the deposit online needs at least R$ 0,50; below that it is the full price.
  // "A partir de": only the deposit can be paid ahead, the final price comes at the visit.
  const fromDeposit =
    !pack && service?.priceType === 'from' && depositOnline && (depositCents ?? 0) >= MIN_ONLINE
  const payAmount: 'deposit' | 'full' =
    fromDeposit || (depositOnline && (depositCents ?? 0) >= MIN_ONLINE && amount === 'deposit')
      ? 'deposit'
      : 'full'
  // Pix/card only when the space accepts payments in the app; otherwise it is paid there.
  const payInApp = pack
    ? packApp
    : Boolean(priced && (!variable || fromDeposit) && !free && current?.inAppPayments && !moving)
  // A service with a deposit in the app (or a package only paid in the app) cannot be left for
  // the day: Pix or card now.
  const payMethod: Payment['method'] =
    (depositOnline || (pack && !packClinic)) && method === 'local' ? 'pix' : method
  const payNow =
    payMethod === 'local'
      ? depositPix
        ? (depositCents ?? 0)
        : 0
      : payAmount === 'deposit'
        ? (depositCents ?? 0)
        : price
  const showPay = Boolean(start && (payInApp || depositPix || pack))
  // The last moment to cancel with no cost, from this service's rule, and what is paid ahead.
  const noticeMinutes = current?.cancelNoticeMinutes
  const cancelDeadline =
    start && noticeMinutes != null
      ? new Date(Date.parse(`${start}:00-03:00`) - noticeMinutes * 60_000).toISOString()
      : null
  const moneyAhead = payNow
  const latePercent = space?.policy?.retention?.lateChangePercent ?? 0
  // What the space keeps if she cancels after the deadline (never more than the deposit).
  const keptCents = depositPix && depositCents ? Math.round((depositCents * latePercent) / 100) : 0
  const lossRule = latePercent > 0 && (depositPix ? keptCents > 0 : moneyAhead > 0 && payInApp)
  const flow: Stage[] = [
    ...(current?.choose && !moving ? (['pro'] as Stage[]) : []),
    'time',
    ...(payInApp || depositPix || pack ? (['pay'] as Stage[]) : []),
    'review',
  ]
  // A step the client cannot be on yet falls back to the first one still open.
  const view: Stage =
    (at === 'time' || at === 'pay' || at === 'review') && agenda === null
      ? 'pro'
      : (at === 'pay' || at === 'review') && !start
        ? 'time'
        : flow.includes(at)
          ? at
          : 'time'
  const position = flow.indexOf(view)
  const ready = view === 'pro' ? agenda !== null : view === 'time' ? Boolean(start) : true
  // Before the first step comes where she chose: the services, or her agenda when moving.
  const back = () => (position > 0 ? setAt(flow[position - 1]) : leave())
  const reachable = (stage: Stage) =>
    stage === 'pro' ? Boolean(service) : stage === 'time' ? agenda !== null : Boolean(start)

  async function confirm() {
    if (!start || !space) return
    if (atHome && !moving && !place) {
      setAt('time')
      setPlaceError('Informe seu endereço e escolha uma opção da lista para continuar.')
      return
    }
    setBusy(true)
    if (moving) {
      const failure = await reschedule(space.summary.slug, moving.id, start)
      setBusy(false)
      if (failure) return toast.error('Não foi possível remarcar', failure)
      toast.success('Horário remarcado')
      return setDone({
        start,
        // Moving a home visit sends it back to the space for approval (0099).
        confirmed: moving.status === 'confirmed' && !moving.atHome,
        who: moving.professionalName,
      })
    }
    if (!service) return setBusy(false)
    const result = await book(
      space.summary.slug,
      { serviceId: service.id, professionalId: agenda || null, start },
      payInApp ? payMethod : 'local',
      payAmount,
      pack?.id ?? null,
      atHome && place ? placeText(place) : null,
      atHome && place ? { lat: place.match.lat, lng: place.match.lng } : null,
      ownPack?.id ?? null,
      applied?.id ?? null,
    )
    setBusy(false)
    if (result.error) {
      toast.error('Não foi possível agendar', result.error)
      // The slot list is stale: fetch it again.
      setAvailability(null)
      setTime(null)
      setAt('time')
      return
    }
    // Pix/card in the app: straight to the Stripe page; the agenda shows the result.
    if (result.paymentUrl) {
      window.location.assign(result.paymentUrl)
      return
    }
    const who = team.find((item) => item.id === agenda)?.name ?? null
    toast.success(
      result.status === 'confirmed' ? 'Horário confirmado' : 'Pedido enviado',
      `${service.name} · ${dateLabel(start)} às ${time}`,
    )
    setDone({
      start,
      confirmed: result.status === 'confirmed',
      who,
      id: result.id,
      deposit: result.deposit ?? null,
    })
  }

  return (
    <div className="ca-page ca-booking">
      <PageHeader title={moving ? 'Remarcar horário' : 'Agendar'} kicker={space.summary.name} />

      <ol className="ca-stepper" aria-label="Etapas do agendamento">
        {flow.map((stage, index) => {
          const state = index < position ? 'done' : index === position ? 'current' : 'next'
          return (
            <li key={stage} data-state={state}>
              <button
                type="button"
                disabled={state === 'next' || !reachable(stage)}
                aria-current={state === 'current' ? 'step' : undefined}
                onClick={() => setAt(stage)}
              >
                <span>{state === 'done' ? <Check size={14} aria-hidden /> : index + 1}</span>
                <small>{stageTitles[stage]}</small>
              </button>
            </li>
          )
        })}
      </ol>

      {(service || moving) && (
        <div className="ca-picked">
          <span>
            <small>
              {moving
                ? 'Remarcando'
                : ownPack
                  ? 'Sessão do seu pacote'
                  : pack
                    ? pack.kind === 'combo'
                      ? 'Combo'
                      : 'Pacote'
                    : 'Serviço'}
            </small>
            <strong>{pack ? pack.name : (service?.name ?? moving?.serviceName)}</strong>
            <em>
              {pack
                ? `${pack.sessions} sessões · ${formatMoney(pack.priceCents)} · 1ª sessão agora · `
                : ownPack
                  ? `${ownPack.name} · já pago · `
                  : service
                    ? `${priceLabel(service)} · `
                    : ''}
              {durationLabel(
                (pack ? (pack.durationMinutes ?? current?.durationMinutes) : null) ??
                  service?.durationMinutes ??
                  moving?.durationMinutes ??
                  0,
              )}
              {moving?.professionalName ? ` · com ${moving.professionalName}` : ''}
            </em>
          </span>
          {!moving && !ownPack && (
            <Link href="/cliente/servicos" className="ca-link">
              Trocar
            </Link>
          )}
        </div>
      )}

      {service?.bookingMode === 'manual_release' && (
        <p className="ca-flag-note">
          <CalendarClock size={16} aria-hidden />
          Serviço com agenda específica: só aparecem os dias em que o espaço abre essa agenda.
        </p>
      )}

      {view === 'pro' && current?.choose && !moving && (
        <section className="ca-step ca-card-step" aria-label="Profissional">
          <header className="ca-step-head">
            <h2>Com quem?</h2>
            <p>Escolha uma profissional ou deixe o espaço decidir.</p>
          </header>
          <div className="ca-team" role="radiogroup" aria-label="Profissional">
            <button
              type="button"
              role="radio"
              aria-checked={professional === ANY}
              onClick={() => {
                setProfessional(ANY)
                setTime(null)
                setAt('time')
              }}
            >
              <span className="ca-team-any">
                <Users size={20} aria-hidden />
              </span>
              <strong>Sem preferência</strong>
              <small>Primeira livre</small>
            </button>
            {team.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={professional === item.id}
                onClick={() => {
                  setProfessional(item.id)
                  setTime(null)
                  setAt('time')
                }}
              >
                <Avatar name={item.name} photo={item.photoUrl} size={58} />
                <strong>{item.name}</strong>
                <small>{item.role ?? `${current.slots[item.id]?.length ?? 0} horários`}</small>
              </button>
            ))}
          </div>
        </section>
      )}

      {view === 'time' && agenda !== null && (
        <section className="ca-step ca-card-step" aria-label="Dia e horário">
          <header className="ca-step-head">
            <h2>{picked ? 'Que horas?' : 'Que dia?'}</h2>
            <p>
              {picked ? 'Escolha um horário livre.' : 'Só aparecem os dias em que o espaço atende.'}
            </p>
          </header>
          {homeOffer && (
            <>
              <div className="ca-amounts" role="radiogroup" aria-label="Onde será o atendimento">
                {(homeOnly ? [true] : [false, true]).map((home) => (
                  <button
                    key={String(home)}
                    type="button"
                    role="radio"
                    aria-checked={homeOnly || homeChoice === home}
                    onClick={() => {
                      setHomeChoice(home)
                      setDay(null)
                      setMonth(null)
                      setTime(null)
                    }}
                  >
                    <i className="ca-radio" aria-hidden />
                    {home ? <House size={20} aria-hidden /> : <Store size={20} aria-hidden />}
                    <span>
                      <strong>{home ? 'Na minha casa' : 'No espaço'}</strong>
                      <small>
                        {!home
                          ? space.summary.name
                          : homeOffer.feeCents
                            ? `Deslocamento ${formatMoney(homeOffer.feeCents)}`
                            : 'Sem taxa de deslocamento'}
                      </small>
                    </span>
                  </button>
                ))}
              </div>
              {(homeChoice || homeOnly) && (
                <AddressSearch
                  ref={placeInput}
                  value={place}
                  error={placeError}
                  onChange={(value) => {
                    setPlace(value)
                    if (value) setPlaceError('')
                  }}
                />
              )}
            </>
          )}
          {current && !current.choose && team[0] && !moving && (
            <p className="ca-with">
              <Avatar name={team[0].name} photo={team[0].photoUrl} size={30} /> Com{' '}
              <strong>{team[0].name}</strong>
            </p>
          )}
          {!picked ? (
            <div className="ca-calendar ca-book-calendar">
              <header>
                <button
                  type="button"
                  className="ca-icon-button"
                  aria-label="Mês anterior"
                  disabled={shownMonth <= firstMonth}
                  onClick={() => moveMonth(-1)}
                >
                  <ChevronLeft size={18} aria-hidden />
                </button>
                <strong>
                  {monthStart.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
                </strong>
                <button
                  type="button"
                  className="ca-icon-button"
                  aria-label="Próximo mês"
                  disabled={shownMonth >= lastMonth}
                  onClick={() => moveMonth(1)}
                >
                  <ChevronRight size={18} aria-hidden />
                </button>
              </header>
              <div
                className="ca-cal-grid"
                role="group"
                aria-label="Dia"
                aria-busy={openData === undefined && !dates}
              >
                {weekdays.map((label) => (
                  <span key={label} className="ca-cal-head">
                    {label}
                  </span>
                ))}
                {calendar.map((date, index) => {
                  if (!date) return <span key={`blank-${index}`} aria-hidden />
                  const value = dayKey(date)
                  const free = offered.includes(value)
                  return (
                    <button
                      key={value}
                      type="button"
                      disabled={!free}
                      data-out={!free || undefined}
                      data-today={value === today || undefined}
                      aria-label={`${dateLabel(value)}${free ? '' : ', sem atendimento'}`}
                      onClick={() => {
                        setDay(value)
                        setTime(null)
                      }}
                    >
                      {date.getDate()}
                      {free && <i />}
                    </button>
                  )
                })}
              </div>
              {openData === undefined && !dates ? (
                <p className="ca-cal-note" role="status">
                  Buscando os dias livres…
                </p>
              ) : !offered.length ? (
                <p className="ca-cal-note">O espaço não tem dias livres para agendar agora.</p>
              ) : (
                <p className="ca-cal-note">
                  <i aria-hidden /> Dias com atendimento
                  {openData ? ` · até ${dateLabel(openData.lastDate, 'short')}` : ''}
                </p>
              )}
            </div>
          ) : (
            <>
              <div className="ca-day-picked">
                <CalendarDays size={18} aria-hidden />
                <strong>{dateLabel(picked)}</strong>
                <button
                  type="button"
                  className="ca-link"
                  onClick={() => {
                    setMonth(monthOf(picked))
                    setDay(null)
                    setTime(null)
                  }}
                >
                  Trocar dia
                </button>
              </div>
              {current === undefined ? (
                <div className="ca-slots-loading" role="status">
                  <p>
                    <span className="ca-dots" aria-hidden>
                      <i />
                      <i />
                      <i />
                    </span>
                    Buscando horários livres de {dateLabel(picked, 'short')}…
                  </p>
                  <div className="ca-times" aria-hidden>
                    {Array.from({ length: 8 }, (_, index) => (
                      <span
                        key={index}
                        className="ca-skeleton ca-time-skeleton"
                        style={{ animationDelay: `${index * 70}ms` }}
                      />
                    ))}
                  </div>
                </div>
              ) : current === null ? (
                <p className="ca-muted">Não foi possível buscar os horários. Tente de novo.</p>
              ) : slots.length ? (
                <>
                  {periods
                    .map((period) => ({
                      ...period,
                      items: slots.filter((slot) => period.has(slot)),
                    }))
                    .filter((period) => period.items.length)
                    .map(({ label, icon: Icon, items }) => (
                      <div key={label} className="ca-period">
                        <p className="ca-period-head">
                          <Icon size={16} aria-hidden /> {label}
                          <small>
                            {items.length} {items.length === 1 ? 'horário' : 'horários'}
                          </small>
                        </p>
                        <div className="ca-times" role="group" aria-label={`Horários da ${label}`}>
                          {items.map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              aria-pressed={slot === time}
                              onClick={() => setTime(slot)}
                            >
                              {slot}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  {time && endOf(time) ? (
                    <p className="ca-flag-note">
                      <Clock size={16} aria-hidden />
                      Das {time} às {endOf(time)}, com pausa no intervalo do espaço.
                    </p>
                  ) : null}
                </>
              ) : (
                <p className="ca-muted">Sem horários livres neste dia. Escolha outro dia.</p>
              )}
            </>
          )}
        </section>
      )}

      {view === 'pay' && showPay && (
        <section className="ca-step ca-card-step" aria-label="Pagamento">
          <header className="ca-step-head">
            <h2>Pagamento</h2>
            <p>
              {pack
                ? `Pacote ${pack.name} · ${formatMoney(pack.priceCents)} por ${pack.sessions} sessões.`
                : depositRule
                  ? 'Este serviço pede um sinal para reservar o horário.'
                  : 'Escolha como prefere pagar.'}
            </p>
          </header>

          {depositOnline && depositCents ? (
            <>
              <p className="ca-pay-divider">
                <span>Quanto pagar agora</span>
              </p>
              <div className="ca-amounts" role="radiogroup" aria-label="Quanto pagar agora">
                {depositCents >= MIN_ONLINE && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={payAmount === 'deposit'}
                    onClick={() => setAmount('deposit')}
                  >
                    <i className="ca-radio" aria-hidden />
                    <ShieldCheck size={20} aria-hidden />
                    <span>
                      <strong>Só o sinal</strong>
                      <b>{formatMoney(depositCents)}</b>
                      <small>
                        {variable
                          ? 'O restante do valor final é pago no espaço, no dia.'
                          : `Restante de ${formatMoney(price - depositCents)} no espaço, no dia.`}
                      </small>
                    </span>
                  </button>
                )}
                {!variable && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={payAmount === 'full'}
                    onClick={() => setAmount('full')}
                  >
                    <i className="ca-radio" aria-hidden />
                    <Wallet size={20} aria-hidden />
                    <span>
                      <strong>Tudo agora</strong>
                      <b>{formatMoney(price)}</b>
                      <small>Nada a pagar no dia.</small>
                    </span>
                  </button>
                )}
              </div>
            </>
          ) : null}

          {payInApp && (
            <p className="ca-pay-divider">
              <span>Forma de pagamento</span>
            </p>
          )}
          {payInApp && (
            <div className="ca-methods" role="radiogroup" aria-label="Forma de pagamento">
              {methods
                .filter(
                  ({ value }) => !((depositOnline || (pack && !packClinic)) && value === 'local'),
                )
                .map(({ value, label, hint, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={payMethod === value}
                    onClick={() => setMethod(value)}
                  >
                    <i className="ca-radio" aria-hidden />
                    <Icon size={20} aria-hidden />
                    <span>
                      <strong>{label}</strong>
                      <small>
                        {pack && value === 'local'
                          ? 'Parcele com a equipe'
                          : pack
                            ? 'À vista, agora'
                            : hint}
                      </small>
                    </span>
                  </button>
                ))}
            </div>
          )}
          {payInApp && payMethod !== 'local' && (
            <p className="ca-note">
              Pix e cartão abrem a página segura da Stripe. O horário fica guardado por 30 minutos
              até o pagamento.
            </p>
          )}
        </section>
      )}

      {view === 'review' && start && (
        <section className="ca-step ca-card-step ca-review-step" aria-label="Confirmar">
          <header className="ca-step-head">
            <h2>Confira e confirme</h2>
          </header>
          <dl className="ca-review">
            <div>
              <dt>{pack ? 'Pacote' : 'Serviço'}</dt>
              <dd>{pack ? pack.name : (service?.name ?? moving?.serviceName)}</dd>
            </div>
            {ownPack && (
              <div>
                <dt>Pacote</dt>
                <dd>{ownPack.name} · sessão já paga</dd>
              </div>
            )}
            {(moving?.professionalName ?? team.find((item) => item.id === agenda)?.name) && (
              <div>
                <dt>Com</dt>
                <dd>{moving?.professionalName ?? team.find((item) => item.id === agenda)?.name}</dd>
              </div>
            )}
            {agenda === ANY && current?.choose && !moving && (
              <div>
                <dt>Com</dt>
                <dd>Primeira profissional livre</dd>
              </div>
            )}
            <div>
              <dt>Quando</dt>
              <dd>
                {dateLabel(start)} às {time}
                {time && endOf(time) ? ` · até ${endOf(time)}, com pausa no intervalo` : ''}
              </dd>
            </div>
            {atHome && (
              <div>
                <dt>Onde</dt>
                <dd>Em casa · {moving ? moving.homeAddress : place ? placeText(place) : ''}</dd>
              </div>
            )}
            {homeFee > 0 && (
              <div>
                <dt>Deslocamento</dt>
                <dd>
                  {formatMoney(homeFee)}
                  {service?.priceType === 'quote' ? ' + serviço' : ' (já no valor)'}
                </dd>
              </div>
            )}
            {(priced || variable) && !moving && (
              <div>
                <dt>Valor</dt>
                <dd>
                  {variable && service
                    ? priceLabel(
                        service.priceType === 'from'
                          ? {
                              ...service,
                              priceCents: effectivePrice(service) + homeFee,
                              promoPriceCents: null,
                            }
                          : service,
                      )
                    : formatMoney(price)}
                  {pack ? ` · ${pack.sessions} sessões` : ''}
                </dd>
              </div>
            )}
            {(priced || variable) && !moving && (
              <div>
                <dt>Pagamento</dt>
                <dd>
                  {payInApp && payMethod !== 'local'
                    ? `${methods.find((item) => item.value === payMethod)?.label}${payAmount === 'deposit' ? ' · só o sinal' : ''}`
                    : depositPix
                      ? 'Sinal por Pix'
                      : atHome
                        ? 'No dia, depois que o espaço aprovar'
                        : 'No espaço, no dia'}
                </dd>
              </div>
            )}
            {priced && !moving && payNow > 0 && (
              <div className="ca-review-total">
                <dt>Agora</dt>
                <dd>{formatMoney(payNow)}</dd>
              </div>
            )}
            {priced && !moving && payNow > 0 && price > payNow && (
              <div>
                <dt>No dia</dt>
                <dd>
                  {variable ? 'A partir de ' : ''}
                  {formatMoney(price - payNow)}
                </dd>
              </div>
            )}
          </dl>
          {voucher && service && (
            <VoucherToggle
              voucher={voucher}
              baseCents={effectivePrice(service)}
              extraCents={homeFee}
              checked={useVoucher}
              onChange={setUseVoucher}
            />
          )}
          {!moving && variable && (
            <p className="ca-note">O valor final é definido pelo espaço no atendimento.</p>
          )}
          {!moving && !pack && payInApp && payMethod !== 'local' && (
            <p className="ca-note">{depositRefundNote(space?.policy?.retention, true)}</p>
          )}
          {depositPix && (
            <p className="ca-note">{depositRefundNote(space?.policy?.retention, false)}</p>
          )}
          <button
            type="button"
            className="ca-button"
            disabled={busy}
            onClick={() => (moving ? void confirm() : setRulesOpen(true))}
          >
            {busy
              ? 'Enviando…'
              : moving
                ? 'Remarcar'
                : payInApp && payMethod !== 'local'
                  ? `Ir para o pagamento · ${formatMoney(payNow)}`
                  : 'Confirmar agendamento'}{' '}
            <Check size={18} aria-hidden />
          </button>
        </section>
      )}

      <AppDialog
        open={rulesOpen && !moving && Boolean(start)}
        tone={lossRule ? 'warning' : 'info'}
        title="Antes de confirmar"
        busy={busy}
        onClose={() => setRulesOpen(false)}
        secondary={{ label: 'Voltar', onPress: () => setRulesOpen(false) }}
        primary={{
          label: busy
            ? 'Enviando…'
            : payInApp && payMethod !== 'local'
              ? `Confirmar e pagar · ${formatMoney(payNow)}`
              : 'Confirmar agendamento',
          onPress: () => {
            setRulesOpen(false)
            void confirm()
          },
        }}
      >
        <ul className="ca-dialog-rules">
          {service && start ? (
            <li>
              <small>Seu horário</small>
              <span>
                {service.name} · {dateLabel(start)} às {time}
              </span>
            </li>
          ) : null}
          {depositPix && depositCents ? (
            <li>
              <small>Sinal por Pix</small>
              <span>
                {formatMoney(depositCents)}, direto para o espaço. Depois de confirmar você recebe o
                código Pix. O restante
                {variable ? ' do valor final' : `, ${formatMoney(price - depositCents)},`} é pago no
                dia.
              </span>
            </li>
          ) : null}
          {payInApp && payMethod !== 'local' ? (
            <li>
              <small>Pagamento agora</small>
              <span>
                {formatMoney(payNow)} pelo app, por {payMethod === 'pix' ? 'Pix' : 'cartão'}.
                {payAmount === 'deposit' && price > payNow
                  ? ` O restante, ${formatMoney(price - payNow)}, é pago no dia.`
                  : ''}
              </span>
            </li>
          ) : null}
          {pack && !payInApp ? (
            <li>
              <small>Pacote</small>
              <span>
                O pacote é pago no espaço, onde dá para combinar o parcelamento. Aqui você só
                reserva a primeira sessão.
              </span>
            </li>
          ) : null}
          <li>
            <small>Cancelamento</small>
            <span>
              {space.policy && !space.policy.allowCancellation
                ? 'Este espaço não permite cancelar pelo app. Para cancelar, fale com o espaço.'
                : cancelDeadline
                  ? `Sem custo até ${deadlineText(cancelDeadline)} (${noticeText(current?.cancelNoticeMinutes ?? 0)} do horário).`
                  : 'Você pode cancelar pelo app.'}
            </span>
          </li>
          {moneyAhead ? (
            <li className={lossRule ? 'is-loss' : undefined}>
              <small>Depois do prazo</small>
              <span>
                {depositPix
                  ? keptCents > 0
                    ? `Se cancelar depois desse prazo, o espaço fica com ${formatMoney(keptCents)} do sinal. Se faltar sem avisar, também.`
                    : 'Se cancelar depois do prazo, o sinal é devolvido pela regra do espaço.'
                  : depositRefundNote(space?.policy?.retention, true)}
              </span>
            </li>
          ) : null}
        </ul>
      </AppDialog>

      {/* Choosing a service already moves on; the buttons appear once there is a choice. */}
      {view !== 'review' && (
        <nav className="ca-wizard-nav" aria-label="Etapas">
          <button type="button" className="ca-button ghost" onClick={back}>
            <ArrowLeft size={18} aria-hidden /> Voltar
          </button>
          <button
            type="button"
            className="ca-button"
            disabled={!ready}
            onClick={() => {
              if (view === 'time' && atHome && !moving && !place) {
                setPlaceError('Informe seu endereço e escolha uma opção da lista para continuar.')
                placeInput.current?.focus()
                placeInput.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                return
              }
              setAt(flow[position + 1] ?? 'review')
            }}
          >
            Continuar <ArrowRight size={18} aria-hidden />
          </button>
        </nav>
      )}
      {view === 'review' && (
        <button type="button" className="ca-button ghost ca-back" onClick={back}>
          <ArrowLeft size={18} aria-hidden /> Voltar
        </button>
      )}
    </div>
  )
}

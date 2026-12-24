'use client'

import { Button, Spinner } from '@heroui/react'
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Flower2,
  Layers,
  Moon,
  Pencil,
  Plus,
  TicketPercent,
  Sun,
  Sunrise,
  UserRound,
  UsersRound,
} from 'lucide-react'
import { useId, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  CheckboxField,
  DateInputField,
  SearchInput,
  SelectField,
  TextInputField,
} from '@/components/ui/fields'
import { formatBrPhone, toE164Phone } from '@/lib/phone'
import { holidaysBetween, shiftDate } from '@/lib/holidays'
import { professionalAvatar } from '@/components/onboarding/model'
import { dateBr, initials, money, shortDateBr } from '../business/format'
import { ClientAvatar } from '../client-photo'
import { voucherDiscount, type ClientVoucher } from '../clients/voucher-modal'
import { fitsAudience } from '../business/catalog-model'
import { ClinicApiError, type ClinicApi } from '../settings/clinic-api'
import { InviteClientActions } from '../clients/invite-client'
import { ContactPicker, inviteNameHint } from '../clients/contact-picker'
import { QuickModal } from '../quick-modal'
import { useRevealWarning } from '../use-reveal-warning'
import { clock, localDate, type BookingWarning } from './model'
import { PackageProgress, type ClientPackage } from '../business/package-progress'
import { BookingPackageSale } from './booking-package-sale'
import { showToast } from '@/components/ui/toast-notice'
import { useTourMode } from '@/lib/tour-mode'
import { TourSafeNote } from '../tour-safe-note'
import './complete-visit.css'

type Period = { start: string; end: string }
export type ClosureRow = {
  id: string
  professional_id: string | null
  starts_on: string
  ends_on: string
  kind: string
  note: string | null
}
export type BookingProfessional = {
  id: string
  display_name: string
  photo_url?: string | null
  gender?: string | null
}
type BookingClient = {
  id: string
  display_name: string
  contact_phone?: string | null
  photo_url?: string | null
  photo_large_url?: string | null
  account_photo?: boolean
  sex?: 'female' | 'male' | null
}

export type BookingOptions = {
  clients: BookingClient[]
  services: {
    id: string
    name: string
    category?: string | null
    audience?: string | null
    rental_dates?: string[] | null
    rental_hours?: Record<string, [number, number][]> | null
    duration_minutes: number
    price_cents?: number | null
    price_type?: string
  }[]
  canOpenClients?: boolean
  professionals: BookingProfessional[]
  timezone: string
}
export type WindowData = BookingOptions & {
  appointments: {
    id?: string
    client_name?: string
    service_name?: string
    client_photo_url?: string | null
    client_id: string
    starts_at: string
    ends_at: string
    status: string
    professional_id?: string | null
  }[]
  weeklyAvailability: { weekday: number; is_available: boolean; periods: Period[] }[]
  overrides: {
    local_date: string
    is_available: boolean
    periods: Period[]
    reason: string | null
  }[]
  closures?: ClosureRow[]
  location?: { city: string | null; state: string | null }
}

export const closureKinds: Record<string, string> = {
  vacation: 'Férias',
  collective_vacation: 'Férias coletivas',
  bereavement: 'Luto',
  maintenance: 'Manutenção',
  renovation: 'Reforma',
  sick_leave: 'Licença / atestado',
  training: 'Curso ou treinamento',
  event: 'Evento',
  other: 'Outro motivo',
}

type Step = 'client' | 'service' | 'professional' | 'when' | 'review'
type PackOption = ClientPackage
type Slot = {
  conflicts?: WindowData['appointments']
  time: string
  state: 'free' | 'outside' | 'busy' | 'past'
}

const stepTitle: Record<Step, string> = {
  client: 'Para quem?',
  service: 'Qual serviço?',
  professional: 'Com quem?',
  when: 'Dia e horário',
  review: 'Confirme o agendamento',
}

function minutes(value: string) {
  const [hour, minute] = value.split(':').map(Number)
  return hour * 60 + minute
}
function hhmm(total: number) {
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}
function weekdayOf(date: string) {
  return new Date(`${date}T12:00:00Z`).getUTCDay()
}
function mondayOf(date: string) {
  const weekday = weekdayOf(date)
  return shiftDate(date, weekday === 0 ? -6 : 1 - weekday)
}

/** The space's hours on a date: a special date wins over the week. */
function dayPeriods(data: WindowData, date: string) {
  const exception = data.overrides.find((item) => item.local_date.slice(0, 10) === date)
  const rule =
    exception ?? data.weeklyAvailability.find((item) => Number(item.weekday) === weekdayOf(date))
  return rule?.is_available ? rule.periods : []
}

function closureOn(data: WindowData, date: string, professionalId: string) {
  return (data.closures ?? []).find(
    (item) =>
      item.starts_on <= date &&
      item.ends_on >= date &&
      (item.professional_id === null || item.professional_id === professionalId),
  )
}

/**
 * Start times in blocks of the service (up to 1h), from 2h before opening to 4h after closing.
 * Times outside the hours, taken or already gone stay visible but marked: the manager may still
 * use them (chave mestra), the API asks for confirmation.
 */
export function buildSlots(
  data: WindowData,
  date: string,
  duration: number,
  professionalId: string,
  now = new Date(),
  rentalPeriods?: [number, number][],
): Slot[] {
  const periods = dayPeriods(data, date)
  const open = periods.length ? Math.min(...periods.map((item) => minutes(item.start))) : 8 * 60
  const close = periods.length ? Math.max(...periods.map((item) => minutes(item.end))) : 20 * 60
  const step = Math.min(60, Math.max(15, Math.round(Math.min(duration, 60) / 15) * 15))
  const first = Math.max(0, open - (periods.length ? 120 : 0))
  const last = close + (periods.length ? 240 : 0)
  const previousPeriods = dayPeriods(data, shiftDate(date, -1))
  const spillover = Math.max(
    0,
    ...previousPeriods.map((period) => minutes(period.end) + 240 - 1440),
  )
  const today = localDate(now, data.timezone)
  const nowClock = clock(now.toISOString(), data.timezone)
  function relativeMinutes(instant: string) {
    const localDay = localDate(instant, data.timezone)
    const days = (Date.parse(localDay) - Date.parse(date)) / 86400000
    return days * 1440 + minutes(clock(instant, data.timezone))
  }
  const taken = data.appointments
    .filter(
      (item) =>
        (item.status === 'scheduled' || item.status === 'confirmed') &&
        (!professionalId || !item.professional_id || item.professional_id === professionalId),
    )
    .map((item) => ({
      item,
      start: relativeMinutes(item.starts_at),
      end: relativeMinutes(item.ends_at),
    }))
  const starts = new Set<number>()
  if (rentalPeriods) {
    // A rental without a set time covers the whole day: the space's own range still applies, so
    // the middle of the night is never offered.
    for (const [from, to] of rentalPeriods)
      for (let start = from; start + duration <= to; start += step)
        if (start >= first && start + duration <= last) starts.add(start)
  } else {
    for (let start = 0; start + duration <= spillover; start += step) starts.add(start)
    for (let start = first; start < 1440 && start + duration <= last; start += step)
      starts.add(start)
  }
  const slots: Slot[] = []
  for (const start of [...starts].sort((a, b) => a - b)) {
    const end = start + duration
    const time = hhmm(start)
    const inside = periods.some((item) => minutes(item.start) <= start && minutes(item.end) >= end)
    const conflicts = taken.filter((item) => item.start < end && item.end > start)
    slots.push({
      time,
      ...(conflicts.length ? { conflicts: conflicts.map((row) => row.item) } : {}),
      state:
        date < today || (date === today && time < nowClock)
          ? 'past'
          : conflicts.length
            ? 'busy'
            : inside
              ? 'free'
              : 'outside',
    })
  }
  return slots
}

function durationLabel(value: number) {
  return value < 60
    ? `${value} min`
    : `${Math.floor(value / 60)}h${String(value % 60).padStart(2, '0')}`
}

function Face({ name, photo, size = 44 }: { name: string; photo?: string | null; size?: number }) {
  return (
    <span className="bk-face" style={{ width: size, height: size }} aria-hidden>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- public team photo
        <img src={photo} alt="" />
      ) : (
        initials(name)
      )}
    </span>
  )
}

/**
 * "Novo agendamento" in steps, one decision per screen: on a phone nothing needs typing — the
 * client can be picked from the recent ones, the time is a tap on a block that fits the service.
 */
export function BookingModal({
  api,
  isOpen,
  onOpenChange,
  options,
  initialDate,
  initialClientId,
  onCreated,
}: {
  api: ClinicApi
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  /** Lists already loaded by the agenda; fetched here when missing. */
  options?: BookingOptions | null
  /** YYYY-MM-DD to start on. */
  initialDate?: string
  /** Opens with this client already chosen (from the client's record). */
  initialClientId?: string
  onCreated: (message: string) => void
}) {
  const touring = useTourMode()
  const [step, setStep] = useState<Step>('client')
  const [clientId, setClientId] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [professionalId, setProfessionalId] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [conflict, setConflict] = useState<Slot | null>(null)
  const [accepted, setAccepted] = useState<{ key: string; ids: string[] } | null>(null)
  const [stripStart, setStripStart] = useState('')
  const [query, setQuery] = useState('')
  const [serviceQuery, setServiceQuery] = useState('')
  const [clientForm, setClientForm] = useState(false)
  const [newClients, setNewClients] = useState<BookingClient[]>([])
  const [agendaWindow, setAgendaWindow] = useState<{ key: string; data: WindowData } | null>(null)
  const [warnings, setWarnings] = useState<BookingWarning[]>([])
  const { attach: showOverride, ready: overrideSeen } = useRevealWarning(
    warnings.length ? warnings : null,
  )
  // Active packages of the chosen client for the chosen service; one session can pay the visit.
  const [packs, setPacks] = useState<PackOption[]>([])
  const [packsRound, setPacksRound] = useState(0)
  const [usePack, setUsePack] = useState(true)
  // "Agendar um pacote": sells one to the client inside the flow, then back to "Qual serviço?".
  const [selling, setSelling] = useState(false)
  const [voucherList, setVoucherList] = useState<{
    clientId: string
    items: ClientVoucher[]
  } | null>(null)
  const [voucherId, setVoucherId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const lists = agendaWindow?.data ?? options ?? null
  const clients = useMemo(() => {
    const existing = lists?.clients ?? []
    const ids = new Set(newClients.map((item) => item.id))
    return [...newClients, ...existing.filter((item) => !ids.has(item.id))]
  }, [lists, newClients])
  const today = localDate(new Date(), lists?.timezone)
  const professionals = useMemo(() => lists?.professionals ?? [], [lists])
  // One professional (or none): the agenda is the space's own, no "Com quem?" step.
  const asksProfessional = professionals.length > 1
  const steps: Step[] = asksProfessional
    ? ['client', 'service', 'professional', 'when', 'review']
    : ['client', 'service', 'when', 'review']
  const position = steps.indexOf(step)

  useEffect(() => {
    if (!isOpen) return
    // A day that already went by cannot be booked: it opens on today.
    const todayDate = localDate(new Date(), options?.timezone)
    const start = initialDate && initialDate >= todayDate ? initialDate : todayDate
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fresh flow each time it opens
    setStep(initialClientId ? 'service' : 'client')
    setClientId(initialClientId ?? '')
    setConflict(null)
    setAccepted(null)
    setServiceId('')
    setProfessionalId('')
    setDate(start)
    setTime('')
    setStripStart(mondayOf(start))
    // Fresh occupancy each time: an appointment may have been created since.
    setAgendaWindow(null)
    setPacks([])
    setUsePack(true)
    setSelling(false)
    setVoucherList(null)
    setVoucherId('')
    setQuery('')
    setServiceQuery('')
    setClientForm(false)
    setNewClients([])
    setWarnings([])
    setError('')
  }, [isOpen, initialDate, initialClientId, options?.timezone])

  // Two weeks of agenda around the strip: hours, special dates, closures and who is booked.
  const windowKey = stripStart
  useEffect(() => {
    if (!isOpen || !windowKey || agendaWindow?.key === windowKey) return
    let active = true
    void api
      .get<WindowData>('agenda', {
        from: new Date(`${shiftDate(windowKey, -1)}T00:00:00.000Z`).toISOString(),
        to: new Date(`${shiftDate(windowKey, 15)}T23:59:59.999Z`).toISOString(),
      })
      .then((data) => active && setAgendaWindow({ key: windowKey, data }))
      .catch(() => active && setError('Não foi possível carregar a agenda.'))
    return () => {
      active = false
    }
  }, [isOpen, windowKey, agendaWindow?.key, api])

  useEffect(() => {
    if (!professionals.length || asksProfessional || professionalId) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the only professional is implied
    setProfessionalId(professionals[0].id)
  }, [professionals, asksProfessional, professionalId])

  useEffect(() => {
    if (!isOpen || !clientId) return
    let active = true
    void api
      .get<{ packages: PackOption[] }>(`clients/${clientId}/packages`)
      .then((body) => active && setPacks(body.packages.filter((item) => item.status === 'active')))
      .catch(() => active && setPacks([]))
    return () => {
      active = false
    }
  }, [isOpen, clientId, api, packsRound])

  useEffect(() => {
    if (!isOpen || !clientId) return
    let active = true
    void api
      .get<{ vouchers: ClientVoucher[] }>(`clients/${clientId}/vouchers`)
      .then((body) => active && setVoucherList({ clientId, items: body.vouchers }))
      .catch(() => active && setVoucherList({ clientId, items: [] }))
    return () => {
      active = false
    }
  }, [api, clientId, isOpen])

  const client = clients.find((item) => item.id === clientId)
  const service = lists?.services.find((item) => item.id === serviceId)
  const person = professionals.find((item) => item.id === professionalId)
  const data = agendaWindow?.key === windowKey ? agendaWindow.data : null
  const strip = useMemo(
    () =>
      stripStart ? Array.from({ length: 14 }, (_, index) => shiftDate(stripStart, index)) : [],
    [stripStart],
  )
  const holidays = useMemo(
    () =>
      strip.length
        ? holidaysBetween(strip[0], strip[13], {
            state: data?.location?.state,
            city: data?.location?.city,
          })
        : [],
    [strip, data?.location?.state, data?.location?.city],
  )
  // A package of this client that covers the chosen service. "sessions": that service needs a
  // session left. Combo: each visit does every service of the combo (one session of the whole).
  const pack = packs
    .map((item) => {
      const covers = item.items?.length
        ? item.items.some((entry) => entry.serviceId === serviceId)
        : item.serviceId === serviceId
      const line = item.items?.find((entry) => entry.serviceId === serviceId)
      const left = !covers
        ? 0
        : item.kind === 'combo' || !item.items?.length
          ? item.left
          : (line?.left ?? 0)
      return { ...item, left }
    })
    .find((item) => item.left > 0)
  const comboMinutes =
    usePack && pack?.kind === 'combo' && pack.durationMinutes ? pack.durationMinutes : null
  const selectableServices =
    lists?.services.filter(
      (item) =>
        fitsAudience(item.audience, client?.sex) &&
        (!item.rental_dates ||
          (initialDate
            ? item.rental_dates.includes(initialDate < today ? today : initialDate)
            : item.rental_dates.some((day) => day >= today))),
    ) ?? []
  // "Qual serviço?": searchable and split by category (the order of the first appearance).
  const serviceGroups = (() => {
    const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
    const needle = fold(serviceQuery)
    const groups = new Map<string, typeof selectableServices>()
    for (const item of selectableServices) {
      const category = item.category?.trim() || 'Outros'
      if (needle && !fold(`${item.name} ${category}`).includes(needle)) continue
      groups.set(category, [...(groups.get(category) ?? []), item])
    }
    return [...groups].sort(([a], [b]) =>
      a === 'Outros' ? 1 : b === 'Outros' ? -1 : a.localeCompare(b, 'pt-BR'),
    )
  })()
  const rentalServices = [
    service,
    ...(usePack && pack?.kind === 'combo'
      ? (pack.items ?? []).map((line) => lists?.services.find((item) => item.id === line.serviceId))
      : []),
  ].filter((item) => item?.rental_dates)
  const calendars = rentalServices
    .map((item) => item?.rental_dates)
    .filter((days): days is string[] => Array.isArray(days))
  const rentalDays = calendars.length
    ? calendars[0].filter((day) => calendars.every((days) => days.includes(day)))
    : null
  const rentalPeriods = rentalServices.reduce<[number, number][]>(
    (common, item) => {
      const windows = item?.rental_hours?.[date] ?? []
      return common.flatMap(([from, to]) =>
        windows.flatMap(([start, end]) => {
          const left = Math.max(from, start)
          const right = Math.min(to, end)
          return left < right ? [[left, right] as [number, number]] : []
        }),
      )
    },
    [[0, 1440]],
  )
  const slots =
    data && service && date && step === 'when'
      ? buildSlots(
          data,
          date,
          comboMinutes ?? Number(service.duration_minutes),
          professionalId,
          undefined,
          rentalDays ? rentalPeriods : undefined,
        )
      : []
  const validVouchers =
    service?.price_type === 'fixed' &&
    Number(service.price_cents) > 0 &&
    voucherList?.clientId === clientId
      ? voucherList.items.filter(
          (item) =>
            item.status === 'available' &&
            item.expires_on >= date &&
            // "Serviço grátis" only for its own service.
            (item.discount_type !== 'service' || item.service_id === serviceId),
        )
      : []
  const chosenVoucher = validVouchers.find((item) => item.id === voucherId)
  const recent = useMemo(() => {
    const seen = new Set<string>()
    const source = [...(agendaWindow?.data.appointments ?? [])].sort((left, right) =>
      right.starts_at.localeCompare(left.starts_at),
    )
    const result: BookingClient[] = []
    for (const item of source) {
      if (seen.has(item.client_id)) continue
      seen.add(item.client_id)
      const found = clients.find((entry) => entry.id === item.client_id)
      if (found) result.push(found)
      if (result.length === 8) break
    }
    return result
  }, [agendaWindow, clients])
  const filtered = useMemo(() => {
    const needle = query.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
    const all = clients
    if (!needle) return all
    return all.filter((item) =>
      item.display_name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(needle),
    )
  }, [clients, query])

  function go(next: Step) {
    setStep(next)
    setWarnings([])
    setError('')
  }
  function advance() {
    const next = steps[position + 1]
    if (next) go(next)
  }
  function back() {
    const previous = steps[position - 1]
    if (previous) go(previous)
  }
  function pickDate(next: string) {
    setDate(next)
    setTime('')
    if (!strip.includes(next)) setStripStart(mondayOf(next))
  }

  async function save(event?: FormEvent, confirm = false) {
    event?.preventDefault()
    if (saving) return
    if (touring) {
      setError('Durante o tour nada é agendado de verdade. Saia do tour para marcar este horário.')
      return
    }
    if (!clientId || !serviceId || !date || !time) {
      setError('Escolha a cliente, o serviço, o dia e o horário.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await api.post('appointments', {
        clientId,
        serviceId,
        professionalId: professionalId || undefined,
        localStartsAt: `${date}T${time}`,
        ...(accepted?.key === [serviceId, professionalId, date, time].join('|')
          ? { confirmedOverlapIds: accepted.ids }
          : {}),
        confirmedWarnings: confirm ? warnings.map((warning) => warning.code) : [],
        ...(pack && usePack
          ? { clientPackageId: pack.id }
          : chosenVoucher
            ? { voucherId: chosenVoucher.id }
            : {}),
      })
      onOpenChange(false)
      onCreated(
        `${client?.display_name ?? 'Agendamento'} marcada para ${date.split('-').reverse().join('/')} às ${time}.`,
      )
    } catch (caught) {
      const body =
        caught instanceof ClinicApiError
          ? (caught.body as { warnings?: BookingWarning[]; error?: string })
          : null
      if (caught instanceof ClinicApiError && caught.status === 409 && body?.warnings)
        setWarnings(body.warnings)
      else if (body?.error === 'Equipment busy')
        setError('O aparelho já está em uso nesse horário. Escolha outro horário.')
      else if (body?.error === 'Equipment unavailable')
        setError(
          'O aparelho não está disponível durante este atendimento. Escolha outro dia de locação.',
        )
      else if (body?.error === 'Service audience mismatch')
        setError(
          'Este serviço não atende o sexo desta cliente. Confira o público do serviço e o cadastro.',
        )
      else if (body?.error === 'Voucher unavailable')
        setError(
          'O voucher não está disponível para este horário. Escolha outro ou retire o desconto.',
        )
      else if (body?.error === 'Outside manager booking window')
        setError(
          'O atendimento precisa caber entre 2 horas antes da abertura e 4 horas depois do fechamento.',
        )
      else setError('Não foi possível criar o agendamento.')
    } finally {
      setSaving(false)
    }
  }

  const dayHoliday = holidays.find((item) => item.date === date)
  const dayClosure = data ? closureOn(data, date, professionalId) : undefined
  const groups = [
    { label: 'Manhã', icon: Sunrise, items: slots.filter((slot) => slot.time < '12:00') },
    {
      label: 'Tarde',
      icon: Sun,
      items: slots.filter((slot) => slot.time >= '12:00' && slot.time < '18:00'),
    },
    { label: 'Noite', icon: Moon, items: slots.filter((slot) => slot.time >= '18:00') },
  ].filter((group) => group.items.length)

  const booking = (
    <QuickModal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      size="lg"
      className="bk"
      title="Novo agendamento"
      subtitle={
        <span className="bk-progress" aria-label={`Etapa ${position + 1} de ${steps.length}`}>
          {steps.map((item, index) => (
            <i
              key={item}
              data-done={index < position || undefined}
              data-now={index === position || undefined}
            />
          ))}
          <span>{stepTitle[step]}</span>
        </span>
      }
      footer={
        <>
          {position > 0 ? (
            <Button variant="ghost" className="qm-foot-start" onPress={back}>
              <ChevronLeft size={17} aria-hidden /> Voltar
            </Button>
          ) : (
            <Button variant="secondary" onPress={() => onOpenChange(false)}>
              Cancelar
            </Button>
          )}
          {step === 'review' ? (
            warnings.length ? (
              <Button
                isDisabled={saving || !overrideSeen}
                onPress={() => void save(undefined, true)}
              >
                {saving ? 'Confirmando…' : 'Entendi, agendar mesmo assim'}
              </Button>
            ) : (
              <Button isDisabled={saving || touring} onPress={() => void save()}>
                <Check size={17} aria-hidden />{' '}
                {saving ? 'Verificando…' : touring ? 'Agendar (desligado no tour)' : 'Agendar'}
              </Button>
            )
          ) : step === 'when' ? (
            <Button isDisabled={!time} onPress={advance}>
              Continuar <ChevronRight size={17} aria-hidden />
            </Button>
          ) : null}
        </>
      }
    >
      {touring ? <TourSafeNote /> : null}
      {!lists && !error ? (
        <div className="ws-loading" role="status">
          <Spinner size="sm" aria-hidden /> Carregando…
        </div>
      ) : null}

      {lists && step === 'client' ? (
        <div className="bk-step">
          {lists.canOpenClients ? (
            <Button
              className="bk-new-client"
              variant="secondary"
              onPress={() => setClientForm(true)}
            >
              <span aria-hidden>
                <Plus size={18} />
              </span>
              Novo cliente
            </Button>
          ) : null}
          <SearchInput
            ariaLabel="Buscar cliente"
            placeholder="Buscar pelo nome"
            value={query}
            onChange={setQuery}
            onEnter={() => {
              if (filtered.length === 1) {
                setClientId(filtered[0].id)
                setVoucherId('')
                advance()
              }
            }}
          />
          {!query && recent.length ? (
            <section className="bk-recent" aria-label="Clientes recentes">
              <h4>Recentes</h4>
              <div>
                {recent.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={item.id === clientId}
                    onClick={() => {
                      setClientId(item.id)
                      setVoucherId('')
                      advance()
                    }}
                  >
                    <ClientAvatar
                      name={item.display_name}
                      photoUrl={item.photo_url}
                      account={item.account_photo ? { api, clientId: item.id } : null}
                    />
                    <span>{item.display_name.split(' ')[0]}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          {filtered.length ? (
            <ul className="bk-list" aria-label="Clientes">
              {filtered.slice(0, 80).map((item) => (
                <li className="bk-client-row" key={item.id}>
                  <ClientAvatar
                    name={item.display_name}
                    photoUrl={item.photo_url}
                    largeUrl={item.photo_large_url}
                    account={item.account_photo ? { api, clientId: item.id } : null}
                    size="lg"
                    lazy
                    viewable
                  />
                  <button
                    type="button"
                    aria-pressed={item.id === clientId}
                    onClick={() => {
                      setClientId(item.id)
                      setVoucherId('')
                      advance()
                    }}
                  >
                    <span className="bk-client-copy">
                      <strong>{item.display_name}</strong>
                      {item.contact_phone ? (
                        <small>{formatBrPhone(item.contact_phone)}</small>
                      ) : null}
                    </span>
                    <ChevronRight size={17} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="bk-empty">
              <UserRound size={20} aria-hidden />
              {query ? 'Nenhuma cliente com esse nome.' : 'Nenhuma cliente cadastrada ainda.'}
            </p>
          )}
          {filtered.length > 80 ? (
            <p className="bk-hint">Mostrando 80 de {filtered.length}. Digite para refinar.</p>
          ) : null}
        </div>
      ) : null}

      {lists && step === 'service' && selling ? (
        <BookingPackageSale
          api={api}
          clientId={clientId}
          clientName={clients.find((item) => item.id === clientId)?.display_name ?? 'a cliente'}
          today={today}
          blockedServices={
            new Set(
              lists.services
                .filter((item) => !fitsAudience(item.audience, client?.sex))
                .map((item) => item.id),
            )
          }
          onBack={() => setSelling(false)}
          onSold={(message) => {
            setSelling(false)
            setPacksRound((value) => value + 1)
            showToast(message)
          }}
        />
      ) : null}
      {lists && step === 'service' && !selling && clientId ? (
        <button type="button" className="bk-sell-link" onClick={() => setSelling(true)}>
          <span aria-hidden>🎁</span>
          <span>
            <strong>Agendar um pacote</strong>
            <small>Ativar um pacote para a cliente e marcar as sessões</small>
          </span>
          <ArrowRight size={18} aria-hidden />
        </button>
      ) : null}
      {lists && step === 'service' && !selling && packs.some((item) => item.left > 0) ? (
        <section className="bk-packs" aria-label="Pacotes da cliente">
          <h4>Pacotes da cliente</h4>
          {packs
            .filter((item) => item.left > 0)
            .map((item) => {
              // Tapping the package books its next session: the first service still open.
              const first =
                item.kind === 'combo' || !item.items?.length
                  ? (item.items?.[0]?.serviceId ?? item.serviceId)
                  : (item.items.find((line) => line.left > 0)?.serviceId ?? item.serviceId)
              const offered = selectableServices.some((service) => service.id === first)
              return (
                <div key={item.id} className="bk-pack-card">
                  <PackageProgress
                    api={api}
                    item={item}
                    canCharge={item.remainingCents != null}
                    hideCharge
                    compact
                  />
                  <Button
                    className="bk-pack-book lx-laser"
                    isDisabled={!offered}
                    onPress={() => {
                      setServiceId(first)
                      setUsePack(true)
                      setVoucherId('')
                      setTime('')
                      advance()
                    }}
                  >
                    <CalendarPlus size={18} aria-hidden /> Agendar sessão {item.used + 1}/
                    {item.sessionsTotal}
                  </Button>
                </div>
              )
            })}
          <h4>Outros serviços</h4>
        </section>
      ) : null}
      {lists && step === 'service' && !selling ? (
        <div className="bk-service-picker">
          <SearchInput
            ariaLabel="Buscar serviço"
            placeholder="Buscar serviço ou categoria"
            value={serviceQuery}
            onChange={setServiceQuery}
          />
          {serviceGroups.map(([category, items]) => (
            <section className="bk-service-group" key={category} aria-label={category}>
              <h4 className="bk-service-category">
                <span>{category}</span>
                <small>{items.length}</small>
              </h4>
              <ul className="bk-list bk-services" aria-label={category}>
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={item.id === serviceId}
                      data-rental={item.rental_dates?.length ? true : undefined}
                      onClick={() => {
                        setServiceId(item.id)
                        if (item.rental_dates?.length && !item.rental_dates.includes(date))
                          pickDate(item.rental_dates[0])
                        setTime('')
                        advance()
                      }}
                    >
                      <span className="bk-icon">
                        <Flower2 size={18} aria-hidden />
                      </span>
                      <strong>
                        {item.name}
                        {item.rental_dates?.length ? (
                          <small className="rental-chip">
                            <Cpu size={13} aria-hidden /> Locação ·{' '}
                            {shortDateBr(item.rental_dates[0])}
                            {item.rental_dates.length > 1
                              ? ` +${item.rental_dates.length - 1}`
                              : ''}
                          </small>
                        ) : null}
                      </strong>
                      <span className="bk-service-meta">
                        <small>
                          <Clock size={13} aria-hidden /> {durationLabel(item.duration_minutes)}
                        </small>
                        {item.price_type === 'quote' ? (
                          <small>Sob consulta</small>
                        ) : item.price_cents != null ? (
                          <small>
                            {item.price_type === 'from' ? 'A partir de ' : ''}
                            {money(item.price_cents)}
                          </small>
                        ) : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {!serviceGroups.length ? (
            <p className="bk-empty">
              {serviceQuery
                ? 'Nenhum serviço com esse nome.'
                : 'Nenhum serviço disponível para agendar.'}
            </p>
          ) : null}
        </div>
      ) : null}

      {lists && step === 'professional' ? (
        <div className="bk-people" role="group" aria-label="Profissional">
          <button
            type="button"
            aria-pressed={!professionalId}
            onClick={() => {
              setProfessionalId('')
              setTime('')
              advance()
            }}
          >
            <span className="bk-face is-any" aria-hidden>
              <UsersRound size={22} />
            </span>
            <strong>Sem preferência</strong>
            <small>Quem estiver livre</small>
          </button>
          {professionals.map((item) => {
            const away = data ? closureOn(data, date, item.id) : undefined
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === professionalId}
                onClick={() => {
                  setProfessionalId(item.id)
                  setTime('')
                  advance()
                }}
              >
                <Face
                  name={item.display_name}
                  photo={professionalAvatar(item.photo_url, item.gender)}
                  size={64}
                />
                <strong>{item.display_name}</strong>
                {away?.professional_id ? (
                  <small className="is-away">{closureKinds[away.kind] ?? 'Ausente'}</small>
                ) : null}
              </button>
            )
          })}
        </div>
      ) : null}

      {lists && step === 'when' ? (
        <div className="bk-step">
          {pack?.kind === 'combo' && (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                setUsePack(!usePack)
                setTime('')
              }}
            >
              <Layers size={15} />
              {usePack ? 'Agendar somente este serviço' : 'Usar combo ' + pack.name}
            </Button>
          )}
          <div className="bk-strip-head">
            <strong>
              {new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(
                new Date(`${date || stripStart}T12:00:00`),
              )}
            </strong>
            {!rentalDays && (
              <div>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  aria-label="Semana anterior"
                  isDisabled={stripStart <= mondayOf(today)}
                  onPress={() => setStripStart(shiftDate(stripStart, -7))}
                >
                  <ChevronLeft size={17} />
                </Button>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  aria-label="Próxima semana"
                  onPress={() => setStripStart(shiftDate(stripStart, 7))}
                >
                  <ChevronRight size={17} />
                </Button>
              </div>
            )}
          </div>
          {rentalDays && (
            <p className="bk-hint">
              {rentalDays.length
                ? 'Dias com aparelho disponível'
                : 'Nenhuma locação programada para os serviços selecionados.'}
            </p>
          )}
          <div className="bk-strip lx-scroll" role="listbox" aria-label="Dia">
            {(rentalDays ?? strip)
              .filter((day) => day >= today)
              .map((day) => {
                const open = data ? dayPeriods(data, day).length > 0 : true
                const closure = data ? closureOn(data, day, professionalId) : undefined
                const holiday = holidays.find((item) => item.date === day)
                const value = new Date(`${day}T12:00:00`)
                return (
                  <button
                    key={day}
                    type="button"
                    role="option"
                    aria-selected={day === date}
                    data-closed={!open || closure ? true : undefined}
                    data-today={day === today || undefined}
                    aria-current={day === today ? 'date' : undefined}
                    title={holiday?.name ?? (closure ? closureKinds[closure.kind] : undefined)}
                    onClick={() => pickDate(day)}
                  >
                    <small>
                      {new Intl.DateTimeFormat('pt-BR', { weekday: 'short' })
                        .format(value)
                        .replace('.', '')}
                    </small>
                    <strong>
                      {rentalDays
                        ? value.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
                        : value.getDate()}
                    </strong>
                    {day === today ? <small>Hoje</small> : null}
                    {holiday || closure ? <i aria-hidden /> : null}
                  </button>
                )
              })}
          </div>
          {!rentalDays && (
            <DateInputField
              className="bk-date-more"
              label="Outra data"
              value={date}
              min={today}
              onChange={(next) => next && pickDate(next)}
            />
          )}
          {dayHoliday || dayClosure ? (
            <p className="bk-day-note">
              <CalendarDays size={16} aria-hidden />
              {[
                dayHoliday?.name,
                dayClosure
                  ? `${closureKinds[dayClosure.kind] ?? 'Fechado'}${dayClosure.professional_id ? ` de ${person?.display_name ?? 'quem atende'}` : ' — espaço fechado'}`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          ) : null}
          {!data ? (
            <div className="ws-loading" role="status">
              <Spinner size="sm" aria-hidden /> Carregando horários…
            </div>
          ) : (
            <>
              {data && !dayPeriods(data, date).length ? (
                <p className="bk-hint">
                  O espaço não abre neste dia. Os horários abaixo ficam fora do expediente.
                </p>
              ) : null}
              <p className="bk-legend" aria-label="Legenda dos horários">
                <span data-state="free">
                  <Check size={14} /> Disponível
                </span>
                <span data-state="outside">
                  <Moon size={14} /> Fora do expediente
                </span>
                <span data-state="busy">
                  <UsersRound size={14} /> Ocupado
                </span>
              </p>
              {groups.map((group) => (
                <section key={group.label} className="bk-slots" aria-label={group.label}>
                  <h4>
                    <group.icon size={15} aria-hidden /> {group.label}
                  </h4>
                  <div>
                    {group.items.map((slot) => (
                      <button
                        key={slot.time}
                        type="button"
                        data-state={slot.state}
                        aria-pressed={slot.time === time}
                        disabled={slot.state === 'past'}
                        aria-label={`${slot.time}${slot.state === 'outside' ? ', fora do expediente' : slot.state === 'busy' ? ', já ocupado' : slot.state === 'past' ? ', já passou' : ''}`}
                        onClick={() =>
                          slot.conflicts?.length ? setConflict(slot) : setTime(slot.time)
                        }
                      >
                        {slot.time}
                        {slot.state === 'busy' ? (
                          <UsersRound size={13} aria-hidden />
                        ) : slot.state === 'outside' ? (
                          <Moon size={13} aria-hidden />
                        ) : null}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </>
          )}
        </div>
      ) : null}

      {lists && step === 'review' ? (
        <div className="bk-review">
          <button type="button" onClick={() => go('client')}>
            <Face name={client?.display_name ?? '?'} size={44} />
            <span>
              <small>Cliente</small>
              <strong>{client?.display_name}</strong>
            </span>
            <Pencil size={15} aria-label="Trocar" />
          </button>
          <button type="button" onClick={() => go('service')}>
            <span className="bk-icon">
              <Flower2 size={18} aria-hidden />
            </span>
            <span>
              <small>Serviço</small>
              <strong>
                {service?.name} · {service?.duration_minutes} min
              </strong>
            </span>
            <Pencil size={15} aria-label="Trocar" />
          </button>
          {asksProfessional ? (
            <button type="button" onClick={() => go('professional')}>
              {person ? (
                <Face
                  name={person.display_name}
                  photo={professionalAvatar(person.photo_url, person.gender)}
                  size={44}
                />
              ) : (
                <span className="bk-face is-any" aria-hidden>
                  <UsersRound size={20} />
                </span>
              )}
              <span>
                <small>Profissional</small>
                <strong>{person?.display_name ?? 'Sem preferência'}</strong>
              </span>
              <Pencil size={15} aria-label="Trocar" />
            </button>
          ) : null}
          <button type="button" onClick={() => go('when')}>
            <span className="bk-icon">
              <CalendarDays size={18} aria-hidden />
            </span>
            <span>
              <small>Quando</small>
              <strong>
                {date
                  ? new Intl.DateTimeFormat('pt-BR', {
                      weekday: 'long',
                      day: '2-digit',
                      month: 'long',
                    }).format(new Date(`${date}T12:00:00`))
                  : ''}{' '}
                às {time}
              </strong>
            </span>
            <Pencil size={15} aria-label="Trocar" />
          </button>
          {validVouchers.length && !(pack && usePack) ? (
            <div className="bk-voucher">
              <TicketPercent size={18} aria-hidden />
              <SelectField
                label="Voucher"
                value={chosenVoucher?.id ?? 'none'}
                onChange={(id) => setVoucherId(id === 'none' ? '' : id)}
                options={[
                  { id: 'none', label: 'Sem voucher' },
                  ...validVouchers.map((item) => ({
                    id: item.id,
                    label: `${voucherDiscount(item)}${item.discount_type === 'service' ? '' : ' de desconto'} · até ${dateBr(item.expires_on)}`,
                  })),
                ]}
              />
            </div>
          ) : null}
          {pack ? (
            <button
              type="button"
              className="bk-pack"
              aria-pressed={usePack}
              onClick={() => {
                setUsePack(!usePack)
                if (pack.kind === 'combo') {
                  setTime('')
                  go('when')
                }
                setVoucherId('')
              }}
            >
              <span className="bk-icon">
                <Layers size={18} aria-hidden />
              </span>
              <span>
                <small>Pacote da cliente</small>
                <strong>
                  {usePack
                    ? pack.kind === 'combo'
                      ? 'Usar 1 sessão do combo'
                      : 'Usar 1 sessão'
                    : 'Cobrar à parte'}{' '}
                  · {pack.name} ({pack.left === 1 ? 'resta 1' : `restam ${pack.left}`})
                  {usePack && pack.kind === 'combo' && pack.durationMinutes
                    ? ` · todos os tratamentos, ${pack.durationMinutes} min`
                    : ''}
                </strong>
              </span>
              <i aria-hidden />
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : null}
      {warnings.length > 0 && (
        <div ref={showOverride} className="manager-warning-box" role="alert">
          <div>
            <AlertTriangle size={20} />
            <strong>Você está usando a chave mestra</strong>
          </div>
          {warnings.map((warning) => (
            <p key={warning.code}>
              <strong>{warning.title}.</strong> {warning.detail}
            </p>
          ))}
          <small>
            Clientes continuam sujeitos às travas; esta exceção fica registrada no agendamento.
          </small>
        </div>
      )}
    </QuickModal>
  )

  return (
    <>
      {booking}
      {isOpen && conflict && (
        <QuickModal
          isOpen
          onOpenChange={(open) => !open && setConflict(null)}
          title="Este horário já está ocupado"
          subtitle={`${dateBr(date)} · ${person?.display_name ?? 'Agenda do espaço'}`}
          footer={
            <>
              <Button variant="secondary" onPress={() => setConflict(null)}>
                Escolher outro horário
              </Button>
              <Button
                onPress={() => {
                  setTime(conflict.time)
                  setAccepted({
                    key: [serviceId, professionalId, date, conflict.time].join('|'),
                    ids: (conflict.conflicts ?? []).flatMap((row) => (row.id ? [row.id] : [])),
                  })
                  setConflict(null)
                }}
              >
                Usar este horário
              </Button>
            </>
          }
        >
          <p>Um novo atendimento às {conflict.time} coincide com a agenda abaixo.</p>
          {conflict.conflicts?.map((row) => (
            <div className="bk-conflict" key={row.id ?? row.starts_at}>
              <Face name={row.client_name ?? 'Cliente'} photo={row.client_photo_url} />
              <div>
                <strong>{row.client_name ?? 'Cliente'}</strong>
                <span>{row.service_name}</span>
                <small>
                  {clock(row.starts_at, lists?.timezone)} – {clock(row.ends_at, lists?.timezone)}
                </small>
              </div>
            </div>
          ))}
        </QuickModal>
      )}
      {isOpen && clientForm ? (
        <QuickClientModal
          api={api}
          isOpen
          onOpenChange={setClientForm}
          onCreated={(_, created) => {
            setNewClients((current) => [created, ...current])
            setQuery('')
            setClientId(created.id)
            setVoucherId('')
          }}
        />
      ) : null}
    </>
  )
}

type Duplicate = { id: string; display_name: string }

/** Quick client registration (name + WhatsApp). The full record stays on the Clientes page. */
export function QuickClientModal({
  api,
  isOpen,
  onOpenChange,
  onCreated,
  onOpenFull,
  offerInvite = false,
}: {
  api: ClinicApi
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (message: string, client: BookingClient) => void
  onOpenFull?: () => void
  /** After saving, offer the app invite (ADR-050) instead of closing. */
  offerInvite?: boolean
}) {
  const formId = useId()
  const [created, setCreated] = useState<{ client: BookingClient; sent: boolean } | null>(null)
  const [form, setForm] = useState({ name: '', phone: '', birthDate: '', notes: '', invite: true })
  const [duplicates, setDuplicates] = useState<Duplicate[] | null>(null)
  const { attach: showRepeated, ready: repeatedSeen } = useRevealWarning(duplicates)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // With a "manual" way out (the Clientes page and the home), adding a client always starts by
  // asking how: send the sign-up link, or fill the record by hand. Inside a booking there is no
  // such way out, so it goes straight to the short form.
  const hasManual = Boolean(onOpenFull)
  const [choosing, setChoosing] = useState(hasManual)
  // Browsing the imported contacts: the fields (and the save button) wait for the choice.
  const [listing, setListing] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fresh form each time it opens
    setForm({ name: '', phone: '', birthDate: '', notes: '', invite: true })
    setDuplicates(null)
    setError('')
    setCreated(null)
    setListing(false)
    setChoosing(hasManual)
  }, [isOpen, hasManual])

  async function save(event?: FormEvent, confirmDuplicatePhone = false) {
    event?.preventDefault()
    if (saving) return
    // The field only keeps a leading "+" for a foreign number picked from the contacts.
    const phone = form.phone.startsWith('+') ? form.phone : toE164Phone(form.phone)
    if (!form.name.trim()) return setError('Escreva o nome da cliente.')
    if (!phone) return setError('Informe o WhatsApp com DDD.')
    setSaving(true)
    setError('')
    try {
      const { client } = await api.post<{ client: BookingClient }>('clients', {
        name: form.name.trim(),
        phone,
        birthDate: form.birthDate,
        notes: form.notes,
        // The welcome with the sign-up and health-file link leaves on its own (ADR-052).
        whatsappOptIn: Boolean(phone) && (hasManual || form.invite),
        confirmDuplicatePhone,
      })
      onCreated(`${form.name.trim()} cadastrada.`, client)
      if (offerInvite) setCreated({ client, sent: Boolean(phone) && (hasManual || form.invite) })
      else onOpenChange(false)
    } catch (caught) {
      const body =
        caught instanceof ClinicApiError ? (caught.body as { duplicates?: Duplicate[] }) : null
      if (caught instanceof ClinicApiError && caught.status === 409 && body?.duplicates?.length)
        setDuplicates(body.duplicates)
      else setError('Não foi possível cadastrar. Confira os dados e tente de novo.')
    } finally {
      setSaving(false)
    }
  }

  if (created)
    return (
      <QuickModal
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        title={`${created.client.display_name.split(' ')[0]} cadastrada`}
        subtitle={
          created.sent
            ? 'A mensagem de boas-vindas sai sozinha pelo WhatsApp do Luminix, em instantes. Nada para fazer aqui.'
            : 'Convide para o app: ela cria a conta e já entra neste cadastro, sem duplicar.'
        }
        footer={<Button onPress={() => onOpenChange(false)}>Concluir</Button>}
      >
        {created.sent ? (
          <p className="invite-status">
            Ela recebe o link para confirmar o cadastro e preencher a ficha de saúde pelo próprio
            celular. Se preferir, copie o convite abaixo.
          </p>
        ) : null}
        <InviteClientActions
          api={api}
          clientId={created.client.id}
          name={created.client.display_name}
          phone={created.client.contact_phone ?? null}
          copyOnly={created.sent}
        />
      </QuickModal>
    )

  if (choosing)
    return (
      <QuickModal
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        locked
        title="Adicionar cliente"
        subtitle="Como você quer cadastrar?"
        footer={
          <Button variant="secondary" onPress={() => onOpenChange(false)}>
            Cancelar
          </Button>
        }
      >
        <div className="qc-choices">
          <button type="button" className="qc-full" onClick={() => setChoosing(false)}>
            <span aria-hidden>📲</span>
            <span>
              <strong>Enviar link de cadastro</strong>
              <small>
                Você informa só o nome e o WhatsApp. A cliente recebe uma mensagem e preenche a
                ficha sozinha, pelo celular.
              </small>
            </span>
            <ChevronRight size={18} aria-hidden />
          </button>
          <button
            type="button"
            className="qc-full"
            onClick={() => {
              onOpenChange(false)
              onOpenFull?.()
            }}
          >
            <span aria-hidden>📋</span>
            <span>
              <strong>Preencher a ficha manualmente</strong>
              <small>
                Você preenche os dados e a anamnese com ela. Depois, se quiser, ela recebe o link
                para acessar a área do cliente.
              </small>
            </span>
            <ChevronRight size={18} aria-hidden />
          </button>
        </div>
      </QuickModal>
    )

  return (
    <QuickModal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      locked
      title={hasManual ? 'Enviar link de cadastro' : 'Adicionar cliente'}
      subtitle={
        hasManual
          ? 'A cliente recebe uma mensagem pelo WhatsApp e preenche a ficha sozinha.'
          : 'O essencial agora; CPF e o restante você completa na ficha.'
      }
      footer={
        <>
          <Button
            variant="secondary"
            onPress={() => {
              setListing(false)
              if (hasManual) setChoosing(true)
              else onOpenChange(false)
            }}
          >
            {hasManual ? 'Voltar' : 'Cancelar'}
          </Button>
          {duplicates ? (
            <Button isDisabled={saving || !repeatedSeen} onPress={() => void save(undefined, true)}>
              {saving ? 'Salvando…' : 'Cadastrar mesmo assim'}
            </Button>
          ) : (
            <Button type="submit" form={formId} isDisabled={saving || listing}>
              {saving ? 'Salvando…' : 'Cadastrar'}
            </Button>
          )}
        </>
      }
    >
      <ContactPicker
        api={api}
        onListing={setListing}
        onPick={({ name, phone }) => {
          setForm((current) => ({ ...current, name, phone }))
          setDuplicates(null)
          setError('')
        }}
      >
        <form id={formId} className="manager-form-grid" onSubmit={save}>
          <TextInputField
            className="manager-field-wide qc-main-field"
            label="Nome"
            isRequired
            autoFocus
            maxLength={160}
            placeholder="Nome da cliente"
            description={hasManual || form.invite ? inviteNameHint(form.name) : undefined}
            value={form.name}
            onChange={(name) => setForm({ ...form, name })}
          />
          <TextInputField
            className="manager-field-wide qc-main-field"
            label="WhatsApp"
            isRequired
            inputMode="tel"
            placeholder="(11) 99999-9999"
            description="Com DDD. Confirmações e lembretes saem por aqui."
            value={form.phone}
            onChange={(phone) => {
              setForm({ ...form, phone: formatBrPhone(phone) })
              setDuplicates(null)
            }}
          />
          {form.phone && !hasManual ? (
            <div className="manager-field-wide">
              <CheckboxField
                isSelected={form.invite}
                onChange={(invite) => setForm({ ...form, invite })}
                label="📲 Enviar o link de cadastro pelo WhatsApp"
                description="A cliente confirma os dados e preenche a ficha de saúde pelo celular; você não precisa preencher. Desmarque se ela não quiser."
              />
            </div>
          ) : null}
        </form>
      </ContactPicker>
      {duplicates ? (
        <div ref={showRepeated} className="manager-warning-box" role="alert">
          <div>
            <AlertTriangle size={20} />
            <strong>Este WhatsApp já está em outro cadastro</strong>
          </div>
          <p>{duplicates.map((item) => item.display_name).join(', ')}</p>
          <small>Mãe e filha podem dividir o número; confirme se é uma pessoa diferente.</small>
        </div>
      ) : null}
      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : null}
    </QuickModal>
  )
}

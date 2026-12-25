import { Redirect, useLocalSearchParams, useRouter } from 'expo-router'
import { openPayment } from '../src/payment-browser'
import { useEffect, useRef, useState } from 'react'
import { Animated, Easing, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { durationLabel, priceLabel } from '../src/api'
import { deadlineText, noticeText } from '../src/cancel-note'
import { dateLabel, dayKey } from '../src/format'
import { voucherDiscount, voucherFor, voucherLabel } from '../src/voucher'
import {
  fetchOpenDays,
  fetchOwnPackages,
  useStore,
  type Availability,
  type Deposit,
  type Professional,
  type OwnPackage,
  type PaymentMethod,
} from '../src/store'
import { deepFill, colors, fonts, radius, shadow } from '../src/theme'
import { Button, Enter, ErrorText, Icon, Press, Lines, type, type IconName } from '../src/ui'
import { AppDialog, DialogRule, PixReportedDialog } from '../src/ui/dialog'
import { MonthPicker } from '../src/ui/month-picker'
import { PixDeposit } from '../src/ui/pix-deposit'
import { AddressSearch, placeText, type HomePlace } from '../src/ui/address-search'
import {
  Avatar,
  depositRefundNote,
  money,
  usePalette,
  usePackages,
  useServices,
  useHomeService,
} from '../src/ui/space'

/** "" = no preference: the space gives the time to the first professional free. */
const ANY = ''
/** Stripe does not charge less than R$ 0,50. */
const MIN_ONLINE = 50

/** Times grouped by part of the day, like the space's own day. */
const periods: { label: string; icon: IconName; has: (slot: string) => boolean }[] = [
  { label: 'Manhã', icon: 'sunrise', has: (slot) => slot < '12:00' },
  { label: 'Tarde', icon: 'sun', has: (slot) => slot >= '12:00' && slot < '18:00' },
  { label: 'Noite', icon: 'moon', has: (slot) => slot >= '18:00' },
]

type Stage = 'pro' | 'time' | 'pay' | 'review'
const stageTitles: Record<Stage, string> = {
  pro: 'Profissional',
  time: 'Dia e horário',
  pay: 'Pagamento',
  review: 'Revisão',
}

const methods: { value: PaymentMethod; label: string; hint: string; icon: IconName }[] = [
  { value: 'local', label: 'Pagar no espaço', hint: 'No dia do atendimento', icon: 'home' },
  { value: 'pix', label: 'Pix', hint: 'Paga agora, na hora', icon: 'zap' },
  { value: 'card', label: 'Cartão', hint: 'Paga agora, à vista', icon: 'credit-card' },
]

function StepTitle({ index, children }: { index: number; children: string }) {
  const palette = usePalette()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          ...deepFill(palette),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13, color: '#fff' }}>{index}</Text>
      </View>
      <Text style={[type.h2, { fontSize: 18 }]}>{children}</Text>
    </View>
  )
}

/** Success stamp: the check pops in, then the text rises. */
function Done({
  title,
  body,
  onAgenda,
  onHome,
}: {
  title: string
  body: string
  onAgenda: () => void
  onHome: () => void
}) {
  const palette = usePalette()
  const pop = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, bounciness: 14, speed: 8 }).start()
  }, [pop])
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 30,
        gap: 16,
        backgroundColor: colors.bg,
      }}
    >
      <Animated.View
        style={{
          width: 92,
          height: 92,
          borderRadius: 46,
          ...deepFill(palette),
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ scale: pop }],
        }}
      >
        <Icon name="check" size={40} color="#fff" />
      </Animated.View>
      <Enter delay={200} style={{ alignItems: 'center', gap: 8 }}>
        <Text style={[type.h1, { textAlign: 'center' }]}>{title}</Text>
        <Text style={[type.body, { textAlign: 'center', color: palette.muted }]}>{body}</Text>
      </Enter>
      <Enter delay={320} style={{ alignSelf: 'stretch', gap: 10, marginTop: 10 }}>
        <Button label="Ver na agenda" palette={palette} onPress={onAgenda} />
        <Button label="Voltar ao início" variant="ghost" onPress={onHome} />
      </Enter>
    </View>
  )
}

/** What is being booked, always in sight; changing it goes back to Serviços. */
function Picked({
  kicker,
  name,
  detail,
  onChange,
}: {
  kicker: string
  name: string
  detail: string
  onChange?: () => void
}) {
  const palette = usePalette()
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          padding: 16,
          borderRadius: 20,
          backgroundColor: colors.card,
        },
        shadow,
      ]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.small, { color: palette.muted }]}>{kicker}</Text>
        <Text style={type.strong}>{name}</Text>
        <Text style={[type.small, { color: palette.muted }]}>{detail}</Text>
      </View>
      {onChange && (
        <Press onPress={onChange} label="Trocar serviço" style={{ padding: 8 }}>
          <Text style={{ fontFamily: fonts.bodyBold, color: palette.accent }}>Trocar</Text>
        </Press>
      )}
    </View>
  )
}

/** A choice of the payment step: amount or method. */
function Option({
  icon,
  label,
  value,
  hint,
  active,
  onPress,
}: {
  icon: IconName
  label: string
  value?: string
  hint: string
  active: boolean
  onPress: () => void
}) {
  const palette = usePalette()
  return (
    <Press
      onPress={onPress}
      selected={active}
      label={value ? `${label}, ${value}` : label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 14,
        borderRadius: 18,
        backgroundColor: colors.card,
        borderWidth: active ? 2 : 1.5,
        borderColor: active ? palette.deep : colors.line,
      }}
    >
      <Icon name={icon} size={20} color={palette.deep} />
      <View style={{ flex: 1 }}>
        <Text style={type.strong}>{label}</Text>
        <Text style={[type.small, { color: palette.muted }]}>{hint}</Text>
      </View>
      {value && (
        <Text style={{ fontFamily: fonts.display, fontSize: 16, color: palette.deep }}>
          {value}
        </Text>
      )}
      <Icon
        name={active ? 'check-circle' : 'circle'}
        size={21}
        color={active ? palette.deep : '#b5adb2'}
      />
    </Press>
  )
}

export default function Book() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const palette = usePalette()
  const params = useLocalSearchParams<{
    servico?: string
    remarcar?: string
    pack?: string
    /** A package she already has (0106): the visit uses one of its sessions. */
    meuPacote?: string
  }>()
  const {
    ready,
    space,
    appointments,
    availability,
    book,
    reschedule,
    appointmentAction,
    policy,
    vouchers,
    discount,
  } = useStore()
  const [useVoucher, setUseVoucher] = useState(true)
  const services = useServices(true)
  const moving = appointments?.find((item) => item.id === params.remarcar) ?? null
  const [professional, setProfessional] = useState<string | null>(null)
  const [chosenDay, setDay] = useState<string | null>(null)
  const [lastDay, setLastDay] = useState<string | null>(null)
  const [time, setTime] = useState<string | null>(null)
  const [homeChoice, setHomeChoice] = useState(false)
  // Home visit (0098): the address picked in the Google search, with its map point.
  const [place, setPlace] = useState<HomePlace | null>(null)
  const [placeError, setPlaceError] = useState('')
  const placeInput = useRef<TextInput>(null)
  const homeService = useHomeService()
  const [selectedMethod, setMethod] = useState<PaymentMethod>('local')
  const [slotRetry, setSlotRetry] = useState(0)
  const [result, setResult] = useState<{ key: string; data: Availability | null } | null>(null)
  const [busy, setBusy] = useState(false)
  // One window per step: professional → day and time → payment → review. The service is chosen in
  // Serviços, where its details are.
  const [at, setAt] = useState<Stage>('time')
  const [error, setError] = useState('')
  const [needsRecord, setNeedsRecord] = useState(false)
  // Before a new booking is sent, a dialog states the deposit and the cancellation rule.
  const [rulesOpen, setRulesOpen] = useState(false)
  const [reported, setReported] = useState(false)
  const [pixBooking, setPixBooking] = useState<{ id: string; deposit: Deposit } | null>(null)
  const [done, setDone] = useState<{ title: string; body: string; id?: string } | null>(null)

  const slug = space?.summary.slug
  const packages = usePackages()
  const packId = params.pack ?? null
  const [amount, setAmount] = useState<'deposit' | 'full'>('deposit')
  const pack = packages?.packages.find((item) => item.id === packId)
  const [owned, setOwned] = useState<OwnPackage | null>(null)
  useEffect(() => {
    if (!slug || !params.meuPacote) return
    let active = true
    void fetchOwnPackages(slug)
      .then((list) => {
        if (active) setOwned(list.find((item) => item.id === params.meuPacote) ?? null)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [slug, params.meuPacote])
  const ownPack = !moving && owned && owned.id === params.meuPacote ? owned : null
  const chosen =
    moving?.serviceId ??
    pack?.items[0]?.serviceId ??
    params.servico ??
    ownPack?.items.find((item) => item.left > 0)?.serviceId ??
    null
  const allServices = services ?? []
  const service = allServices.find((item) => item.id === chosen) ?? null
  // Home visit (0095): only for a single service the space also does at the client's home.
  const homeOffer =
    !pack && !ownPack && !moving && chosen && homeService?.serviceIds.includes(chosen)
      ? homeService
      : null
  // No studio (0186): the visit is always at home, so there is no place to choose.
  const homeOnly = homeOffer?.homeOnly === true
  const atHome = moving ? moving.atHome === true : Boolean(homeOffer && (homeChoice || homeOnly))
  const [calendar, setCalendar] = useState<{
    slug: string
    serviceId: string
    days: string[]
    professionals: Professional[]
    lastDate?: string
    atHome: boolean
  } | null>(null)
  const [calendarError, setCalendarError] = useState<string | null>(null)
  const [calendarRetry, setCalendarRetry] = useState(0)
  useEffect(() => {
    if (!slug || !chosen) return
    let active = true
    void fetchOpenDays(slug, chosen, atHome)
      .then((result) => {
        if (active) setCalendar({ slug, serviceId: chosen, ...result, atHome })
      })
      .catch(() => {
        if (active) setCalendarError(`${slug}|${chosen}|${atHome}`)
      })
    return () => {
      active = false
    }
  }, [chosen, slug, atHome, calendarRetry])
  const activeCalendar =
    calendar?.slug === slug && calendar?.serviceId === chosen && calendar?.atHome === atHome
      ? calendar
      : null
  const opening = activeCalendar?.days
  const rental = moving?.rentalDates ?? service?.rentalDates
  const allDates = (
    opening ? opening.filter((value) => !rental || rental.includes(value)) : rental
  )?.filter((value) => value >= dayKey(new Date()))
  const goesOut = (value: string) =>
    !atHome || !homeService || homeService.days.includes(new Date(`${value}T12:00:00`).getDay())
  const dates = allDates?.filter(goesOut)
  const day = chosenDay && (!dates || dates.includes(chosenDay)) ? chosenDay : null
  const key =
    chosen && day && activeCalendar
      ? `${slug}|${chosen}|${day}|${moving?.id ?? ''}|${packId ?? ''}|${ownPack?.id ?? ''}|${atHome}|${slotRetry}`
      : null

  useEffect(() => {
    if (!chosen || !key || !day) return
    let active = true
    // A combo she has books with the catalog combo's visit length.
    const visitPack = pack?.id ?? (ownPack?.kind === 'combo' ? ownPack.catalogId : null)
    void availability(chosen, day, moving?.id, visitPack ?? undefined, atHome).then((data) => {
      if (active) setResult({ key, data })
    })
    return () => {
      active = false
    }
    // `availability` changes identity with the store; the key already captures what matters.
  }, [key])

  // Opened from a link with no space chosen: the start screen decides, like the tabs do.
  if (!space) return ready ? <Redirect href="/" /> : null
  // Nothing chosen (an old link): Serviços has the list, with search and details.
  if (!params.servico && !params.pack && !params.meuPacote && !params.remarcar)
    return <Redirect href="/servicos" />
  const leave = () => {
    if (moving) router.replace('/agenda')
    else router.replace('/servicos')
  }

  const current = result && result.key === key ? result.data : undefined
  const team = current?.professionals ?? activeCalendar?.professionals ?? []
  const chooseProfessional = team.length > 1
  const agenda = moving
    ? (moving.professionalId ?? ANY)
    : !chooseProfessional
      ? (team[0]?.id ?? ANY)
      : professional
  const slots =
    !current || agenda === null
      ? []
      : agenda === ANY && team.length
        ? [...new Set(team.flatMap((item) => current.slots[item.id] ?? []))].sort()
        : (current.slots[agenda] ?? [])
  // Where a combo that pauses over the break ends, for this time.
  const endOf = (slot: string | null) =>
    (slot &&
      (agenda === ANY && team.length ? team.map((item) => item.id) : [agenda ?? ''])
        .map((id) => current?.ends?.[id]?.[slot])
        .find(Boolean)) ||
    null
  // A session of her own package is already paid: nothing to charge.
  const priced =
    !ownPack &&
    (pack ||
      (service &&
        service.priceType !== 'quote' &&
        (service.promoPriceCents ?? service.priceCents) > 0))
  // The travel fee joins the amount of a home visit.
  const homeFee = atHome && homeOffer ? homeOffer.feeCents : 0
  const serviceCents = service?.promoPriceCents ?? service?.priceCents ?? 0
  const voucher =
    service && priced && !pack && !moving
      ? // The discount she switched on in the list wins over the best one.
        voucherFor(discount ? [discount] : vouchers, service, serviceCents, day)
      : null
  const applied = voucher && useVoucher ? voucher : null
  const fullPrice = pack?.priceCents ?? serviceCents + homeFee
  const price = applied ? fullPrice - voucherDiscount(applied, serviceCents) : fullPrice
  // Covered by the voucher (or below Stripe's minimum): nothing to pay ahead.
  const free = Boolean(applied) && price < MIN_ONLINE
  const start = day && time ? `${day}T${time}` : null
  // "A partir de" and "sob consulta": the space sets the amount at the visit, paid there.
  const variable = !pack && Boolean(service && service.priceType !== 'fixed')
  // Pix/card only when the space accepts payments in the app; otherwise it is paid there.
  const rule = !pack && !moving && !ownPack && !free && priced ? current?.deposit : null
  const deposit = rule
    ? Math.min(price, rule.cents ?? Math.max(1, Math.round((price * (rule.percent ?? 0)) / 100)))
    : 0
  const depositOnline = Boolean(rule?.online)
  const depositPix = Boolean(rule && !rule.online && rule.pix)
  // "A partir de": only the deposit can be paid ahead, the final price comes at the visit.
  const fromDeposit =
    !pack && service?.priceType === 'from' && depositOnline && deposit >= MIN_ONLINE
  const payInApp = pack
    ? Boolean(packages?.payment.app)
    : Boolean(priced && (!variable || fromDeposit) && !free && current?.inAppPayments && !moving)
  const allowLocal = pack ? Boolean(packages?.payment.clinic) : !depositOnline
  const method = !payInApp
    ? 'local'
    : !allowLocal && selectedMethod === 'local'
      ? 'pix'
      : selectedMethod
  const payAmount = fromDeposit
    ? 'deposit'
    : depositOnline && deposit >= MIN_ONLINE
      ? amount
      : 'full'
  const payNow =
    method === 'local' ? (depositPix ? deposit : 0) : payAmount === 'deposit' ? deposit : price
  // The last moment to cancel with no cost, from this service's rule, and what is paid ahead.
  const noticeMinutes = current?.cancelNoticeMinutes
  const cancelDeadline =
    start && noticeMinutes != null
      ? new Date(Date.parse(`${start}:00-03:00`) - noticeMinutes * 60_000).toISOString()
      : null
  const latePercent = policy?.retention?.lateChangePercent ?? 0
  // What the space keeps if she cancels after the deadline (never more than the deposit).
  const keptCents = depositPix ? Math.round((deposit * latePercent) / 100) : 0
  const lossRule = latePercent > 0 && (depositPix ? keptCents > 0 : payNow > 0 && payInApp)
  const flow: Stage[] = [
    ...(chooseProfessional && !moving ? (['pro'] as Stage[]) : []),
    'time',
    ...(payInApp || depositPix || pack ? (['pay'] as Stage[]) : []),
    'review',
  ]
  // A step the client cannot be on yet falls back to the first one still open.
  const view: Stage =
    agenda === null
      ? 'pro'
      : (at === 'pay' || at === 'review') && !start
        ? 'time'
        : flow.includes(at)
          ? at
          : 'time'
  const position = flow.indexOf(view)
  const number = (stage: Stage) => flow.indexOf(stage) + 1
  const canContinue =
    view === 'pro' ? agenda !== null : view === 'time' ? Boolean(start && current) : true
  const who = moving?.professionalName ?? team.find((item) => item.id === agenda)?.name ?? null

  const noDates = Boolean(chosen && service && allDates && allDates.length === 0)
  const failedDates = Boolean(
    chosen && calendarError === `${slug}|${chosen}|${atHome}` && !opening && !noDates,
  )
  if (noDates || failedDates) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          justifyContent: 'center',
          padding: 24,
          gap: 18,
        }}
      >
        <View
          style={{
            width: 64,
            height: 64,
            borderRadius: 22,
            backgroundColor: palette.light,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={noDates ? 'calendar' : 'wifi-off'} size={28} color={palette.deep} />
        </View>
        <Text style={type.h1}>
          {noDates ? 'Ainda não há datas disponíveis' : 'Não foi possível consultar as datas'}
        </Text>
        <Text style={type.body}>
          {noDates
            ? `${pack?.name ?? service?.name} está sem datas disponíveis para agendamento. Consulte novamente mais tarde ou fale com o espaço.`
            : 'Confira sua conexão e tente novamente.'}
        </Text>
        {failedDates && (
          <Button
            label="Tentar novamente"
            palette={palette}
            onPress={() => {
              setCalendarError(null)
              setCalendarRetry((value) => value + 1)
            }}
          />
        )}
        <Button
          label="Voltar"
          variant={failedDates ? 'ghost' : 'solid'}
          palette={palette}
          onPress={leave}
        />
      </View>
    )
  }

  if (pixBooking)
    return (
      <ScrollView
        style={{ backgroundColor: colors.bg }}
        contentContainerStyle={{ padding: 20, paddingTop: insets.top + 24, gap: 18 }}
      >
        <View style={{ gap: 6 }}>
          <Text style={type.h1}>Falta o sinal</Text>
          {start && (
            <Text style={[type.body, { color: palette.muted }]}>
              {service?.name} · {dateLabel(start)} às {time}
            </Text>
          )}
        </View>
        <PixDeposit
          deposit={pixBooking.deposit}
          onReport={() => appointmentAction(pixBooking.id, 'deposit-paid')}
          onReported={() => setReported(true)}
        />
        <PixReportedDialog
          open={reported}
          kind="deposit"
          onDone={() => {
            setReported(false)
            // The window closes first: iOS drops a screen change under a closing one.
            setTimeout(() => router.replace('/(tabs)'), 280)
          }}
        />
        <Button
          label="Ver na agenda"
          variant="ghost"
          palette={palette}
          onPress={() =>
            router.replace({ pathname: '/agenda', params: { horario: pixBooking.id } })
          }
        />
      </ScrollView>
    )

  if (done)
    return (
      <Done
        title={done.title}
        body={done.body}
        onAgenda={() =>
          router.replace(
            done.id ? { pathname: '/agenda', params: { horario: done.id } } : '/agenda',
          )
        }
        onHome={() => router.replace('/(tabs)')}
      />
    )

  async function confirm() {
    if (!start || busy) return
    if (atHome && !moving && !place) {
      setAt('time')
      setPlaceError('Informe seu endereço e escolha uma opção da lista para continuar.')
      return
    }
    setBusy(true)
    setError('')
    setNeedsRecord(false)
    if (moving) {
      const failure = await reschedule(moving.id, start)
      setBusy(false)
      if (failure) return setError(failure)
      return setDone({
        title: 'Horário remarcado',
        id: moving.id,
        // Moving a home visit sends it back to the space for approval (0099).
        body: `${moving.serviceName} · ${dateLabel(start)} às ${time}.${moving.atHome || moving.status === 'requested' ? ' O espaço confirma em seguida e você recebe um aviso.' : ''}`,
      })
    }
    if (!service) return setBusy(false)
    const answer = await book({
      serviceId: service.id,
      professionalId: agenda || null,
      start,
      method,
      payAmount,
      packageId: pack?.id,
      ownedPackageId: ownPack?.id,
      voucherId: applied?.id,
      homeAddress: atHome && place ? placeText(place) : undefined,
      homePoint: atHome && place ? { lat: place.match.lat, lng: place.match.lng } : undefined,
    })
    setBusy(false)
    if (answer.error) {
      setError(answer.error)
      setNeedsRecord(answer.needsRecord === true)
      setDay(null)
      setTime(null)
      return
    }
    if (answer.paymentUrl) {
      // Stripe opens inside the app and closes by itself when she is done.
      const outcome = await openPayment(answer.paymentUrl)
      return setDone({
        id: answer.id,
        title: outcome === 'paid' ? 'Pagamento enviado' : 'Horário reservado para pagamento',
        body:
          outcome === 'paid'
            ? 'A confirmação aparece na agenda em instantes.'
            : 'Se não terminou de pagar, abra o horário na agenda e toque em Continuar pagamento.',
      })
    }
    if (answer.id && answer.deposit) {
      setPixBooking({ id: answer.id, deposit: answer.deposit })
      return
    }
    const until = endOf(time)
    setDone({
      id: answer.id,
      title: answer.status === 'confirmed' ? 'Horário confirmado' : 'Pedido enviado',
      body: `${pack?.name ?? service.name} · ${dateLabel(start)} às ${time}${until ? ` até ${until}, com pausa no intervalo` : ''}${who ? ` com ${who}` : ''}.${answer.status === 'confirmed' ? '' : ' O espaço confirma e você recebe um aviso.'}`,
    })
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 140,
          gap: 20,
        }}
      >
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <View>
            <Text style={[type.small, { color: palette.muted }]}>{space.summary.name}</Text>
            <Text style={type.h1}>{moving ? 'Remarcar' : 'Agendar'}</Text>
          </View>
          <Press
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
            label="Fechar"
            style={{
              width: 42,
              height: 42,
              borderRadius: 15,
              backgroundColor: colors.card,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="x" size={19} color={colors.ink} />
          </Press>
        </View>

        <View style={{ gap: 8 }}>
          <Text style={[type.small, { color: palette.muted }]}>
            {position + 1} de {flow.length} · {stageTitles[view]}
          </Text>
          <View
            style={{
              height: 5,
              borderRadius: radius.pill,
              backgroundColor: colors.line,
              overflow: 'hidden',
            }}
          >
            <View
              style={{
                height: 5,
                width: `${((position + 1) / flow.length) * 100}%`,
                ...deepFill(palette),
              }}
            />
          </View>
        </View>

        <Picked
          kicker={
            moving
              ? 'Remarcando'
              : ownPack
                ? 'Sessão do seu pacote'
                : pack
                  ? pack.kind === 'combo'
                    ? 'Combo'
                    : 'Pacote'
                  : 'Serviço'
          }
          name={pack?.name ?? (moving ? moving.serviceName : (service?.name ?? 'Carregando…'))}
          detail={[
            pack
              ? `${pack.sessions} ${pack.sessions === 1 ? 'sessão' : 'sessões'} · ${money(pack.priceCents)}`
              : ownPack
                ? `${ownPack.name} · já pago`
                : !moving && service
                  ? priceLabel(service)
                  : null,
            durationLabel(
              pack?.durationMinutes ?? moving?.durationMinutes ?? service?.durationMinutes ?? 0,
            ),
            moving?.professionalName ? `com ${moving.professionalName}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
          onChange={moving || ownPack ? undefined : leave}
        />

        {error ? (
          <View style={{ gap: 10 }}>
            <ErrorText>{error}</ErrorText>
            {needsRecord && (
              <Button
                label="Abrir minha ficha"
                icon="clipboard"
                palette={palette}
                onPress={() => router.push('/ficha')}
              />
            )}
          </View>
        ) : null}

        {view === 'pro' && chosen && chooseProfessional && !moving && (
          <Enter key="pro" style={{ gap: 12 }}>
            <StepTitle index={number('pro')}>Profissional</StepTitle>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -20 }}
              contentContainerStyle={{ paddingHorizontal: 20, gap: 10, paddingVertical: 4 }}
            >
              {[
                {
                  id: ANY,
                  name: 'Sem preferência',
                  role: 'Primeira livre',
                  photoUrl: null,
                  gender: null,
                },
                ...team,
              ].map((item) => {
                const active = professional === item.id
                return (
                  <Press
                    key={item.id || 'any'}
                    onPress={() => {
                      setProfessional(item.id)
                      setAt('time')
                      setTime(null)
                    }}
                    selected={active}
                    label={item.name}
                    style={[
                      {
                        width: 112,
                        paddingVertical: 14,
                        paddingHorizontal: 8,
                        borderRadius: 22,
                        alignItems: 'center',
                        gap: 6,
                        backgroundColor: colors.card,
                        borderWidth: active ? 2 : 1.5,
                        borderColor: active ? palette.deep : colors.line,
                      },
                      active && shadow,
                    ]}
                  >
                    {item.id === ANY ? (
                      <View
                        style={{
                          width: 58,
                          height: 58,
                          borderRadius: 29,
                          backgroundColor: palette.light,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Icon name="users" size={22} color={palette.deep} />
                      </View>
                    ) : (
                      <Avatar
                        name={item.name}
                        photo={item.photoUrl}
                        gender={item.gender}
                        size={58}
                      />
                    )}
                    <Text
                      style={[type.strong, { fontSize: 13.5, textAlign: 'center' }]}
                      numberOfLines={2}
                    >
                      {item.name}
                    </Text>
                    <Text
                      style={[
                        type.small,
                        { color: palette.muted, fontSize: 11.5, textAlign: 'center' },
                      ]}
                      numberOfLines={1}
                    >
                      {item.id === ANY ? 'Primeira livre' : (item.role ?? 'Profissional')}
                    </Text>
                  </Press>
                )
              })}
            </ScrollView>
          </Enter>
        )}

        {view === 'time' && chosen && agenda !== null && (
          <Enter key="time" style={{ gap: 12 }}>
            <StepTitle index={number('time')}>Dia e horário</StepTitle>
            {homeOffer && (
              <View style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  {(homeOnly ? [true] : [false, true]).map((home) => {
                    const active = homeOnly || homeChoice === home
                    return (
                      <Press
                        key={String(home)}
                        selected={active}
                        onPress={() => {
                          setHomeChoice(home)
                          setDay(null)
                          setProfessional(null)
                          setTime(null)
                        }}
                        style={{
                          flex: 1,
                          padding: 14,
                          gap: 2,
                          borderRadius: 18,
                          backgroundColor: colors.card,
                          borderWidth: active ? 2 : 1.5,
                          borderColor: active ? palette.deep : colors.line,
                        }}
                      >
                        <Text style={type.strong}>{home ? 'Na minha casa' : 'No espaço'}</Text>
                        <Text style={[type.small, { color: palette.muted }]}>
                          {!home
                            ? space.summary.name
                            : homeOffer.feeCents
                              ? `Deslocamento ${money(homeOffer.feeCents)}`
                              : 'Sem taxa de deslocamento'}
                        </Text>
                      </Press>
                    )
                  })}
                </View>
                {(homeChoice || homeOnly) && (
                  <AddressSearch
                    ref={placeInput}
                    value={place}
                    palette={palette}
                    error={placeError}
                    onChange={(value) => {
                      setPlace(value)
                      if (value) setPlaceError('')
                    }}
                  />
                )}
              </View>
            )}
            {service?.bookingMode === 'manual_release' && (
              <Text style={[type.body, { color: '#87570b' }]}>
                Agenda especial: escolha uma das datas liberadas pelo espaço.
              </Text>
            )}
            {rule && (
              <Text style={[type.body, { color: palette.deep }]}>
                Este serviço pede um sinal de {money(deposit)} para reservar o horário.
              </Text>
            )}
            {!chooseProfessional && team[0] && !moving && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Avatar
                  name={team[0].name}
                  photo={team[0].photoUrl}
                  gender={team[0].gender}
                  size={30}
                />
                <Text style={[type.body, { color: palette.muted }]}>
                  Com{' '}
                  <Text style={{ fontFamily: fonts.bodyBold, color: colors.ink }}>
                    {team[0].name}
                  </Text>
                </Text>
              </View>
            )}
            {!day ? (
              <MonthPicker
                key={`${chosen}|${atHome}`}
                days={dates}
                start={lastDay}
                lastDate={activeCalendar?.lastDate}
                palette={palette}
                onPick={(value) => {
                  setDay(value)
                  setTime(null)
                }}
              />
            ) : (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  padding: 14,
                  borderRadius: 18,
                  backgroundColor: palette.deep,
                }}
              >
                <Icon name="calendar" size={18} color="#fff" />
                <Text style={[type.strong, { flex: 1, color: '#fff' }]}>{dateLabel(day)}</Text>
                <Press
                  onPress={() => {
                    setLastDay(day)
                    setDay(null)
                    setTime(null)
                  }}
                  label="Trocar dia"
                  style={{ padding: 6 }}
                >
                  <Text style={{ fontFamily: fonts.bodyBold, color: '#fff' }}>Trocar dia</Text>
                </Press>
              </View>
            )}
            {!day ? null : current === undefined ? (
              <Shimmer />
            ) : current === null ? (
              <View style={{ gap: 6 }}>
                <Text style={[type.body, { color: palette.muted }]}>
                  Não foi possível buscar os horários.
                </Text>
                <Button
                  label="Tentar novamente"
                  variant="ghost"
                  palette={palette}
                  onPress={() => setSlotRetry((value) => value + 1)}
                />
              </View>
            ) : slots.length ? (
              <View style={{ gap: 16 }}>
                {periods.map(({ label, icon, has }) => {
                  const items = slots.filter(has)
                  if (!items.length) return null
                  return (
                    <View key={label} style={{ gap: 10 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Icon name={icon} size={17} color={palette.deep} />
                        <Text style={[type.strong, { flex: 1 }]}>{label}</Text>
                        <Text style={[type.small, { color: palette.muted }]}>
                          {items.length} {items.length === 1 ? 'horário' : 'horários'}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {items.map((slot) => {
                          const active = slot === time
                          return (
                            <Press
                              key={slot}
                              onPress={() => setTime(slot)}
                              selected={active}
                              style={{
                                width: 74,
                                minHeight: 46,
                                borderRadius: 14,
                                alignItems: 'center',
                                justifyContent: 'center',
                                backgroundColor: active ? palette.deep : colors.card,
                                borderWidth: active ? 0 : 1,
                                borderColor: colors.line,
                              }}
                            >
                              <Text
                                style={{
                                  fontFamily: fonts.bodySemi,
                                  fontSize: 14.5,
                                  color: active ? '#fff' : colors.ink,
                                }}
                              >
                                {slot}
                              </Text>
                            </Press>
                          )
                        })}
                      </View>
                    </View>
                  )
                })}
                {endOf(time) && (
                  <Text style={[type.body, { color: palette.deep }]}>
                    Das {time} às {endOf(time)}, com pausa no intervalo do espaço.
                  </Text>
                )}
              </View>
            ) : (
              <Text style={[type.body, { color: palette.muted }]}>
                Sem horários livres neste dia. Escolha outra data.
              </Text>
            )}
          </Enter>
        )}

        {view === 'pay' && start && (
          <Enter key="pay" style={{ gap: 12 }}>
            <StepTitle index={number('pay')}>Pagamento</StepTitle>
            <Text style={[type.body, { color: palette.muted }]}>
              {pack
                ? `Pacote ${pack.name} · ${money(pack.priceCents)} por ${pack.sessions} ${pack.sessions === 1 ? 'sessão' : 'sessões'}.`
                : rule
                  ? 'Este serviço pede um sinal para reservar o horário.'
                  : 'Escolha como prefere pagar.'}
            </Text>
            {depositOnline && (
              <>
                <Text style={type.strong}>Quanto pagar agora</Text>
                {deposit >= MIN_ONLINE && (
                  <Option
                    icon="shield"
                    label="Só o sinal"
                    value={money(deposit)}
                    hint={
                      variable
                        ? 'O restante do valor final é pago no espaço, no dia.'
                        : `Restante de ${money(price - deposit)} no espaço, no dia.`
                    }
                    active={payAmount === 'deposit'}
                    onPress={() => setAmount('deposit')}
                  />
                )}
                {!variable && (
                  <Option
                    icon="check-square"
                    label="Tudo agora"
                    value={money(price)}
                    hint="Nada a pagar no dia."
                    active={payAmount === 'full'}
                    onPress={() => setAmount('full')}
                  />
                )}
              </>
            )}
            {depositPix && (
              <View style={{ gap: 4, padding: 16, borderRadius: 18, backgroundColor: colors.card }}>
                <Text style={type.strong}>Sinal de {money(deposit)} por Pix</Text>
                <Text style={[type.small, { color: palette.muted }]}>
                  Direto para o espaço. O código aparece depois que você confirmar.{' '}
                  {variable
                    ? 'O restante do valor final é pago no dia.'
                    : `Restante de ${money(price - deposit)} no espaço, no dia.`}
                </Text>
              </View>
            )}
            {pack && !payInApp && (
              <View style={{ gap: 4, padding: 16, borderRadius: 18, backgroundColor: colors.card }}>
                <Text style={type.strong}>Pago no espaço</Text>
                <Text style={[type.small, { color: palette.muted }]}>
                  Lá dá para combinar o parcelamento com a equipe. Aqui você só reserva a primeira
                  sessão.
                </Text>
              </View>
            )}
            {payInApp && (
              <>
                <Text style={type.strong}>Forma de pagamento</Text>
                {methods
                  .filter((item) => allowLocal || item.value !== 'local')
                  .map((item) => (
                    <Option
                      key={item.value}
                      icon={item.icon}
                      label={item.label}
                      hint={
                        !pack
                          ? item.hint
                          : item.value === 'local'
                            ? 'Parcele com a equipe'
                            : 'À vista, agora'
                      }
                      active={method === item.value}
                      onPress={() => setMethod(item.value)}
                    />
                  ))}
              </>
            )}
            {payInApp && method !== 'local' && (
              <Text style={[type.small, { color: palette.muted }]}>
                Pix e cartão abrem a página segura da Stripe. O horário fica guardado por 30 minutos
                até o pagamento.
              </Text>
            )}
          </Enter>
        )}

        {view === 'review' && start && (
          <Enter key="review" style={{ gap: 12 }}>
            <StepTitle index={number('review')}>Confira e confirme</StepTitle>
            <View
              style={[
                { borderRadius: 22, backgroundColor: colors.card, paddingHorizontal: 16 },
                shadow,
              ]}
            >
              {[
                [
                  pack ? 'Pacote' : 'Serviço',
                  pack?.name ?? service?.name ?? moving?.serviceName ?? '',
                ],
                ...(who
                  ? [['Com', who]]
                  : agenda === ANY && chooseProfessional
                    ? [['Com', 'Primeira profissional livre']]
                    : []),
                ...(ownPack ? [['Pacote', `${ownPack.name} · sessão já paga`]] : []),
                [
                  'Quando',
                  `${dateLabel(start)} às ${time}${endOf(time) ? ` · até ${endOf(time)}, com pausa no intervalo` : ''}`,
                ],
                ...(atHome
                  ? [
                      [
                        'Onde',
                        `Em casa · ${moving ? moving.homeAddress : place ? placeText(place) : ''}`,
                      ],
                    ]
                  : []),
                ...(homeFee > 0
                  ? [
                      [
                        'Deslocamento',
                        `${money(homeFee)}${service?.priceType === 'quote' ? ' + serviço' : ' (já no valor)'}`,
                      ],
                    ]
                  : []),
                ...((priced || variable) && !moving
                  ? [
                      [
                        'Valor',
                        variable && service
                          ? priceLabel(
                              service.priceType === 'from'
                                ? { ...service, priceCents: price, promoPriceCents: null }
                                : service,
                            )
                          : `${money(price)}${pack ? ` · ${pack.sessions} ${pack.sessions === 1 ? 'sessão' : 'sessões'}` : ''}`,
                      ],
                    ]
                  : []),
                ...((priced || variable) && !moving
                  ? [
                      [
                        'Pagamento',
                        payInApp && method !== 'local'
                          ? `${methods.find((item) => item.value === method)?.label}${payAmount === 'deposit' ? ' · só o sinal' : ''}`
                          : depositPix
                            ? 'Sinal por Pix'
                            : atHome
                              ? 'No dia, depois que o espaço aprovar'
                              : 'No espaço, no dia',
                      ],
                    ]
                  : []),
                ...(priced && !moving && payNow > 0 ? [['Agora', money(payNow)]] : []),
                ...(priced && !moving && payNow > 0 && price > payNow
                  ? [['No dia', `${variable ? 'A partir de ' : ''}${money(price - payNow)}`]]
                  : []),
              ].map(([label, value], index) => (
                <View
                  key={`${label}-${index}`}
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    gap: 14,
                    paddingVertical: 14,
                    borderTopWidth: index ? 1 : 0,
                    borderTopColor: colors.line,
                  }}
                >
                  <Text style={[type.body, { color: palette.muted }]}>{label}</Text>
                  <Text style={[type.strong, { flexShrink: 1, textAlign: 'right' }]}>{value}</Text>
                </View>
              ))}
            </View>
            {voucher && (
              <Press
                selected={useVoucher}
                onPress={() => setUseVoucher(!useVoucher)}
                label={`Usar meu voucher: ${voucherLabel(voucher)}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 14,
                  borderRadius: 18,
                  backgroundColor: colors.card,
                  borderWidth: useVoucher ? 2 : 1.5,
                  borderColor: useVoucher ? palette.deep : colors.line,
                }}
              >
                <Icon name="gift" size={20} color={palette.deep} />
                <View style={{ flex: 1 }}>
                  <Text style={type.strong}>Usar meu voucher: {voucherLabel(voucher)}</Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    {useVoucher
                      ? `De ${money(fullPrice)} por ${money(price)}`
                      : 'Fica guardado para outro horário'}
                  </Text>
                </View>
                <Icon
                  name={useVoucher ? 'check-circle' : 'circle'}
                  size={22}
                  color={useVoucher ? palette.deep : colors.line}
                />
              </Press>
            )}
            {variable && !moving && (
              <Text style={[type.small, { color: palette.muted }]}>
                O valor final é definido pelo espaço no atendimento.
              </Text>
            )}
            {!moving && !pack && payNow > 0 && (
              <Text style={[type.small, { color: palette.muted }]}>
                {depositRefundNote(policy?.retention, !depositPix)}
              </Text>
            )}
          </Enter>
        )}
      </ScrollView>

      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: insets.top,
          backgroundColor: colors.bg,
        }}
      />
      {view !== 'review' && (
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: insets.bottom + 16,
            flexDirection: 'row',
            gap: 10,
            backgroundColor: colors.bg,
            borderTopWidth: 1,
            borderTopColor: colors.line,
          }}
        >
          {position > 0 && (
            <View style={{ flex: 1 }}>
              <Button label="Voltar" variant="ghost" onPress={() => setAt(flow[position - 1])} />
            </View>
          )}
          <View style={{ flex: 2 }}>
            <Button
              label="Continuar"
              icon="arrow-right"
              palette={palette}
              disabled={!canContinue}
              onPress={() => {
                if (view === 'time' && atHome && !moving && !place) {
                  setPlaceError('Informe seu endereço e escolha uma opção da lista para continuar.')
                  placeInput.current?.focus()
                  return
                }
                setAt(flow[position + 1] ?? 'review')
              }}
            />
          </View>
        </View>
      )}

      {view === 'review' && start && (
        <Enter
          from={60}
          style={[
            {
              position: 'absolute',
              left: 16,
              right: 16,
              bottom: insets.bottom + 16,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              padding: 10,
              paddingLeft: 18,
              borderRadius: 24,
              ...deepFill(palette),
              overflow: 'hidden',
            },
            shadow,
          ]}
        >
          <Lines />
          <View style={{ flex: 1 }}>
            <Text style={[type.small, { color: 'rgba(255,255,255,0.75)' }]}>
              {dateLabel(start)}
            </Text>
            <Text style={[type.strong, { color: '#fff' }]}>
              {time}
              {priced && !moving ? ` · ${money(price)}` : ''}
              {ownPack ? ' · sessão do seu pacote' : ''}
            </Text>
          </View>
          <Press
            onPress={() => (moving ? void confirm() : setRulesOpen(true))}
            disabled={busy}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 18,
              height: 48,
              borderRadius: 16,
              backgroundColor: '#fff',
            }}
          >
            <Text style={{ fontFamily: fonts.bodySemi, fontSize: 15, color: palette.deep }}>
              {busy ? 'Enviando…' : moving ? 'Remarcar' : 'Confirmar'}
            </Text>
            <Icon name="arrow-right" size={17} color={palette.deep} />
          </Press>
        </Enter>
      )}
      <AppDialog
        open={rulesOpen && !moving && Boolean(start)}
        tone={lossRule ? 'warning' : 'info'}
        title="Antes de confirmar"
        busy={busy}
        onClose={() => setRulesOpen(false)}
        secondary={{ label: 'Voltar', onPress: () => setRulesOpen(false) }}
        primary={{
          label:
            payInApp && method !== 'local'
              ? `Confirmar e pagar · ${money(payNow)}`
              : 'Confirmar agendamento',
          onPress: () => {
            setRulesOpen(false)
            // The window closes first: Stripe's page cannot open over a closing one.
            setTimeout(() => void confirm(), 280)
          },
        }}
      >
        {start && (
          <DialogRule label="Seu horário">
            {pack?.name ?? service?.name} · {dateLabel(start)} às {time}
          </DialogRule>
        )}
        {depositPix && (
          <DialogRule label="Sinal por Pix">
            {money(deposit)}, direto para o espaço. Depois de confirmar você recebe o código Pix. O
            restante{variable ? ' do valor final' : `, ${money(price - deposit)},`} é pago no dia.
          </DialogRule>
        )}
        {payInApp && method !== 'local' && (
          <DialogRule label="Pagamento agora">
            {money(payNow)} pelo app, por {method === 'pix' ? 'Pix' : 'cartão'}.
            {payAmount === 'deposit' && price > payNow
              ? ` O restante, ${money(price - payNow)}, é pago no dia.`
              : ''}
          </DialogRule>
        )}
        {pack && !payInApp && (
          <DialogRule label="Pacote">
            O pacote é pago no espaço, onde dá para combinar o parcelamento. Aqui você só reserva a
            primeira sessão.
          </DialogRule>
        )}
        <DialogRule label="Cancelamento">
          {policy && !policy.allowCancellation
            ? 'Este espaço não permite cancelar pelo app. Para cancelar, fale com o espaço.'
            : cancelDeadline
              ? `Sem custo até ${deadlineText(cancelDeadline)} (${noticeText(noticeMinutes ?? 0)} do horário).`
              : 'Você pode cancelar pelo app.'}
        </DialogRule>
        {payNow > 0 && (
          <DialogRule label="Depois do prazo" loss={lossRule}>
            {depositPix
              ? keptCents > 0
                ? `Se cancelar depois desse prazo, o espaço fica com ${money(keptCents)} do sinal. Se faltar sem avisar, também.`
                : 'Se cancelar depois do prazo, o sinal é devolvido pela regra do espaço.'
              : depositRefundNote(policy?.retention, true)}
          </DialogRule>
        )}
      </AppDialog>
    </View>
  )
}

/** Placeholder for the time grid while free slots load. */
function Shimmer() {
  const palette = usePalette()
  const pulse = useRef(new Animated.Value(0.4)).current
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 600,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.4,
          duration: 600,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [pulse])
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {Array.from({ length: 8 }, (_, index) => (
        <Animated.View
          key={index}
          style={{
            width: 74,
            height: 46,
            borderRadius: radius.field,
            backgroundColor: palette.light,
            opacity: pulse,
          }}
        />
      ))}
    </View>
  )
}

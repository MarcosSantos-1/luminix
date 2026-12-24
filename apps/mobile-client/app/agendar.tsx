import { useLocalSearchParams, useRouter } from 'expo-router'
import { openPayment } from '../src/payment-browser'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { durationLabel, priceLabel } from '../src/api'
import { groupServices } from '../src/service-order'
import { addDays, dateLabel, dayKey, weekdayShort } from '../src/format'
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
import { Button, Enter, Icon, Press, Lines, type, type IconName } from '../src/ui'
import { ConfirmSheet } from '../src/ui/confirm'
import { PixDeposit } from '../src/ui/pix-deposit'
import { AddressSearch, placeText, type HomePlace } from '../src/ui/address-search'
import {
  Avatar,
  PackageCard,
  CategoryHeading,
  bookable,
  money,
  usePalette,
  usePackages,
  useServices,
  useHomeService,
} from '../src/ui/space'

/** "" = no preference: the space gives the time to the first professional free. */
const ANY = ''

type Stage = 'service' | 'pro' | 'time' | 'pay' | 'review'
const stageTitles: Record<Stage, string> = {
  service: 'Serviço',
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
    space,
    appointments,
    availability,
    book,
    reschedule,
    appointmentAction,
    policy,
    vouchers,
  } = useStore()
  const [useVoucher, setUseVoucher] = useState(true)
  const services = useServices(true)
  const moving = appointments?.find((item) => item.id === params.remarcar) ?? null
  const [serviceId, setServiceId] = useState<string | null>(params.servico ?? null)
  const [professional, setProfessional] = useState<string | null>(null)
  const [chosenDay, setDay] = useState<string | null>(null)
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
  // One window per step: service → professional → day and time → payment → review.
  const [at, setAt] = useState<Stage>('service')
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [depositDialog, setDepositDialog] = useState(false)
  const [pixBooking, setPixBooking] = useState<{ id: string; deposit: Deposit } | null>(null)
  const [done, setDone] = useState<{ title: string; body: string } | null>(null)

  const slug = space?.summary.slug
  const packages = usePackages()
  const [packId, setPackId] = useState<string | null>(params.pack ?? null)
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
    serviceId ??
    ownPack?.items.find((item) => item.left > 0)?.serviceId ??
    null
  const allServices = services ?? []
  const bookableServices = bookable(allServices)
  const fold = (value: string) =>
    value
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
  const filteredServices = bookableServices.filter(
    (item) =>
      filter !== '__packages' &&
      (!filter || (filter === '__promo' ? Boolean(item.promoPercent) : item.category === filter)) &&
      fold(item.name + ' ' + item.category).includes(fold(query.trim())),
  )
  const filteredPackages = (packages?.packages ?? []).filter(
    (item) =>
      (!filter || filter === '__packages') &&
      fold(item.name + ' ' + item.items.map((part) => part.name).join(' ')).includes(
        fold(query.trim()),
      ),
  )
  const categories = [...new Set(bookableServices.map((item) => item.category))]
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

  const days = useMemo(
    () => Array.from({ length: 28 }, (_, index) => addDays(new Date(), index)),
    [],
  )
  if (!space) return null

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
    service && priced && !pack && !moving ? voucherFor(vouchers, service, serviceCents, day) : null
  const applied = voucher && useVoucher ? voucher : null
  const fullPrice = pack?.priceCents ?? serviceCents + homeFee
  const price = applied ? fullPrice - voucherDiscount(applied, serviceCents) : fullPrice
  // Covered by the voucher (or below Stripe's minimum): nothing to pay ahead.
  const free = Boolean(applied) && price < 50
  const start = day && time ? `${day}T${time}` : null
  // "A partir de" and "sob consulta": the space sets the amount at the visit, paid there.
  const variable = !pack && Boolean(service && service.priceType !== 'fixed')
  // Pix/card only when the space accepts payments in the app; otherwise it is paid there.
  const rule = !pack && !moving && !ownPack && !free ? current?.deposit : null
  const deposit = Math.min(
    price,
    rule?.cents ?? Math.max(1, Math.round((price * (rule?.percent ?? 0)) / 100)),
  )
  // "A partir de": only the deposit can be paid ahead, the final price comes at the visit.
  const fromDeposit =
    !pack && service?.priceType === 'from' && Boolean(rule?.online) && deposit >= 50
  const payInApp = pack
    ? Boolean(packages?.payment.app)
    : Boolean(priced && (!variable || fromDeposit) && !free && current?.inAppPayments && !moving)
  const allowLocal = pack ? Boolean(packages?.payment.clinic) : !rule?.online
  const method = !payInApp
    ? 'local'
    : !allowLocal && selectedMethod === 'local'
      ? 'pix'
      : selectedMethod
  const payAmount = fromDeposit ? 'deposit' : rule?.online && deposit >= 50 ? amount : 'full'
  const flow: Stage[] = [
    ...(moving || ownPack ? [] : (['service'] as Stage[])),
    ...(chooseProfessional && !moving ? (['pro'] as Stage[]) : []),
    'time',
    ...(payInApp ? (['pay'] as Stage[]) : []),
    'review',
  ]
  // A step the client cannot be on yet falls back to the first one still open.
  const view: Stage =
    !moving && !service
      ? 'service'
      : at === 'service' && (moving || ownPack)
        ? chooseProfessional && !moving
          ? 'pro'
          : 'time'
        : (at === 'time' || at === 'pay' || at === 'review') && agenda === null
          ? 'pro'
          : (at === 'pay' || at === 'review') && !start
            ? 'time'
            : flow.includes(at)
              ? at
              : 'time'
  const position = flow.indexOf(view)
  const number = (stage: Stage) => flow.indexOf(stage) + 1
  const canContinue =
    view === 'service'
      ? Boolean(service)
      : view === 'pro'
        ? agenda !== null
        : view === 'time'
          ? Boolean(start && current)
          : true
  const who = moving?.professionalName ?? team.find((item) => item.id === agenda)?.name ?? null

  const noDates = Boolean(chosen && service && allDates && allDates.length === 0)
  const failedDates = Boolean(
    chosen && calendarError === `${slug}|${chosen}|${atHome}` && !opening && !noDates,
  )
  if (noDates || failedDates) {
    const goBack = () => {
      if (params.servico || params.pack || moving) {
        if (router.canGoBack()) router.back()
        else router.replace('/servicos')
      } else {
        setServiceId(null)
        setPackId(null)
        setAt('service')
      }
    }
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
          onPress={goBack}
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
        <Text style={type.h1}>Confirmação de pagamento</Text>
        <PixDeposit
          deposit={pixBooking.deposit}
          onReport={() => appointmentAction(pixBooking.id, 'deposit-paid')}
        />
        <Button
          label="Acompanhar na agenda"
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
        onAgenda={() => router.replace('/agenda')}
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
    if (moving) {
      const failure = await reschedule(moving.id, start)
      setBusy(false)
      if (failure) return setError(failure)
      return setDone({
        title: 'Horário remarcado',
        body: `${moving.serviceName} · ${dateLabel(start)} às ${time}.`,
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
      setDay(null)
      setTime(null)
      return
    }
    if (answer.paymentUrl) {
      // Stripe opens inside the app and closes by itself when she is done.
      const outcome = await openPayment(answer.paymentUrl)
      return setDone({
        title: outcome === 'paid' ? 'Pagamento enviado' : 'Horário reservado para pagamento',
        body:
          outcome === 'paid'
            ? 'A confirmação aparece na agenda em instantes.'
            : 'Se não terminou de pagar, abra o horário na agenda e toque em Continuar pagamento.',
      })
    }
    if (answer.id && answer.deposit?.status === 'awaiting') {
      setPixBooking({ id: answer.id, deposit: answer.deposit })
      return
    }
    const who = team.find((item) => item.id === agenda)?.name
    setDone({
      title: answer.status === 'confirmed' ? 'Horário confirmado' : 'Pedido enviado',
      body: `${service.name} · ${dateLabel(start)} às ${time}${who ? ` com ${who}` : ''}.${answer.status === 'confirmed' ? '' : ' O espaço confirma e você recebe um aviso.'}`,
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

        {view === 'service' && (
          <Enter key="service" style={{ gap: 12 }}>
            <StepTitle index={number('service')}>Serviço</StepTitle>
            {!moving && !service && (
              <>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 14,
                    borderRadius: 16,
                    backgroundColor: colors.card,
                    borderWidth: 1,
                    borderColor: colors.line,
                  }}
                >
                  <Icon name="search" size={18} color={palette.muted} />
                  <TextInput
                    accessibilityLabel="Buscar serviço ou pacote"
                    placeholder="Buscar serviço ou pacote"
                    value={query}
                    onChangeText={setQuery}
                    style={{ flex: 1, minHeight: 50, color: colors.ink, fontFamily: fonts.body }}
                  />
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {[
                    ['', 'Todos'],
                    ...(bookableServices.some((item) => item.promoPercent)
                      ? [['__promo', 'Promoções']]
                      : []),
                    ...(packages?.packages.length ? [['__packages', 'Pacotes']] : []),
                    ...categories.map((name) => [name, name]),
                  ].map(([value, label]) => (
                    <Press
                      key={value || 'all'}
                      selected={filter === value}
                      onPress={() => setFilter(value)}
                      style={{
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                        borderRadius: radius.pill,
                        backgroundColor: filter === value ? palette.deep : colors.card,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: fonts.bodySemi,
                          color: filter === value ? '#fff' : colors.ink,
                        }}
                      >
                        {label}
                      </Text>
                    </Press>
                  ))}
                </ScrollView>
              </>
            )}
            {!moving &&
              !service &&
              filteredPackages.map((item) => (
                <PackageCard
                  key={item.id}
                  name={item.name}
                  sessions={item.sessions}
                  priceCents={item.priceCents}
                  palette={palette}
                  onPress={() => {
                    setPackId(item.id)
                    setDay(null)
                    setTime(null)
                    setProfessional(null)
                    setAt('time')
                  }}
                />
              ))}
            {moving || service ? (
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
                  <Text style={type.strong}>
                    {pack?.name ?? moving?.serviceName ?? service?.name}
                  </Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    {service
                      ? `${priceLabel(service)} · ${durationLabel(service.durationMinutes)}`
                      : durationLabel(moving!.durationMinutes)}
                    {moving?.professionalName ? ` · com ${moving.professionalName}` : ''}
                  </Text>
                </View>
                {!moving && (
                  <Press
                    onPress={() => {
                      setPackId(null)
                      setServiceId(null)
                      setAt('service')
                      setProfessional(null)
                      setTime(null)
                    }}
                  >
                    <Text style={{ fontFamily: fonts.bodySemi, color: palette.accent }}>
                      Trocar
                    </Text>
                  </Press>
                )}
              </View>
            ) : services === null ? (
              <View
                style={{
                  height: 120,
                  borderRadius: 20,
                  backgroundColor: palette.light,
                  opacity: 0.6,
                }}
              />
            ) : !filteredServices.length && !filteredPackages.length ? (
              <Text style={type.body}>
                Nenhum serviço encontrado. Tente outra busca ou categoria.
              </Text>
            ) : (
              groupServices(filteredServices).flatMap((group) => [
                <CategoryHeading
                  key={`cat-${group.name}`}
                  name={group.name}
                  count={group.items.length}
                />,
                ...group.items.map((item) => (
                  <Press
                    key={item.id}
                    onPress={() => {
                      setPackId(null)
                      setServiceId(item.id)
                      setDay(null)
                      setHomeChoice(false)
                      setAt('time')
                      setProfessional(null)
                      setTime(null)
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      padding: 14,
                      borderRadius: 18,
                      backgroundColor: colors.card,
                      borderWidth: 1,
                      borderColor: colors.line,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={type.strong}>{item.name}</Text>
                      <Text style={[type.small, { color: palette.muted }]}>
                        {durationLabel(item.durationMinutes)}
                      </Text>
                      {policy?.deposit?.serviceIds.includes(item.id) && (
                        <Text
                          style={[
                            type.small,
                            {
                              alignSelf: 'flex-start',
                              color: palette.deep,
                              backgroundColor: palette.light,
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 10,
                            },
                          ]}
                        >
                          Requer sinal
                        </Text>
                      )}
                    </View>
                    <Text
                      style={{ fontFamily: fonts.bodyBold, fontSize: 13.5, color: palette.deep }}
                    >
                      {priceLabel(item)}
                    </Text>
                  </Press>
                )),
              ])
            )}
          </Enter>
        )}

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
            {current?.bookingMode === 'manual_release' && (
              <Text style={[type.body, { color: '#87570b' }]}>
                Agenda especial: escolha uma das datas liberadas pelo espaço.
              </Text>
            )}
            {rule && (
              <Text style={[type.body, { color: palette.deep }]}>
                Este serviço requer sinal de {money(deposit)} para reservar o horário. O espaço
                define essa condição para o atendimento.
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
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 14 }}>
              <Text style={[type.strong, { color: palette.deep }]}>
                Deslize para escolher o dia
              </Text>
              <Icon name="arrow-right" size={16} color={palette.deep} />
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -20 }}
              contentContainerStyle={{ paddingHorizontal: 20, gap: 8, paddingVertical: 4 }}
            >
              {(dates ? dates.map((value) => new Date(value + 'T12:00:00')) : days)
                .filter((date) => !current?.lastDate || dayKey(date) <= current.lastDate)
                .filter((date) => goesOut(dayKey(date)))
                .map((date) => {
                  const value = dayKey(date)
                  const active = value === day
                  return (
                    <Press
                      key={value}
                      onPress={() => {
                        setDay(value)
                        setTime(null)
                      }}
                      selected={active}
                      style={[
                        {
                          minWidth: dates ? 64 : 52,
                          paddingHorizontal: 8,
                          paddingVertical: 12,
                          borderRadius: 26,
                          alignItems: 'center',
                          gap: 4,
                          backgroundColor: active ? palette.deep : colors.card,
                        },
                        active && shadow,
                      ]}
                    >
                      <Text
                        style={[
                          type.small,
                          { color: active ? 'rgba(255,255,255,0.75)' : palette.muted },
                        ]}
                      >
                        {weekdayShort(date)}
                      </Text>
                      <Text
                        style={{
                          fontFamily: fonts.display,
                          fontSize: dates ? 15 : 18,
                          color: active ? '#fff' : colors.ink,
                        }}
                      >
                        {dates
                          ? date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
                          : date.getDate()}
                      </Text>
                    </Press>
                  )
                })}
            </ScrollView>
            {!day ? (
              <Text style={[type.small, { color: palette.muted }]}>
                Escolha um dia para ver os horários.
              </Text>
            ) : current === undefined ? (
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
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {slots.map((slot) => {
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
            ) : (
              <Text style={[type.body, { color: palette.muted }]}>
                Sem horários livres neste dia. Escolha outra data.
              </Text>
            )}
          </Enter>
        )}

        {view === 'pay' && start && payInApp && (
          <Enter key="pay" style={{ gap: 12 }}>
            <StepTitle index={number('pay')}>Pagamento</StepTitle>
            {rule?.online && deposit >= 50 && !fromDeposit && (
              <Button
                label={
                  payAmount === 'deposit'
                    ? `Pagar sinal de ${money(deposit)} · Alterar para total`
                    : `Pagar total de ${money(price)} · Alterar para sinal`
                }
                palette={palette}
                onPress={() => setAmount(payAmount === 'deposit' ? 'full' : 'deposit')}
              />
            )}
            {fromDeposit && (
              <Text style={type.body}>
                Agora você paga só o sinal de {money(deposit)}. O restante do valor final é pago no
                espaço.
              </Text>
            )}
            {methods
              .filter((item) => allowLocal || item.value !== 'local')
              .map((item) => {
                const active = method === item.value
                return (
                  <Press
                    key={item.value}
                    onPress={() => setMethod(item.value)}
                    selected={active}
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
                    <Icon name={item.icon} size={20} color={palette.deep} />
                    <View style={{ flex: 1 }}>
                      <Text style={type.strong}>{item.label}</Text>
                      <Text style={[type.small, { color: palette.muted }]}>{item.hint}</Text>
                    </View>
                  </Press>
                )
              })}
            <Text style={[type.small, { color: palette.muted }]}>
              Pix e cartão abrem a página segura da Stripe. O horário fica guardado por 30 minutos.
            </Text>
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
                ['Quando', `${dateLabel(start)} às ${time}`],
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
                          : money(price),
                      ],
                    ]
                  : []),
                ...(rule && (payAmount === 'deposit' || method === 'local')
                  ? [['Sinal', money(deposit)]]
                  : []),
                ...((priced || variable) && !moving
                  ? [
                      [
                        'Pagamento',
                        payInApp
                          ? (methods.find((item) => item.value === method)?.label ?? 'No espaço')
                          : atHome
                            ? 'No dia, depois que o espaço aprovar'
                            : 'No espaço, no dia',
                      ],
                    ]
                  : []),
              ].map(([label, value], index) => (
                <View
                  key={label}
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
          </Enter>
        )}

        {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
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
            onPress={() =>
              rule?.pix && method === 'local' ? setDepositDialog(true) : void confirm()
            }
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
      <ConfirmSheet
        visible={depositDialog}
        icon="zap"
        tone="brand"
        title={`Sinal de ${money(deposit)} por Pix`}
        body="Pague o sinal para reservar o horário. A equipe tem até 1 hora para confirmar o Pix. Sem confirmação nesse prazo, a reserva é cancelada e o horário volta a ficar disponível."
        confirmLabel="Reservar e ver o Pix"
        onConfirm={() => {
          setDepositDialog(false)
          void confirm()
        }}
        onCancel={() => setDepositDialog(false)}
      />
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

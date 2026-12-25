import { useFocusEffect } from 'expo-router'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Animated,
  Alert,
  Image,
  Linking,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  durationLabel,
  loadSpace,
  visitLength,
  priceLabel,
  type Banner,
  type Service,
} from '../../src/api'
import { serviceArt } from '../../src/service-art'
import { homeServices } from '../../src/service-order'
import { firstName, relativeDay } from '../../src/format'
import {
  displayStatus,
  fetchGifts,
  fetchOwnPackages,
  useStore,
  type Gift,
  type OwnPackage,
} from '../../src/store'
import { voucherHref, voucherTitle, voucherUntil } from '../../src/voucher'
import { deepFill, colors, fonts, paletteFor, radius, shadow } from '../../src/theme'
import {
  Enter,
  Icon,
  Press,
  Lines,
  SpaceLogo,
  type,
  type IconName,
  useTopBounce,
} from '../../src/ui'
import { giftStatusText, sendGiftByWhatsapp } from '../../src/ui/gift-pix'
import { PendingPayment } from '../../src/ui/pending-payment'
import { Avatar, StatusBadge, money, useServices } from '../../src/ui/space'

type Slide = {
  key: string
  tone: 'deep' | 'accent' | 'light'
  /** The card is only a 2:1 image. */
  banner?: boolean
  node: React.ReactNode
  onPress?: () => void
}

/** Paged highlights with dots that stretch under the finger. */
function Slider({ slides }: { slides: Slide[] }) {
  const { width } = useWindowDimensions()
  const card = width - 40
  const scroll = useRef(new Animated.Value(0)).current
  const { space } = useStore()
  const palette = paletteFor(space?.summary.theme)
  const background = { deep: palette.deep, accent: palette.accent, light: palette.light }
  return (
    <View style={{ gap: 12 }}>
      <Animated.ScrollView
        horizontal
        pagingEnabled
        snapToInterval={card + 12}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scroll } } }], {
          useNativeDriver: false,
        })}
        scrollEventThrottle={16}
      >
        {slides.map((slide) => (
          <Press
            key={slide.key}
            onPress={slide.onPress}
            style={{
              width: card,
              ...(slide.banner
                ? { height: card / 2, alignSelf: 'center' as const }
                : { minHeight: 176, padding: 20 }),
              borderRadius: 28,
              overflow: 'hidden',
              justifyContent: 'space-between',
              gap: 12,
              backgroundColor: background[slide.tone],
            }}
          >
            {slide.tone !== 'light' && !slide.banner && <Lines />}
            {slide.node}
          </Press>
        ))}
      </Animated.ScrollView>
      {slides.length > 1 && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
          {slides.map((slide, index) => {
            const range = [
              (index - 1) * (card + 12),
              index * (card + 12),
              (index + 1) * (card + 12),
            ]
            return (
              <Animated.View
                key={slide.key}
                style={{
                  height: 7,
                  borderRadius: radius.pill,
                  ...deepFill(palette),
                  width: scroll.interpolate({
                    inputRange: range,
                    outputRange: [7, 22, 7],
                    extrapolate: 'clamp',
                  }),
                  opacity: scroll.interpolate({
                    inputRange: range,
                    outputRange: [0.25, 1, 0.25],
                    extrapolate: 'clamp',
                  }),
                }}
              />
            )
          })}
        </View>
      )}
    </View>
  )
}

/** A gift box drawn with blocks, floating on the right. */
function GiftArt() {
  const { space } = useStore()
  const palette = paletteFor(space?.summary.theme)
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        right: 18,
        bottom: 26,
        width: 92,
        height: 92,
        transform: [{ rotate: '-8deg' }],
      }}
    >
      <View
        style={{
          position: 'absolute',
          left: 26,
          top: 0,
          width: 40,
          height: 20,
          borderRadius: 10,
          borderWidth: 6,
          borderColor: '#fff',
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 20,
          height: 20,
          borderRadius: 8,
          backgroundColor: '#fff',
          alignItems: 'center',
        }}
      >
        <View style={{ width: 14, height: 20, backgroundColor: palette.deep }} />
      </View>
      <View
        style={{
          position: 'absolute',
          left: 7,
          right: 7,
          top: 44,
          bottom: 0,
          borderRadius: 8,
          backgroundColor: 'rgba(255,255,255,0.94)',
          alignItems: 'center',
        }}
      >
        <View style={{ width: 14, height: '100%', backgroundColor: palette.accent }} />
      </View>
    </View>
  )
}

export default function Home() {
  const [query, setQuery] = useState('')
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const bounce = useTopBounce()
  const pageScroll = useRef<ScrollView>(null)
  useFocusEffect(
    useCallback(() => {
      pageScroll.current?.scrollTo({ y: 0, animated: false })
    }, []),
  )
  const {
    account,
    space,
    anamnesis,
    appointments,
    vouchers,
    unread,
    refresh,
    refreshing,
    giftWasSent,
    markGiftSent,
  } = useStore()
  const [contact, setContact] = useState<{ slug: string; phone: string } | null>(null)
  const [announced, setAnnounced] = useState<{ slug: string; banners: Banner[] } | null>(null)
  // What the clinic pinned and the photos it chose for its services.
  const [shelf, setShelf] = useState<{
    slug: string
    pinned: string[]
  } | null>(null)
  // A new draw each time the app opens, the same while moving around in it.
  const [seed] = useState(() => 1 + Math.floor(Math.random() * 1_000_000))
  // Gifts she got with sessions left (ADR-049): their own banner, first in the carousel.
  const [gifts, setGifts] = useState<{ slug: string; list: OwnPackage[] } | null>(null)
  useEffect(() => {
    const slug = space?.summary.slug
    if (!slug) return
    let active = true
    void fetchOwnPackages(slug)
      .then((list) => {
        if (active) setGifts({ slug, list: list.filter((item) => item.giftFrom) })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [space?.summary.slug, appointments])
  useEffect(() => {
    const slug = space?.summary.slug
    if (!slug) return
    let active = true
    void loadSpace(slug).then((data) => {
      const phone = data?.clinic.whatsapp?.replace(/\D/g, '') ?? ''
      if (active) setAnnounced({ slug, banners: data?.clinic.banners ?? [] })
      if (active)
        setShelf({
          slug,
          pinned: data?.clinic.clientApp?.services ?? [],
        })
      if (active)
        setContact(
          phone.length >= 10 && phone.length <= 15
            ? { slug, phone: phone.length <= 11 ? `55${phone}` : phone }
            : null,
        )
    })
    return () => {
      active = false
    }
  }, [space?.summary.slug])
  // Gifts she bought that still ask something of her: paying, or sending the link.
  const [bought, setBought] = useState<{ slug: string; list: Gift[] } | null>(null)
  const homeSlug = space?.summary.slug
  useFocusEffect(
    useCallback(() => {
      if (!homeSlug) return
      let active = true
      void fetchGifts(homeSlug)
        .then((list) => active && setBought({ slug: homeSlug, list }))
        .catch(() => {})
      return () => {
        active = false
      }
    }, [homeSlug]),
  )
  const services = useServices()
  if (!account || !space) return null
  const palette = paletteFor(space.summary.theme)
  const upcoming = (appointments ?? [])
    .filter((item) => ['confirmed', 'requested'].includes(displayStatus(item)))
    .sort((a, b) => a.start.localeCompare(b.start))
  const next = upcoming[0]
  const promos = (services ?? []).filter((item: Service) => item.promoPercent)
  const light = 'rgba(255,255,255,0.74)'
  const giftList = gifts && gifts.slug === space.summary.slug ? gifts.list : []
  const gift = giftList[0]
  const giftService = gift?.items.find((part) => part.left > 0)
  const openGift = () =>
    router.push(
      giftList.length > 1 || !giftService
        ? '/servicos'
        : `/agendar?meuPacote=${encodeURIComponent(gift!.id)}&servico=${encodeURIComponent(giftService.serviceId)}`,
    )
  const giftSlides: Slide[] = gift
    ? [
        {
          key: 'gift',
          tone: 'accent',
          onPress: openGift,
          node: (
            <>
              <GiftArt />
              <View
                style={{
                  alignSelf: 'flex-start',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: radius.pill,
                  backgroundColor: 'rgba(255,255,255,0.2)',
                }}
              >
                <Icon name="gift" size={13} color="#fff" />
                <Text style={{ fontFamily: fonts.bodyBold, fontSize: 12, color: '#fff' }}>
                  {giftList.length > 1
                    ? `${giftList.length} presentes para você`
                    : `Presente de ${gift.giftFrom}`}
                </Text>
              </View>
              <View style={{ gap: 4, maxWidth: '64%' }}>
                <Text style={[type.h2, { color: '#fff', fontSize: 22 }]}>
                  {giftList.length > 1 ? 'Seus presentes estão esperando' : `${gift.name} é seu`}
                </Text>
                <Text style={[type.body, { color: '#fff', fontFamily: fonts.bodySemi }]}>
                  {gift.sessionsLeft}{' '}
                  {gift.sessionsLeft === 1 ? 'sessão já paga' : 'sessões já pagas'}
                  {' · '}
                  {gift.expiresOn
                    ? `use até ${new Date(`${gift.expiresOn}T12:00:00Z`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', timeZone: 'UTC' })}`
                    : 'sem prazo para usar'}
                </Text>
              </View>
              <Press
                onPress={openGift}
                style={{
                  alignSelf: 'flex-start',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  borderRadius: radius.pill,
                  backgroundColor: '#fff',
                }}
              >
                <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13.5, color: palette.deep }}>
                  {giftList.length > 1 ? 'Ver presentes' : 'Agendar meu presente'}
                </Text>
                <Icon name="arrow-right" size={16} color={palette.deep} />
              </Press>
            </>
          ),
        },
      ]
    : []

  const voucherSlides = vouchers.slice(0, 3).map((voucher): Slide => ({
    key: `voucher-${voucher.id}`,
    tone: 'accent',
    onPress: () => router.push(voucherHref(voucher)),
    node: (
      <>
        <GiftArt />
        <Text style={[type.kicker, { color: '#fff' }]}>Voucher para você</Text>
        <View style={{ gap: 4, maxWidth: '64%' }}>
          <Text style={[type.h2, { color: '#fff', fontSize: 22 }]}>
            {voucherTitle(voucher, services?.find((item) => item.id === voucher.serviceId)?.name)}
          </Text>
          <Text style={[type.body, { color: '#fff' }]}>Válido até {voucherUntil(voucher)}</Text>
        </View>
        <View
          style={{
            alignSelf: 'flex-start',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderRadius: radius.pill,
            backgroundColor: '#fff',
          }}
        >
          <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13.5, color: palette.deep }}>
            Usar voucher
          </Text>
          <Icon name="arrow-right" size={16} color={palette.deep} />
        </View>
      </>
    ),
  }))
  const pendingGifts = (bought?.slug === space.summary.slug ? bought.list : []).filter(
    (item) =>
      item.status === 'awaiting' || (item.status === 'ready' && item.url && !giftWasSent(item)),
  )

  const slides: Slide[] = [
    // A gift waiting to be used comes first: it is hers and already paid.
    ...giftSlides,
    ...voucherSlides,
    // What the space is announcing comes first.
    ...(announced?.slug === space.summary.slug ? announced.banners : []).map((banner): Slide => ({
      key: `banner-${banner.id}`,
      tone: 'light',
      banner: true,
      // The service family it announces, never the times of one single service.
      onPress: () => {
        const name = services?.find((item) => item.id === banner.serviceId)?.name ?? ''
        const term = name.split(/\s[-–—:]\s|\s\(/)[0].trim()
        router.push(term.length >= 3 ? `/servicos?q=${encodeURIComponent(term)}` : '/servicos')
      },
      node: (
        <Image
          source={{ uri: banner.imageUrl }}
          accessibilityLabel={`Agendar: ${banner.title}`}
          resizeMode="cover"
          style={{ width: '100%', height: '100%' }}
        />
      ),
    })),
    ...(next || !gift
      ? [
          {
            key: 'next',
            tone: 'deep' as const,
            onPress: next
              ? () => router.push(`/agenda?horario=${encodeURIComponent(next.id)}`)
              : undefined,
            node: next ? (
              <>
                <Text style={[type.kicker, { color: light }]}>Seu próximo horário</Text>
                <View style={{ gap: 6 }}>
                  <Text style={[type.h2, { color: '#fff', fontSize: 23 }]}>{next.serviceName}</Text>
                  <Text style={[type.body, { color: light }]}>
                    {relativeDay(next.start)} · {next.start.slice(11, 16)} · {visitLength(next)}
                    {next.professionalName ? `\ncom ${next.professionalName}` : ''}
                  </Text>
                </View>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <StatusBadge appointment={next} />
                  <Press
                    onPress={() => router.push(`/agenda?horario=${encodeURIComponent(next.id)}`)}
                    label="Ver na agenda"
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: 21,
                      backgroundColor: '#fff',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon name="arrow-right" size={18} color={palette.deep} />
                  </Press>
                </View>
              </>
            ) : (
              <>
                <Text style={[type.kicker, { color: light }]}>Nenhum horário marcado</Text>
                <Text style={[type.h2, { color: '#fff', fontSize: 23, maxWidth: 250 }]}>
                  Que tal reservar um tempo para você?
                </Text>
                <Press
                  onPress={() => router.push('/servicos')}
                  style={{
                    alignSelf: 'flex-start',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    borderRadius: radius.pill,
                    backgroundColor: '#fff',
                  }}
                >
                  <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13.5, color: palette.deep }}>
                    Agendar agora
                  </Text>
                  <Icon name="arrow-right" size={16} color={palette.deep} />
                </Press>
              </>
            ),
          },
        ]
      : []),
    ...promos.slice(0, 1).map((service: Service): Slide => ({
      key: `promo-${service.id}`,
      tone: 'accent',
      node: (
        <>
          <Text style={[type.kicker, { color: light }]}>{service.promoPercent}% de desconto</Text>
          <View style={{ gap: 4 }}>
            <Text style={[type.h2, { color: '#fff', fontSize: 23 }]}>{service.name}</Text>
            {service.promoPriceCents != null && (
              <Text style={[type.body, { color: light }]}>
                {service.priceType === 'from' ? 'A partir de: de' : 'De'}{' '}
                {money(service.priceCents)} por {money(service.promoPriceCents)}
              </Text>
            )}
          </View>
          <Press
            onPress={() => router.push('/servicos?promocao=1')}
            style={{
              alignSelf: 'flex-start',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 14,
              paddingVertical: 10,
              borderRadius: radius.pill,
              backgroundColor: '#fff',
            }}
          >
            <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13.5, color: palette.deep }}>
              Ver promoções
            </Text>
            <Icon name="arrow-right" size={16} color={palette.deep} />
          </Press>
        </>
      ),
    })),
    ...(space.summary.address || space.summary.city
      ? [
          {
            key: 'where',
            tone: 'light',
            node: (
              <>
                <Text style={[type.kicker, { color: palette.muted }]}>Onde fica</Text>
                <View style={{ gap: 4 }}>
                  <Text style={[type.h2, { color: palette.deep, fontSize: 21 }]}>
                    {space.summary.name}
                  </Text>
                  <Text style={[type.body, { color: palette.muted }]}>
                    {[space.summary.address, space.summary.city].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Press
                  onPress={() => router.push('/localizacao')}
                  style={{
                    alignSelf: 'flex-start',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    borderRadius: radius.pill,
                    ...deepFill(palette),
                  }}
                >
                  <Icon name="map-pin" size={15} color="#fff" />
                  <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13.5, color: '#fff' }}>
                    Ver no mapa
                  </Text>
                </Press>
              </>
            ),
          } satisfies Slide,
        ]
      : []),
  ]

  const actions: {
    label: string
    icon: IconName
    href: '/servicos' | '/agenda' | '/historico' | '/notificacoes'
  }[] = [
    { label: 'Agendar', icon: 'plus', href: '/servicos' },
    { label: 'Meus horários', icon: 'calendar', href: '/agenda' },
    { label: 'Histórico', icon: 'clock', href: '/historico' },
  ]
  const actionColors = ['#445061', '#7953e8', '#e5910b', '#18a956']

  return (
    <ScrollView
      ref={pageScroll}
      {...bounce}
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingBottom: insets.bottom + 120, gap: 22 }}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#fff" />
      }
    >
      <View
        style={{
          ...deepFill(palette),
          paddingTop: insets.top + 14,
          paddingHorizontal: 20,
          paddingBottom: 26,
          borderBottomLeftRadius: 34,
          borderBottomRightRadius: 34,
          overflow: 'hidden',
          gap: 6,
        }}
      >
        <Lines />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 22 }}>
          <Press
            onPress={() => router.push('/espacos')}
            label="Trocar de espaço"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              padding: 5,
              paddingRight: 12,
              borderRadius: radius.pill,
              backgroundColor: 'rgba(255,255,255,0.13)',
            }}
          >
            <SpaceLogo space={space.summary} size={30} inverted />
            <Text
              numberOfLines={1}
              style={{ fontFamily: fonts.bodySemi, fontSize: 13.5, color: '#fff', maxWidth: 170 }}
            >
              {space.summary.name}
            </Text>
            <Icon name="chevron-down" size={15} color="#fff" />
          </Press>
          <View style={{ flex: 1 }} />
          <Press
            onPress={() => router.push('/notificacoes')}
            label={unread ? `Notificações, ${unread} não lidas` : 'Notificações'}
            style={{
              width: 42,
              height: 42,
              borderRadius: 21,
              backgroundColor: 'rgba(255,255,255,0.13)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="bell" size={19} color="#fff" />
            {unread > 0 && (
              <View
                style={{
                  position: 'absolute',
                  top: -3,
                  right: -3,
                  minWidth: 19,
                  height: 19,
                  paddingHorizontal: 5,
                  borderRadius: 10,
                  backgroundColor: '#fff',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, color: palette.deep }}>
                  {unread > 9 ? '9+' : unread}
                </Text>
              </View>
            )}
          </Press>
          <Press onPress={() => router.push('/perfil')} label="Seu perfil">
            <Avatar name={account.name} photo={anamnesis?.photo} size={42} />
          </Press>
        </View>
        <Enter>
          <Text style={{ fontFamily: fonts.bodySemi, fontSize: 15, color: light }}>
            Olá, {firstName(account.name)}
          </Text>
          <Text style={[type.h1, { color: '#fff', marginTop: 4 }]}>O que vamos cuidar hoje?</Text>
        </Enter>
        <View
          style={{
            marginTop: 16,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            minHeight: 52,
            borderRadius: 18,
            paddingHorizontal: 16,
            backgroundColor: '#fff',
          }}
        >
          <Icon name="search" size={18} color={palette.muted} />
          <TextInput
            accessibilityLabel="Buscar serviço"
            placeholder="Buscar serviço"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            onSubmitEditing={() => router.push(`/servicos?q=${encodeURIComponent(query)}`)}
            style={[type.body, { flex: 1 }]}
          />
        </View>
      </View>

      <PendingPayment />
      <Enter delay={120}>
        <Slider slides={slides} />
      </Enter>

      <Enter delay={200} style={{ flexDirection: 'row', paddingHorizontal: 20 }}>
        {actions.map((action, index) => (
          <View key={action.label} style={{ flex: 1, alignItems: 'center' }}>
            <Press
              onPress={() => router.push(action.href)}
              label={action.label}
              style={{ alignItems: 'center', gap: 8 }}
            >
              <View
                style={[
                  {
                    width: 58,
                    height: 58,
                    borderRadius: 22,
                    backgroundColor: actionColors[index],
                    alignItems: 'center',
                    justifyContent: 'center',
                  },
                  shadow,
                ]}
              >
                <Icon name={action.icon} size={20} color="#fff" />
                {action.href === '/notificacoes' && unread > 0 && (
                  <View
                    style={{
                      position: 'absolute',
                      top: 10,
                      right: 12,
                      width: 9,
                      height: 9,
                      borderRadius: 5,
                      backgroundColor: palette.accent,
                    }}
                  />
                )}
              </View>
              <Text style={{ fontFamily: fonts.bodySemi, fontSize: 12.5, color: colors.ink }}>
                {action.label}
              </Text>
            </Press>
          </View>
        ))}
        {contact?.slug === space.summary.slug && (
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Press
              onPress={() => {
                void Linking.openURL(`https://wa.me/${contact.phone}`).catch(() =>
                  Alert.alert('Não foi possível abrir o WhatsApp.'),
                )
              }}
              label="Falar com o espaço"
              style={{ alignItems: 'center', gap: 8 }}
            >
              <View
                style={[
                  {
                    width: 58,
                    height: 58,
                    borderRadius: 22,
                    backgroundColor: actionColors[3],
                    alignItems: 'center',
                    justifyContent: 'center',
                  },
                  shadow,
                ]}
              >
                <Icon name="message-circle" size={20} color="#fff" />
              </View>
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  fontSize: 12.5,
                  color: colors.ink,
                  textAlign: 'center',
                }}
              >
                Falar com o{'\n'}espaço
              </Text>
            </Press>
          </View>
        )}
      </Enter>

      {pendingGifts.length > 0 && (
        <Enter delay={220} style={{ paddingHorizontal: 20, gap: 10 }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'baseline',
            }}
          >
            <Text style={type.h2}>Presentes</Text>
            <Press onPress={() => router.push('/presentes')}>
              <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13.5, color: palette.accent }}>
                Seus presentes
              </Text>
            </Press>
          </View>
          {pendingGifts.map((item) => {
            const ready = item.status === 'ready'
            return (
              <View
                key={item.id}
                style={[
                  { gap: 12, padding: 16, borderRadius: 22, backgroundColor: colors.card },
                  shadow,
                ]}
              >
                <View style={{ gap: 2 }}>
                  <Text style={type.strong}>Para {item.recipientName}</Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    {item.packageName} · {giftStatusText(item)}
                  </Text>
                </View>
                <Press
                  onPress={() => {
                    if (!ready)
                      return router.push({ pathname: '/presentes', params: { pagar: item.id } })
                    void sendGiftByWhatsapp(item, space.summary.name)
                      .then(() => markGiftSent(item))
                      .catch(() => Alert.alert('Não foi possível abrir o WhatsApp.'))
                  }}
                  style={{
                    minHeight: 46,
                    paddingHorizontal: 16,
                    borderRadius: 15,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: ready ? '#168a45' : palette.deep,
                  }}
                >
                  <Text style={{ color: '#fff', fontFamily: fonts.bodyBold }}>
                    {ready
                      ? 'Enviar pelo WhatsApp'
                      : !item.directPix
                        ? 'Concluir pagamento'
                        : item.directPix.reported && !item.directPix.disputed
                          ? 'Acompanhar'
                          : 'Ver código Pix'}
                  </Text>
                </Press>
              </View>
            )
          })}
        </Enter>
      )}

      {upcoming.length > 1 && (
        <Enter delay={240} style={{ paddingHorizontal: 20, gap: 10 }}>
          <Text style={type.h2}>Próximos horários</Text>
          {upcoming.slice(1, 4).map((item) => (
            <Press
              key={item.id}
              onPress={() => router.push(`/agenda?horario=${encodeURIComponent(item.id)}`)}
              style={[
                {
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 14,
                  borderRadius: 20,
                  backgroundColor: colors.card,
                },
                shadow,
              ]}
            >
              <View
                style={{
                  width: 50,
                  paddingVertical: 7,
                  borderRadius: 15,
                  backgroundColor: palette.light,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontFamily: fonts.display, fontSize: 19, color: palette.deep }}>
                  {item.start.slice(8, 10)}
                </Text>
                <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, color: palette.deep }}>
                  {item.start.slice(11, 16)}
                </Text>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={type.strong} numberOfLines={1}>
                  {item.serviceName}
                </Text>
                <Text style={[type.small, { color: palette.muted }]}>
                  {relativeDay(item.start)}
                </Text>
              </View>
              <StatusBadge appointment={item} />
            </Press>
          ))}
        </Enter>
      )}

      <Enter delay={280} style={{ gap: 12 }}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            paddingHorizontal: 20,
          }}
        >
          <Text style={type.h2}>Serviços</Text>
          <Press onPress={() => router.push('/servicos')}>
            <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13.5, color: palette.accent }}>
              Ver todos
            </Text>
          </Press>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 12, paddingBottom: 14 }}
        >
          {homeServices(
            services ?? [],
            shelf?.slug === space.summary.slug ? shelf.pinned : [],
            10,
            seed,
          ).map((service, index) => {
            const dark = index === 0
            const art = serviceArt(service)
            return (
              <Press
                key={service.id}
                onPress={() => router.push(`/agendar?servico=${service.id}`)}
                style={[
                  {
                    width: 184,
                    // Same height whatever the name takes, one or two lines.
                    height: 262,
                    borderRadius: 28,
                    overflow: 'hidden',
                    paddingBottom: 16,
                    gap: 6,
                    backgroundColor: dark ? palette.deep : colors.card,
                  },
                  shadow,
                ]}
              >
                <View
                  style={{
                    height: 112,
                    marginBottom: 4,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: dark ? 'rgba(255,255,255,0.12)' : palette.light,
                  }}
                >
                  {art ? (
                    <Image
                      source={art}
                      resizeMode="cover"
                      style={{ width: '100%', height: '100%' }}
                    />
                  ) : (
                    <Text
                      style={{
                        fontFamily: fonts.display,
                        fontSize: 40,
                        color: dark ? '#fff' : palette.accent,
                      }}
                    >
                      {service.name.slice(0, 1)}
                    </Text>
                  )}
                  {service.promoPercent ? (
                    <Text
                      style={{
                        position: 'absolute',
                        top: 10,
                        left: 10,
                        overflow: 'hidden',
                        paddingHorizontal: 9,
                        paddingVertical: 3,
                        borderRadius: radius.pill,
                        backgroundColor: '#fff',
                        fontFamily: fonts.bodyBold,
                        fontSize: 11.5,
                        color: palette.deep,
                      }}
                    >
                      -{service.promoPercent}%
                    </Text>
                  ) : null}
                </View>
                <View style={{ flex: 1, gap: 4, paddingHorizontal: 16 }}>
                  <Text
                    numberOfLines={1}
                    style={[type.small, { color: dark ? light : palette.muted }]}
                  >
                    {service.category}
                  </Text>
                  <Text
                    numberOfLines={2}
                    style={{
                      fontFamily: fonts.display,
                      fontSize: 17,
                      lineHeight: 20,
                      color: dark ? '#fff' : colors.ink,
                    }}
                  >
                    {service.name}
                  </Text>
                </View>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingLeft: 16,
                    paddingRight: 12,
                  }}
                >
                  <Text
                    numberOfLines={2}
                    style={[type.small, { flex: 1, color: dark ? light : palette.muted }]}
                  >
                    {priceLabel(service)} · {durationLabel(service.durationMinutes)}
                  </Text>
                  <View
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 18,
                      backgroundColor: dark ? '#fff' : palette.deep,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon name="arrow-right" size={17} color={dark ? palette.deep : '#fff'} />
                  </View>
                </View>
              </Press>
            )
          })}
        </ScrollView>
      </Enter>
    </ScrollView>
  )
}

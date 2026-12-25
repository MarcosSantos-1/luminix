import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Image, RefreshControl, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { loadSpace, type Service, type HomeService } from '../api'
import { initials } from '../format'
import {
  awaitsPresence,
  displayStatus,
  fetchPackages,
  type Policy,
  type SpacePackages,
  useStore,
  type Appointment,
} from '../store'
import { deepFill, colors, fonts, paletteFor, radius, type Palette } from '../theme'
import { PendingPayment } from './pending-payment'
import { Enter, Icon, Press, type, type IconName, useTopBounce } from './index'
import avatarFemale from '../../assets/brand/avatar-f.png'
import avatarMale from '../../assets/brand/avatar-m.png'

/** Today on the device, as YYYY-MM-DD. */
function localToday() {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/**
 * Services a client can pick now. A special-agenda service (manual release, or one that needs a
 * machine released by date) only shows while it has an open date from today on.
 */
export function bookable(services: Service[], today = localToday()) {
  return services.filter((service) => {
    const special = service.bookingMode === 'manual_release' || Array.isArray(service.rentalDates)
    return !special || (service.rentalDates ?? []).some((date) => date >= today)
  })
}

/**
 * Services of the active space, from the public projection. `null` while loading. Only what can
 * be booked now by her, unless `all` (to reschedule something already booked, or to give a gift to
 * somebody else).
 */
export function useServices(all = false) {
  const { space, blockedServiceIds } = useStore()
  const slug = space?.summary.slug ?? null
  const [result, setResult] = useState<{ slug: string; services: Service[] } | null>(null)
  useEffect(() => {
    if (!slug) return
    let active = true
    void loadSpace(slug).then((found) => {
      if (!active) return
      const photos = new Map(
        [...(found?.clinic.featured ?? []), ...(found?.clinic.servicePhotos ?? [])].map((item) => [
          item.serviceId,
          item.photoUrl,
        ]),
      )
      const services = (found?.clinic.services ?? []).map((service) => ({
        ...service,
        spaceCategory: found?.clinic.spaceCategory ?? found?.clinic.heroCategory,
        photoUrl: photos.get(service.id) || service.photoUrl,
      }))
      setResult({ slug, services })
    })
    return () => {
      active = false
    }
  }, [slug])
  if (!result || result.slug !== slug) return null
  if (all) return result.services
  return bookable(result.services).filter((item) => !blockedServiceIds.includes(item.id))
}

/** The space's home visit offer, or null. */
export function useHomeService() {
  const { space } = useStore()
  const slug = space?.summary.slug ?? null
  const [result, setResult] = useState<{ slug: string; data: HomeService | null } | null>(null)
  useEffect(() => {
    if (!slug) return
    let active = true
    void loadSpace(slug).then((found) => {
      if (active) setResult({ slug, data: found?.clinic.homeService ?? null })
    })
    return () => {
      active = false
    }
  }, [slug])
  return result && result.slug === slug ? result.data : null
}

export function usePackages() {
  const { space } = useStore()
  const slug = space?.summary.slug
  const [catalog, setCatalog] = useState<{ slug: string; data: SpacePackages } | null>(null)
  useEffect(() => {
    if (!slug) return
    let active = true
    void fetchPackages(slug)
      .then((data) => {
        if (active) setCatalog({ slug, data })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [slug])
  return catalog && catalog.slug === slug ? catalog.data : null
}

export function usePalette() {
  const { space } = useStore()
  return paletteFor(space?.summary.theme)
}

/** Scrollable tab page with the title block, pull to refresh and room for the floating bar. */
export function TabPage({
  title,
  kicker,
  action,
  children,
}: {
  title: string
  kicker?: string
  action?: ReactNode
  children: ReactNode
}) {
  const insets = useSafeAreaInsets()
  const { space, refresh, refreshing } = useStore()
  const palette = paletteFor(space?.summary.theme)
  const bounce = useTopBounce()
  const pageScroll = useRef<ScrollView>(null)
  useFocusEffect(
    useCallback(() => {
      pageScroll.current?.scrollTo({ y: 0, animated: false })
    }, []),
  )
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        ref={pageScroll}
        {...bounce}
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: 20,
          paddingTop: insets.top + 20,
          paddingBottom: insets.bottom + 120,
          gap: 18,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={palette.deep} />
        }
      >
        <Enter style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={[type.small, { color: palette.muted }]}>
              {kicker ?? space?.summary.name}
            </Text>
            <Text style={[type.h1, { marginTop: 2 }]}>{title}</Text>
          </View>
          {action}
        </Enter>
        <PendingPayment />
        {children}
      </ScrollView>
      {/* Solid strip under the status bar: content never scrolls behind the clock. */}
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
    </View>
  )
}

/** Friendly empty state. */
export function EmptyState({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  const palette = usePalette()
  return (
    <Enter
      delay={120}
      style={{
        padding: 26,
        borderRadius: radius.card,
        backgroundColor: colors.card,
        alignItems: 'center',
        gap: 10,
      }}
    >
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 24,
          backgroundColor: palette.light,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={icon} size={26} color={palette.deep} />
      </View>
      <Text style={[type.h2, { fontSize: 19, textAlign: 'center' }]}>{title}</Text>
      <Text style={[type.body, { textAlign: 'center', color: palette.muted }]}>{body}</Text>
    </Enter>
  )
}

export function Avatar({
  name,
  photo,
  gender,
  size = 44,
}: {
  name: string
  photo?: string | null
  gender?: 'male' | 'female' | null
  size?: number
}) {
  const palette = usePalette()
  const [failedPhoto, setFailedPhoto] = useState(false)
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        backgroundColor: palette.light,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {photo && !failedPhoto ? (
        <Image
          source={{ uri: photo }}
          onError={() => setFailedPhoto(true)}
          style={{ width: size, height: size }}
        />
      ) : gender ? (
        <Image
          source={gender === 'male' ? avatarMale : avatarFemale}
          resizeMode="cover"
          style={{ width: size, height: size }}
        />
      ) : (
        <Text style={{ fontFamily: fonts.display, fontSize: size * 0.36, color: palette.deep }}>
          {initials(name)}
        </Text>
      )}
    </View>
  )
}

const statusText = {
  requested: 'A confirmar',
  confirmed: 'Confirmado',
  done: 'Realizado',
  cancelled: 'Cancelado',
} as const

const statusColors = {
  requested: { bg: '#fdf1d7', fg: '#7a5200' },
  confirmed: { bg: '#dff3e6', fg: '#14613a' },
  done: { bg: '#ececf1', fg: '#3d3d47' },
  cancelled: { bg: '#ececf1', fg: '#5b5b66' },
}

export function StatusBadge({ appointment }: { appointment: Appointment }) {
  const status = displayStatus(appointment)
  const pending = awaitsPresence(appointment)
  const color = pending ? { bg: '#b45309', fg: '#fff' } : statusColors[status]
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: radius.pill,
        backgroundColor: color.bg,
      }}
    >
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11.5, color: color.fg }}>
        {/* Home visit: a suggested time (0099), or waiting for the space to approve (0096). */}
        {appointment.proposedStart && (status === 'requested' || status === 'confirmed')
          ? '🏠 Novo horário sugerido'
          : pending
            ? 'Confirme sua presença'
            : appointment.atHome && status === 'requested'
              ? '🏠 Pendente aprovação'
              : `${appointment.atHome && status === 'confirmed' ? '🏠 ' : ''}${statusText[status]}`}
      </Text>
    </View>
  )
}

export const money = (cents: number) =>
  `R$ ${(cents / 100)
    .toFixed(2)
    .replace('.', ',')
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`

/** What the client is told before paying, matching the retention the Stripe will apply. */
export function depositRefundNote(
  retention: { lateChangePercent: number; noShowPercent: number } | null | undefined,
  online: boolean,
) {
  if (!online)
    return 'O espaço trata a devolução do Pix diretamente com você, conforme a regra combinada.'
  const late = retention?.lateChangePercent ?? 0
  const missed = retention?.noShowPercent ?? 0
  if (late <= 0 && missed <= 0)
    return 'Se você cancelar, o espaço cancelar ou você faltar, devolvemos pela Stripe o valor pago.'
  if (late <= 0)
    return 'Dentro do prazo, devolvemos tudo. Se faltar sem avisar, o espaço fica com o sinal e devolvemos o que passou dele.'
  return 'Dentro do prazo, devolvemos tudo. Depois do prazo ou se faltar, o espaço fica com o sinal e devolvemos o que passou dele.'
}

/** What the space keeps of a Pix deposit: a late cancel and a no-show have separate rules. */
export function pixDepositLoss(
  deposit: number,
  retention: { lateChangePercent: number; noShowPercent: number } | null | undefined,
) {
  const late = Math.round((deposit * (retention?.lateChangePercent ?? 0)) / 100)
  const missed = Math.round((deposit * (retention?.noShowPercent ?? 0)) / 100)
  const kept = (cents: number) =>
    cents >= deposit ? `todo o sinal (${money(cents)})` : `${money(cents)} do sinal`
  if (!late && !missed) return 'Se cancelar depois do prazo ou faltar, o espaço devolve o sinal.'
  if (late === missed)
    return `Se cancelar depois desse prazo ou faltar sem avisar, o espaço fica com ${kept(late)}.`
  return `Se cancelar depois desse prazo, o espaço ${late ? `fica com ${kept(late)}` : 'devolve o sinal'}. Se faltar sem avisar, ${missed ? `fica com ${kept(missed)}` : 'devolve o sinal'}.`
}

/** Deposit of a service right now (ADR-042): the service's own amount, or the clinic percent. */
export function depositOf(service: Service, policy: Policy | null) {
  if (service.priceType === 'quote' || !policy?.deposit?.serviceIds.includes(service.id))
    return null
  const price = service.promoPriceCents ?? service.priceCents
  if (price <= 0) return null
  const own = policy.deposit.amounts?.find((item) => item.id === service.id)
  if (own?.cents) return Math.min(price, own.cents)
  const percent = own?.percent ?? policy.deposit.percent
  return percent ? Math.min(price, Math.max(1, Math.round((price * percent) / 100))) : null
}

/** A package the space sells: same card in Serviços and in Agendar. */
export function PackageCard({
  name,
  kind,
  singleCents,
  sessions,
  priceCents,
  palette,
  onPress,
}: {
  name: string
  kind?: string
  /** The same sessions bought one by one. */
  singleCents?: number | null
  sessions: number
  priceCents: number
  palette: Palette
  onPress: () => void
}) {
  return (
    <Press
      label={`Agendar pacote ${name}`}
      onPress={onPress}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 14,
          padding: 16,
          borderRadius: 20,
          ...deepFill(palette),
        },
        {
          shadowColor: palette.deep,
          shadowOpacity: 0.2,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 7 },
          elevation: 4,
        },
      ]}
    >
      <View
        style={{
          width: 46,
          height: 46,
          borderRadius: 15,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'rgba(255,255,255,0.14)',
        }}
      >
        <Icon name="gift" size={21} color="#fff" />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text
          style={{
            fontFamily: fonts.bodySemi,
            fontSize: 11.5,
            color: 'rgba(255,255,255,0.7)',
            letterSpacing: 0.6,
          }}
        >
          {kind === 'combo' ? 'COMBO' : 'PACOTE'} · {sessions}{' '}
          {sessions === 1 ? 'SESSÃO' : 'SESSÕES'}
        </Text>
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 15.5, color: '#fff' }}>
          {name.replace(/\s·\s\d+\s+sess(ões|ão)$/i, '')}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {singleCents != null && singleCents > priceCents && (
          <Text
            style={{
              fontFamily: fonts.bodySemi,
              fontSize: 12,
              color: 'rgba(255,255,255,0.75)',
              textDecorationLine: 'line-through',
            }}
          >
            {money(singleCents)}
          </Text>
        )}
        <Text style={{ fontFamily: fonts.display, fontSize: 16, color: '#fff' }}>
          {money(priceCents)}
        </Text>
      </View>
    </Press>
  )
}

/** Linha que separa as categorias nas listas, como na área do cliente da web. */
export function CategoryHeading({ name, count }: { name: string; count: number }) {
  const palette = usePalette()
  return (
    <View
      accessibilityRole="header"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 8 }}
    >
      <View style={{ width: 6, height: 22, borderRadius: 999, backgroundColor: palette.accent }} />
      <Text
        numberOfLines={1}
        style={{ maxWidth: '62%', fontFamily: fonts.display, fontSize: 17, color: palette.deep }}
      >
        {name}
      </Text>
      <View
        style={{
          flex: 1,
          height: 2,
          borderRadius: 2,
          backgroundColor: palette.accent,
          opacity: 0.3,
        }}
      />
      <Text style={[type.small, { color: palette.muted }]}>
        {count} {count === 1 ? 'serviço' : 'serviços'}
      </Text>
    </View>
  )
}

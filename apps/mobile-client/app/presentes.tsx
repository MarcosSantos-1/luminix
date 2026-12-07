import { useLocalSearchParams, useRouter } from 'expo-router'
import { openPayment } from '../src/payment-browser'
import { useCallback, useEffect, useState } from 'react'
import { AppState, Linking, ScrollView, Share, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { formatMoney } from '../src/api'
import {
  buyGift,
  fetchGifts,
  keepGift,
  renewGiftLink,
  resumeGiftPayment,
  useStore,
  type Gift,
} from '../src/store'
import { colors, deepFill, fonts, shadow } from '../src/theme'
import { Button, ErrorText, Field, Icon, Lines, Press, type, type IconName } from '../src/ui'
import { LoadingStatus } from '../src/ui/loading'
import { usePackages, usePalette, useServices } from '../src/ui/space'

// Presente (ADR-049): buy a package for someone and send the link yourself.

const card = { backgroundColor: colors.card, borderRadius: 22, padding: 16, gap: 10, ...shadow }

const statusLabel: Record<Gift['status'], string> = {
  awaiting: 'Aguardando pagamento',
  ready: 'Pronto para enviar',
  claimed: 'Resgatado',
  kept: 'Ficou com você',
  unclaimed: 'Ninguém resgatou',
  expired: 'Pagamento não concluído',
}

const shortDate = (value: string) =>
  new Date(value.length === 10 ? `${value}T12:00:00Z` : value).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'short',
    timeZone: value.length === 10 ? 'UTC' : 'America/Sao_Paulo',
  })

function shareText(gift: Gift, spaceName: string) {
  const name = gift.recipientName.split(' ')[0]
  return `${name}, tenho um presente para você: ${gift.packageName} no ${spaceName}. Abra o link para ver e resgatar: ${gift.url}`
}

function Chip({
  label,
  icon,
  color,
  onPress,
}: {
  label: string
  icon: IconName
  color: string
  onPress: () => void
}) {
  return (
    <Press
      onPress={onPress}
      label={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 14,
        minHeight: 40,
        borderRadius: 12,
        backgroundColor: colors.bg,
      }}
    >
      <Icon name={icon} size={15} color={color} />
      <Text style={{ fontFamily: fonts.bodyBold, color, fontSize: 14 }}>{label}</Text>
    </Press>
  )
}

/** How the person who got it is using the gift (claimed or kept). */
function usageText(gift: {
  status: string
  recipientName: string
  usage?: {
    sessionsTotal: number
    sessionsBooked: number
    sessionsDone: number
    nextVisit: string | null
    expiresOn: string | null
  } | null
}) {
  const usage = gift.usage
  if (!usage) return null
  const who = gift.status === 'kept' ? 'Você' : gift.recipientName.split(' ')[0]
  const total = `${usage.sessionsTotal} ${usage.sessionsTotal === 1 ? 'sessão' : 'sessões'}`
  const parts: string[] = []
  if (usage.nextVisit) {
    const when = new Date(usage.nextVisit).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo',
    })
    parts.push(`${who} agendou para ${when.replace(',', ' às')}`)
  }
  if (usage.sessionsDone > 0) parts.push(`usou ${usage.sessionsDone} de ${total}`)
  else if (!usage.nextVisit) parts.push(`${who} ainda não agendou`)
  if (usage.expiresOn && usage.sessionsDone < usage.sessionsTotal)
    parts.push(
      `vale até ${new Date(`${usage.expiresOn}T12:00:00Z`).toLocaleDateString('pt-BR', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })}`,
    )
  const text = parts.join(' · ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export default function GiftsScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const palette = usePalette()
  const params = useLocalSearchParams<{ pacote?: string; servico?: string; pagamento?: string }>()
  const { space } = useStore()
  const slug = space?.summary.slug
  const catalog = usePackages()
  const services = useServices()
  const [gifts, setGifts] = useState<Gift[] | null>(null)
  const [chosen, setChosen] = useState<{ kind: 'package' | 'service'; id: string } | null>(
    params.servico
      ? { kind: 'service', id: params.servico }
      : params.pacote
        ? { kind: 'package', id: params.pacote }
        : null,
  )
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [method, setMethod] = useState<'pix' | 'card'>('pix')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [keeping, setKeeping] = useState<string | null>(null)
  // Back from Stripe (or the push): show "confirming" and then the green "paid".
  const [returned, setReturned] = useState(params.pagamento === 'ok')

  const load = useCallback(async () => {
    if (!slug) return
    try {
      setGifts(await fetchGifts(slug))
    } catch {
      // The list stays as it was; the next focus tries again.
    }
  }, [slug])
  useEffect(() => {
    void load()
    // Back from Stripe's page: the link shows up once the payment is confirmed.
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load()
    })
    return () => listener.remove()
  }, [load])
  const waiting = gifts?.some((item) => item.status === 'awaiting') ?? false
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => void load(), 5000)
    const stop = setTimeout(() => clearInterval(timer), 120_000)
    return () => {
      clearInterval(timer)
      clearTimeout(stop)
    }
  }, [waiting, load])

  if (!space || !slug) return null
  // What can be given: the packages and the fixed-price treatments (paid in the app).
  const offer = catalog?.payment.app
    ? [
        ...catalog.packages.map((item) => ({
          kind: 'package' as const,
          id: item.id,
          name: item.name,
          detail: item.items.map((part) => `${part.sessions}× ${part.name}`).join(' · '),
          priceCents: item.priceCents,
        })),
        ...(services ?? [])
          .filter(
            (item) => item.priceType === 'fixed' && (item.promoPriceCents ?? item.priceCents) >= 50,
          )
          .map((item) => ({
            kind: 'service' as const,
            id: item.id,
            name: item.name,
            detail: '1 atendimento',
            priceCents: item.promoPriceCents ?? item.priceCents,
          })),
      ]
    : []
  const pack = offer.find((item) => item.kind === chosen?.kind && item.id === chosen?.id) ?? null

  async function pay() {
    if (!pack) return
    if (!name.trim()) return setError('Escreva o nome de quem vai ganhar.')
    setBusy(true)
    setError('')
    const result = await buyGift(slug!, {
      item: { kind: pack.kind, id: pack.id },
      recipientName: name,
      message,
      method,
    })
    setBusy(false)
    if (result.error || !result.value) return setError(result.error ?? '')
    setChosen(null)
    setName('')
    setMessage('')
    await load()
    // Stripe opens inside the app; when it closes, the list shows the payment.
    const outcome = await openPayment(result.value.paymentUrl)
    if (outcome === 'failed') await Linking.openURL(result.value.paymentUrl)
    setReturned(true)
    await load()
  }

  async function send(gift: Gift) {
    if (!gift.url) return
    await Share.share({ message: shareText(gift, space!.summary.name) }).catch(() => undefined)
  }

  async function whatsapp(gift: Gift) {
    const text = encodeURIComponent(shareText(gift, space!.summary.name))
    await Linking.openURL(`whatsapp://send?text=${text}`).catch(() =>
      Linking.openURL(`https://wa.me/?text=${text}`),
    )
  }

  async function renew(gift: Gift) {
    const result = await renewGiftLink(slug!, gift.id)
    if (result.error) return setError(result.error)
    await load()
  }

  async function resume(gift: Gift) {
    const result = await resumeGiftPayment(slug!, gift.id)
    if (result.value) {
      await openPayment(result.value.url)
      setReturned(true)
      await load()
    } else {
      setError(result.error ?? '')
      await load()
    }
  }

  async function keep(gift: Gift) {
    if (keeping !== gift.id) return setKeeping(gift.id)
    const result = await keepGift(slug!, gift.id)
    setKeeping(null)
    if (result.error) return setError(result.error)
    await load()
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        padding: 20,
        paddingTop: insets.top + 14,
        paddingBottom: insets.bottom + 30,
        gap: 14,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Press
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/servicos'))}
          label="Voltar"
          style={{
            width: 44,
            height: 44,
            borderRadius: 15,
            backgroundColor: colors.card,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="arrow-left" size={19} color={colors.ink} />
        </Press>
        <Text style={type.h2}>Presentes</Text>
      </View>

      {returned && waiting && (
        <View style={[card, { flexDirection: 'row', alignItems: 'center' }]}>
          <Icon name="clock" size={20} color={palette.deep} />
          <Text style={[type.body, { flex: 1 }]}>
            Confirmando o pagamento. O link para enviar aparece aqui em instantes.
          </Text>
        </View>
      )}
      {returned && !waiting && gifts?.[0]?.status === 'ready' && (
        <View
          style={{
            flexDirection: 'row',
            gap: 10,
            alignItems: 'center',
            padding: 16,
            borderRadius: 18,
            backgroundColor: '#1a9a57',
          }}
        >
          <Icon name="check-circle" size={20} color="#fff" />
          <Text style={{ flex: 1, color: '#fff', fontFamily: fonts.bodyBold }}>
            Pagamento confirmado! Agora envie o link para {gifts[0].recipientName.split(' ')[0]}.
          </Text>
        </View>
      )}

      {catalog && !catalog.payment.app && (
        <View style={card}>
          <Text style={type.strong}>Presentes indisponíveis</Text>
          <Text style={[type.small, { color: palette.muted }]}>
            {space.summary.name} ainda não recebe pacotes pelo app. Fale com o espaço para
            presentear.
          </Text>
        </View>
      )}

      {pack ? (
        <View style={{ gap: 14 }}>
          <View style={{ padding: 18, borderRadius: 22, ...deepFill(palette), overflow: 'hidden' }}>
            <Lines />
            <Text style={{ color: 'rgba(255,255,255,0.8)', fontFamily: fonts.bodyBold }}>
              Você vai presentear
            </Text>
            <Text style={{ color: '#fff', fontFamily: fonts.display, fontSize: 22 }}>
              {pack.name}
            </Text>
            <Text style={{ color: '#fff', fontFamily: fonts.bodySemi }}>
              {pack.detail} · {formatMoney(pack.priceCents)}
            </Text>
            <Press onPress={() => setChosen(null)} label="Trocar pacote" style={{ marginTop: 8 }}>
              <Text style={{ color: '#fff', fontFamily: fonts.bodyBold }}>Trocar</Text>
            </Press>
          </View>
          <Field
            label="Para quem é"
            value={name}
            onChangeText={setName}
            maxLength={60}
            placeholder="Nome de quem vai ganhar"
            palette={palette}
          />
          <Field
            label="Mensagem (opcional)"
            value={message}
            onChangeText={setMessage}
            maxLength={280}
            multiline
            placeholder="Ex.: Feliz aniversário! Você merece esse cuidado."
            palette={palette}
            style={{ minHeight: 80, textAlignVertical: 'top' }}
          />
          <Text style={type.strong}>Como pagar</Text>
          {(
            [
              { value: 'pix', label: 'Pix', hint: 'Na hora', icon: 'zap' },
              { value: 'card', label: 'Cartão', hint: 'À vista', icon: 'credit-card' },
            ] as const
          ).map((item) => (
            <Press
              key={item.value}
              onPress={() => setMethod(item.value)}
              selected={method === item.value}
              style={[
                card,
                {
                  flexDirection: 'row',
                  alignItems: 'center',
                  borderWidth: 2,
                  borderColor: method === item.value ? palette.deep : 'transparent',
                },
              ]}
            >
              <Icon name={item.icon} size={20} color={palette.deep} />
              <View style={{ flex: 1 }}>
                <Text style={type.strong}>{item.label}</Text>
                <Text style={[type.small, { color: palette.muted }]}>{item.hint}</Text>
              </View>
              <Icon
                name={method === item.value ? 'check-circle' : 'circle'}
                size={20}
                color={palette.deep}
              />
            </Press>
          ))}
          <Text style={[type.small, { color: palette.muted }]}>
            Depois do pagamento, você envia o link pelo WhatsApp. Quem ganhar cria a conta no
            Luminix e recebe o presente já pago. Se ninguém resgatar, ele fica com você.
          </Text>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button
            label={busy ? 'Abrindo pagamento…' : `Pagar ${formatMoney(pack.priceCents)}`}
            icon="gift"
            palette={palette}
            disabled={busy}
            onPress={() => void pay()}
          />
        </View>
      ) : (
        offer.length > 0 && (
          <View style={{ gap: 10 }}>
            <Text style={type.strong}>Escolha o presente</Text>
            {offer.map((item) => (
              <Press
                key={`${item.kind}-${item.id}`}
                onPress={() => setChosen({ kind: item.kind, id: item.id })}
                label={`Presentear ${item.name}`}
                style={[card, { flexDirection: 'row', alignItems: 'center' }]}
              >
                <View
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 14,
                    ...deepFill(palette),
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="gift" size={19} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={type.strong}>{item.name}</Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    {item.detail} · {formatMoney(item.priceCents)}
                  </Text>
                </View>
                <Icon name="chevron-right" size={20} color={palette.muted} />
              </Press>
            ))}
          </View>
        )
      )}

      {!pack && error ? <ErrorText>{error}</ErrorText> : null}
      {gifts === null && <LoadingStatus label="Carregando presentes…" />}
      {gifts && gifts.length > 0 && (
        <View style={{ gap: 10 }}>
          <Text style={[type.h2, { marginTop: 8 }]}>Seus presentes</Text>
          {gifts.map((gift) => (
            <View key={gift.id} style={card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={type.strong}>Para {gift.recipientName}</Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    {gift.packageName} · {formatMoney(gift.amountCents)}
                  </Text>
                </View>
                <View
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 999,
                    backgroundColor:
                      gift.status === 'claimed'
                        ? '#1f7a4d'
                        : gift.status === 'expired' || gift.status === 'kept'
                          ? '#6d6d78'
                          : palette.deep,
                  }}
                >
                  <Text style={{ color: '#fff', fontFamily: fonts.bodyBold, fontSize: 11.5 }}>
                    {statusLabel[gift.status]}
                  </Text>
                </View>
              </View>
              {gift.status === 'ready' && gift.url && (
                <>
                  <Text style={[type.small, { color: palette.muted }]}>
                    {gift.openedAt ? `Aberto em ${shortDate(gift.openedAt)}` : 'Ainda não aberto'}
                    {gift.claimUntil ? ` · vale até ${shortDate(gift.claimUntil)}` : ''}
                  </Text>
                  <Press
                    onPress={() => void whatsapp(gift)}
                    label="Enviar pelo WhatsApp"
                    style={{
                      flexDirection: 'row',
                      gap: 8,
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 15,
                      borderRadius: 16,
                      backgroundColor: '#1aa955',
                    }}
                  >
                    <Icon name="message-circle" size={18} color="#fff" />
                    <Text style={{ color: '#fff', fontFamily: fonts.bodyBold }}>
                      Enviar pelo WhatsApp
                    </Text>
                  </Press>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <Chip
                      label="Outro app"
                      icon="share-2"
                      color={palette.deep}
                      onPress={() => void send(gift)}
                    />
                    <Chip
                      label="Link novo"
                      icon="refresh-cw"
                      color={palette.deep}
                      onPress={() => void renew(gift)}
                    />
                    <Chip
                      label={keeping === gift.id ? 'Toque de novo' : 'Ficar com ele'}
                      icon="gift"
                      color={palette.deep}
                      onPress={() => void keep(gift)}
                    />
                  </View>
                </>
              )}
              {gift.status === 'unclaimed' && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Chip
                    label={keeping === gift.id ? 'Toque de novo' : 'Ficar com o pacote'}
                    icon="gift"
                    color={palette.deep}
                    onPress={() => void keep(gift)}
                  />
                  <Chip
                    label="Enviar link novo"
                    icon="refresh-cw"
                    color={palette.deep}
                    onPress={() => void renew(gift)}
                  />
                </View>
              )}
              {gift.status === 'awaiting' && (
                <Chip
                  label="Concluir pagamento"
                  icon="credit-card"
                  color={palette.deep}
                  onPress={() => void resume(gift)}
                />
              )}
              {gift.status === 'claimed' && gift.claimedAt && (
                <Text style={[type.small, { color: '#1f7a4d', fontFamily: fonts.bodyBold }]}>
                  {gift.recipientName.split(' ')[0]} resgatou em {shortDate(gift.claimedAt)}
                </Text>
              )}
              {usageText(gift) && (
                <Text style={[type.small, { color: palette.deep, fontFamily: fonts.bodyBold }]}>
                  {usageText(gift)}
                </Text>
              )}
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  )
}

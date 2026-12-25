import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { visitPrice } from '../../src/api'
import { dateLabel } from '../../src/format'
import { displayStatus, fetchGifts, useStore, type Gift } from '../../src/store'
import { colors, fonts, radius, shadow } from '../../src/theme'
import { Enter, Icon, Press, Lines, type, type IconName } from '../../src/ui'
import { EmptyState, StatusBadge, TabPage, money, usePalette } from '../../src/ui/space'

const methodIcon: Record<string, IconName> = { pix: 'zap', card: 'credit-card', local: 'home' }
const methodLabel = { pix: 'Pix pelo app', card: 'Cartão pelo app', local: 'No espaço' }
const paymentLabel = { paid: 'Pago', pending: 'A pagar', refunded: 'Estornado' }

export default function History() {
  const router = useRouter()
  const palette = usePalette()
  const { appointments, payments, appointmentAction, space } = useStore()
  const slug = space?.summary.slug
  // Gifts she bought (ADR-049) also count as payments she made.
  const [gifts, setGifts] = useState<{ slug: string; list: Gift[] } | null>(null)
  useEffect(() => {
    if (!slug) return
    let active = true
    void fetchGifts(slug)
      .then((list) => {
        if (active) setGifts({ slug, list })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [slug, appointments])
  const paidGifts = (gifts && gifts.slug === slug ? gifts.list : []).filter(
    (item) => item.status !== 'expired',
  )
  const [tab, setTab] = useState<'visits' | 'payments'>('visits')
  const visits = (appointments ?? [])
    .filter((item) => ['done', 'cancelled'].includes(displayStatus(item)))
    .sort((a, b) => b.start.localeCompare(a.start))
  const done = visits.filter((item) => displayStatus(item) === 'done')
  const spent = payments
    .filter((item) => item.status === 'paid')
    .reduce((sum, item) => sum + item.amountCents, 0)

  const stats = [
    { label: 'Atendimentos', value: String(done.length) },
    { label: 'Total pago', value: money(spent) },
    {
      label: 'Última visita',
      value: done[0] ? dateLabel(done[0].start).split(',')[1].trim() : '—',
    },
  ]

  return (
    <TabPage title="Histórico">
      <Enter delay={60} style={{ flexDirection: 'row', gap: 10 }}>
        {stats.map((stat, index) => (
          <View
            key={stat.label}
            style={[
              {
                flex: 1,
                minHeight: 92,
                padding: 14,
                borderRadius: 20,
                justifyContent: 'space-between',
                overflow: 'hidden',
                backgroundColor: index === 0 ? palette.deep : colors.card,
              },
              shadow,
            ]}
          >
            {index === 0 && <Lines />}
            <Text
              style={[
                type.small,
                { color: index === 0 ? 'rgba(255,255,255,0.75)' : palette.muted },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {stat.label}
            </Text>
            <Text
              style={{
                fontFamily: fonts.display,
                fontSize: 18,
                color: index === 0 ? '#fff' : colors.ink,
              }}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {stat.value}
            </Text>
          </View>
        ))}
      </Enter>

      <View
        style={{ flexDirection: 'row', padding: 4, borderRadius: 16, backgroundColor: '#e6e6ec' }}
      >
        {(
          [
            ['visits', 'Atendimentos'],
            ['payments', 'Pagamentos'],
          ] as const
        ).map(([value, label]) => (
          <View key={value} style={{ flex: 1 }}>
            <Press
              onPress={() => setTab(value)}
              selected={tab === value}
              style={[
                { minHeight: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
                tab === value && { backgroundColor: colors.card },
              ]}
            >
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  fontSize: 14,
                  color: tab === value ? colors.ink : palette.muted,
                }}
              >
                {label}
              </Text>
            </Press>
          </View>
        ))}
      </View>

      {tab === 'visits' &&
        (visits.length ? (
          visits.map((item, index) => (
            <Enter key={item.id} delay={Math.min(index, 6) * 50}>
              <Press
                onPress={() => router.push(`/agenda?horario=${encodeURIComponent(item.id)}`)}
                label={`Ver ${item.serviceName}`}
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
                    width: 42,
                    height: 42,
                    borderRadius: 14,
                    backgroundColor: palette.light,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon
                    name={displayStatus(item) === 'cancelled' ? 'x-circle' : 'check-circle'}
                    size={18}
                    color={displayStatus(item) === 'cancelled' ? colors.danger : palette.deep}
                  />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={type.strong} numberOfLines={1}>
                    {item.serviceName}
                  </Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    {dateLabel(item.start)} · {item.start.slice(11, 16)}
                    {item.professionalName ? ` · ${item.professionalName}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  {visitPrice(item) && <Text style={type.strong}>{visitPrice(item)}</Text>}
                  <StatusBadge appointment={item} />
                </View>
              </Press>
            </Enter>
          ))
        ) : (
          <EmptyState
            icon="clock"
            title="Ainda sem atendimentos"
            body="Depois da sua primeira visita, ela fica registrada aqui."
          />
        ))}

      {tab === 'payments' &&
        (payments.length ? (
          payments.map((item, index) => (
            <Enter key={item.id} delay={Math.min(index, 6) * 50}>
              <View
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
                    width: 42,
                    height: 42,
                    borderRadius: 14,
                    backgroundColor: palette.light,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name={methodIcon[item.method]} size={18} color={palette.deep} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={type.strong} numberOfLines={1}>
                    {item.label}
                  </Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    {methodLabel[item.method]} · {new Date(item.at).toLocaleDateString('pt-BR')}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  {item.receipt && (
                    <Press
                      label="Abrir comprovante"
                      onPress={async () => {
                        const failure = await appointmentAction(item.appointmentId, 'receipt')
                        if (failure) Alert.alert('Comprovante', failure)
                      }}
                    >
                      <Text style={type.small}>Comprovante</Text>
                    </Press>
                  )}
                  <Text style={type.strong}>{money(item.amountCents)}</Text>
                  <View
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: radius.pill,
                      backgroundColor: item.status === 'paid' ? colors.okBg : palette.light,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: fonts.bodyBold,
                        fontSize: 11,
                        color: item.status === 'paid' ? colors.ok : palette.deep,
                      }}
                    >
                      {paymentLabel[item.status]}
                    </Text>
                  </View>
                </View>
              </View>
            </Enter>
          ))
        ) : (
          <EmptyState
            icon="credit-card"
            title="Nenhum pagamento"
            body="Os valores dos seus atendimentos aparecem aqui."
          />
        ))}
      {tab === 'payments' && paidGifts.length > 0 && (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Text style={type.strong}>Presentes</Text>
          {paidGifts.map((gift) => (
            <Press
              key={gift.id}
              label={`Presente para ${gift.recipientName}`}
              onPress={() => router.push('/presentes')}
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
              <Icon name="gift" size={20} color={palette.deep} />
              <View style={{ flex: 1 }}>
                <Text style={type.strong}>Para {gift.recipientName}</Text>
                <Text style={[type.small, { color: palette.muted }]}>{gift.packageName}</Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={{ fontFamily: fonts.bodyBold, color: colors.ink }}>
                  {money(gift.amountCents)}
                </Text>
                <Text
                  style={{
                    fontFamily: fonts.bodyBold,
                    fontSize: 11,
                    color: gift.status === 'awaiting' ? palette.deep : colors.ok,
                  }}
                >
                  {gift.status === 'awaiting' ? 'A pagar' : 'Pago'}
                </Text>
              </View>
            </Press>
          ))}
        </View>
      )}
    </TabPage>
  )
}

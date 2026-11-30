import { useFocusEffect, useRouter } from 'expo-router'
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { timeAgo } from '../src/format'
import { useStore } from '../src/store'
import { colors, fonts, shadow } from '../src/theme'
import { Enter, Icon, Press, type } from '../src/ui'
import { EmptyState, usePalette } from '../src/ui/space'

type Filter = 'all' | 'unread' | 'booking' | 'promo' | 'space'

export default function Notices() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const palette = usePalette()
  const { notices, unread, hideNotices, markRead, refreshNotices } = useStore()
  const [filter, setFilter] = useState<Filter>('all')
  useFocusEffect(refreshNotices)
  const shown = notices.filter(
    (item) => filter === 'all' || (filter === 'unread' ? !item.read : item.kind === filter),
  )
  const filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'Todas' },
    { value: 'unread', label: 'Não lidas' },
    { value: 'booking', label: 'Horários' },
    { value: 'promo', label: 'Promoções' },
    { value: 'space', label: 'Do espaço' },
  ]
  return (
    <ScrollView
      bounces={false}
      overScrollMode="never"
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{
        padding: 20,
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 30,
        gap: 16,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Press
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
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
        <View style={{ flex: 1 }}>
          <Text style={[type.small, { color: palette.muted }]}>
            {unread ? unread + ' não ' + (unread === 1 ? 'lida' : 'lidas') : 'Tudo em dia'}
          </Text>
          <Text style={type.h1}>Notificações</Text>
        </View>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8 }}
      >
        {filters.map(({ value, label }) => (
          <Press
            key={value}
            selected={filter === value}
            onPress={() => setFilter(value)}
            style={{
              paddingHorizontal: 15,
              paddingVertical: 10,
              borderRadius: 99,
              backgroundColor: filter === value ? palette.deep : colors.card,
            }}
          >
            <Text
              style={{ fontFamily: fonts.bodySemi, color: filter === value ? '#fff' : colors.ink }}
            >
              {label}
            </Text>
          </Press>
        ))}
      </ScrollView>
      {notices.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Press
            disabled={!unread}
            onPress={() => markRead()}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              backgroundColor: palette.light,
              padding: 11,
              borderRadius: 14,
            }}
          >
            <Icon name="check" size={16} color={palette.deep} />
            <Text style={{ color: palette.deep, fontFamily: fonts.bodySemi }}>Marcar lidas</Text>
          </Press>
          <Press
            disabled={!shown.length}
            onPress={() => hideNotices(shown.map((item) => item.id))}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              backgroundColor: colors.card,
              padding: 11,
              borderRadius: 14,
            }}
          >
            <Icon name="trash-2" size={16} color={colors.danger} />
            <Text style={{ color: colors.danger, fontFamily: fonts.bodySemi }}>
              {filter === 'all' ? 'Limpar todas' : 'Limpar filtro'}
            </Text>
          </Press>
        </View>
      )}
      {shown.length ? (
        shown.map((item, index) => (
          <Enter key={item.id} delay={Math.min(index, 8) * 50}>
            <View
              style={[
                {
                  backgroundColor: colors.card,
                  borderRadius: 20,
                  padding: 14,
                  borderLeftWidth: item.read ? 0 : 3,
                  borderLeftColor: palette.accent,
                },
                shadow,
              ]}
            >
              <View style={{ flexDirection: 'row', gap: 12 }}>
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
                    name={
                      item.kind === 'booking' ? 'calendar' : item.kind === 'promo' ? 'tag' : 'home'
                    }
                    size={18}
                    color={palette.deep}
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={type.strong}>{item.title}</Text>
                  <Text style={[type.small, { color: palette.muted }]}>{item.body}</Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    {timeAgo(item.at)}
                    {!item.read ? ' · Nova' : ''}
                  </Text>
                </View>
                <Press
                  label={'Apagar aviso: ' + item.title}
                  onPress={() => hideNotices([item.id])}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 12,
                    backgroundColor: colors.bg,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="x" size={17} color={palette.muted} />
                </Press>
              </View>
              <View style={{ flexDirection: 'row', gap: 12, paddingTop: 12, paddingLeft: 54 }}>
                {!item.read && (
                  <Press onPress={() => markRead(item.id)}>
                    <Text style={{ color: palette.accent, fontFamily: fonts.bodySemi }}>
                      Marcar como lida
                    </Text>
                  </Press>
                )}
                {item.appointmentId && (
                  <Press
                    onPress={() => {
                      markRead(item.id)
                      router.push('/agenda?horario=' + encodeURIComponent(item.appointmentId!))
                    }}
                  >
                    <Text style={{ color: palette.deep, fontFamily: fonts.bodyBold }}>
                      Ver horário →
                    </Text>
                  </Press>
                )}
              </View>
            </View>
          </Enter>
        ))
      ) : (
        <EmptyState
          icon="bell"
          title={notices.length ? 'Nenhuma notificação neste filtro' : 'Nenhuma notificação'}
          body={
            notices.length
              ? 'Escolha outro filtro para ver seus avisos.'
              : 'Confirmações, lembretes e avisos do espaço aparecem aqui.'
          }
        />
      )}
    </ScrollView>
  )
}

import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  expiresAt,
  levelNames,
  recordState,
  recordSummary,
  type ExtraQuestion,
} from '@luminix/contracts/anamnesis'
import { formatPhone } from '../src/format'
import { fetchSpaceAnamnesis, useStore } from '../src/store'
import { colors, fonts, shadow } from '../src/theme'
import { Button, Icon, Press, type } from '../src/ui'
import { Avatar, usePalette } from '../src/ui/space'

const card = { backgroundColor: colors.card, borderRadius: 22, padding: 16, gap: 12, ...shadow }

/** Read-only view of the record the current space sees, with a button to answer again. */
export default function RecordScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const palette = usePalette()
  const { account, space, anamnesis } = useStore()
  const [extra, setExtra] = useState<ExtraQuestion[]>([])
  const slug = space?.summary.slug
  useEffect(() => {
    if (!slug) return
    let live = true
    fetchSpaceAnamnesis(slug)
      .then((settings) => live && setExtra(settings.extra))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [slug])
  if (!account || !space) return null

  const date = (value: Date) => value.toLocaleDateString('pt-BR')
  const state = recordState(anamnesis, space.requiredLevel, space.rules)
  const expiry = anamnesis ? expiresAt(anamnesis, space.rules) : null

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{
        padding: 20,
        paddingTop: insets.top + 14,
        paddingBottom: insets.bottom + 30,
        gap: 16,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Press
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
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
        <Text style={type.h2}>Minha ficha</Text>
      </View>

      <View style={[card, { flexDirection: 'row', alignItems: 'center' }]}>
        <Avatar name={account.name} photo={anamnesis?.photo} size={72} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={type.strong}>{account.name}</Text>
          {account.phone ? <Text style={type.small}>{formatPhone(account.phone)}</Text> : null}
          {account.email ? (
            <Text style={type.small} numberOfLines={1}>
              {account.email}
            </Text>
          ) : null}
        </View>
      </View>

      {anamnesis ? (
        <>
          <View
            style={{
              backgroundColor: palette.light,
              borderRadius: 18,
              padding: 14,
              gap: 3,
            }}
          >
            <Text style={{ fontFamily: fonts.bodyBold, color: palette.deep }}>
              {state === 'ok' ? '✅ Em dia' : '🔄 Precisa atualizar'} ·{' '}
              {levelNames[anamnesis.level]}
            </Text>
            <Text style={[type.small, { color: palette.muted }]}>
              Respondida em {date(new Date(anamnesis.answeredAt))}
              {expiry && state === 'ok' ? ` · vale até ${date(expiry)}` : ''} ·{' '}
              {space.shareAnamnesis ? 'ficha da conta' : `só de ${space.summary.name}`}
            </Text>
          </View>
          {recordSummary(anamnesis.answers, anamnesis.level, extra).map((group) => (
            <View key={group.id} style={card}>
              <Text style={type.strong}>
                {group.emoji} {group.title}
              </Text>
              {group.items.map((item) => (
                <View
                  key={item.label}
                  style={{ gap: 2, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10 }}
                >
                  <Text style={[type.small, { color: palette.muted }]}>{item.label}</Text>
                  <Text style={type.body}>{item.value}</Text>
                </View>
              ))}
            </View>
          ))}
        </>
      ) : (
        <Text style={type.body}>Você ainda não preencheu a ficha deste espaço.</Text>
      )}

      <Button
        label={anamnesis ? 'Atualizar respostas' : 'Preencher ficha'}
        icon="edit-3"
        palette={palette}
        onPress={() => router.push(`/anamnese?espaco=${space.summary.slug}`)}
      />
    </ScrollView>
  )
}

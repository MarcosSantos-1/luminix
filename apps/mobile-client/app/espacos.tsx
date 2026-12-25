import { ConfirmSheet } from '../src/ui/confirm'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Linking, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { recordState } from '@luminix/contracts/anamnesis'
import { isCompleteSpaceCode, maskSpaceCode, searchSpaces, type SpaceSummary } from '../src/api'
import { Preparing } from '../src/ui/preparing'
import { Avatar } from '../src/ui/space'
import { firstName } from '../src/format'
import { useStore } from '../src/store'
import { deepFill, colors, fonts, paletteFor, palettes, radius, shadow } from '../src/theme'
import { Enter, Field, Icon, Press, Lines, SpaceLogo, type, type IconName } from '../src/ui'

/** One window at a time: your spaces → how to find → search. Confirmation is its own screen. */
type View_ = 'list' | 'how' | 'search'
type How = 'code' | 'name'

function SpaceCard({
  space,
  onPress,
  single,
  unread = 0,
  onRemove,
}: {
  space: SpaceSummary
  onPress: () => void
  single?: boolean
  unread?: number
  onRemove?: () => void
}) {
  const theme = paletteFor(space.theme)
  const details = [space.category, space.city].filter(Boolean).join(' · ')
  if (!onRemove)
    return (
      <Press
        onPress={onPress}
        label={space.name}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          padding: 14,
          gap: 14,
          borderRadius: 22,
          backgroundColor: colors.card,
        }}
      >
        <SpaceLogo space={space} size={52} />
        <View style={{ flex: 1 }}>
          <Text style={type.strong}>{space.name}</Text>
          <Text style={type.small}>{details}</Text>
        </View>
        <Icon name="chevron-right" size={18} color={theme.muted} />
      </Press>
    )
  return (
    <View>
      <Press
        onPress={onPress}
        label={`Entrar em ${space.name}`}
        style={{
          minHeight: single ? 320 : 220,
          padding: single ? 30 : 22,
          borderRadius: single ? 36 : 30,
          ...deepFill(theme),
          gap: 12,
          justifyContent: 'flex-end',
          alignItems: 'flex-start',
          overflow: 'hidden',
        }}
      >
        <Lines />
        <SpaceLogo space={space} size={single ? 84 : 60} inverted />
        <Text
          style={[
            type.h2,
            { color: '#fff', fontSize: single ? 30 : 22, lineHeight: single ? 38 : 28 },
          ]}
        >
          {space.name}
        </Text>
        {!!details && <Text style={[type.small, { color: '#fff' }]}>{details}</Text>}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text
            style={[
              type.strong,
              {
                color: theme.deep,
                backgroundColor: '#fff',
                paddingHorizontal: 16,
                paddingVertical: 8,
                borderRadius: 20,
                overflow: 'hidden',
              },
            ]}
          >
            Entrar →
          </Text>
          {unread > 0 && (
            <Text style={[type.small, { color: '#fff' }]}>
              {unread} {unread === 1 ? 'aviso novo' : 'avisos novos'}
            </Text>
          )}
        </View>
      </Press>
      <View style={{ position: 'absolute', right: 18, bottom: single ? 30 : 22 }}>
        <Press
          label={'Ver localização de ' + space.name}
          onPress={() => {
            const query =
              space.mapQuery ??
              (space.address ? space.name + ' ' + space.address + ' ' + (space.city ?? '') : null)
            if (!query)
              return Alert.alert(
                'Localização indisponível',
                'O espaço ainda não publicou o endereço.',
              )
            void Linking.openURL(
              'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query),
            ).catch(() => Alert.alert('Não foi possível abrir o mapa.'))
          }}
          style={{
            width: 44,
            height: 44,
            borderRadius: 16,
            backgroundColor: 'rgba(255,255,255,0.18)',
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.4)',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="map-pin" size={19} color="#fff" />
        </Press>
      </View>
      <View style={{ position: 'absolute', right: 14, top: 14 }}>
        <Press
          onPress={onRemove}
          label={`Remover ${space.name} da lista`}
          style={{
            padding: 12,
            borderRadius: 20,
            backgroundColor: theme.light,
          }}
        >
          <Icon name="trash-2" size={16} color={theme.deep} />
        </Press>
      </View>
    </View>
  )
}

function ChoiceCard({
  icon,
  title,
  body,
  onPress,
}: {
  icon: IconName
  title: string
  body: string
  onPress: () => void
}) {
  const palette = palettes.luminix
  return (
    <Press
      onPress={onPress}
      label={title}
      style={[
        {
          padding: 18,
          borderRadius: 22,
          backgroundColor: colors.card,
          gap: 6,
          borderWidth: 1.5,
          borderColor: colors.line,
        },
        shadow,
      ]}
    >
      <View
        style={{
          width: 46,
          height: 46,
          borderRadius: 16,
          backgroundColor: palette.light,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 4,
        }}
      >
        <Icon name={icon} size={21} color={palette.deep} />
      </View>
      <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.ink }}>{title}</Text>
      <Text style={[type.small, { color: palette.muted }]}>{body}</Text>
    </Press>
  )
}

export default function FindSpace() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { account, space: active, unreadBySpace, leaveSpace, enterSpace } = useStore()
  const linked = [...(account?.spaces ?? [])].sort(
    (a, b) =>
      Number(b.summary.slug === active?.summary.slug) -
      Number(a.summary.slug === active?.summary.slug),
  )
  const [entering, setEntering] = useState<SpaceSummary | null>(null)
  const [removing, setRemoving] = useState<SpaceSummary | null>(null)
  const [removeError, setRemoveError] = useState('')
  const [leaving, setLeaving] = useState(false)
  const [chosenView, setView] = useState<View_ | null>(null)
  const view = chosenView ?? (linked.length ? 'list' : 'how')
  const [how, setHow] = useState<How>('code')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [results, setResults] = useState<{ query: string; spaces: SpaceSummary[] | null } | null>(
    null,
  )
  const palette = palettes.luminix

  // A code is searched only when complete; a name after a short pause in typing.
  const query =
    view !== 'search'
      ? ''
      : how === 'code'
        ? isCompleteSpaceCode(code)
          ? code
          : ''
        : name.trim().length >= 3
          ? name.trim()
          : ''
  useEffect(() => {
    if (!query) return
    const controller = new AbortController()
    const timer = setTimeout(
      () => {
        void searchSpaces(query, controller.signal).then((spaces) => {
          if (!controller.signal.aborted) setResults({ query, spaces })
        })
      },
      how === 'code' ? 0 : 350,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, how])

  const current = results && results.query === query ? results : null

  /** Linked space: straight in when its record is enough, else through the record. */
  function open(slug: string) {
    const space = linked.find((item) => item.summary.slug === slug)
    if (!space || !account) return
    enterSpace(slug)
    const record = space.shareAnamnesis ? account.anamnesis : space.ownAnamnesis
    if (recordState(record, space.requiredLevel, space.rules) === 'ok') setEntering(space.summary)
    else router.push(`/anamnese?espaco=${slug}&entrar=1`)
  }

  function back() {
    if (view === 'search') return setView('how')
    if (view === 'how' && linked.length) return setView('list')
    if (active) router.replace('/(tabs)')
  }

  if (entering) return <Preparing space={entering} onDone={() => router.dismissTo('/(tabs)')} />
  const canGoBack = view !== 'list' ? view === 'search' || linked.length > 0 : Boolean(active)

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        bounces={false}
        overScrollMode="never"
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: 24,
          paddingTop: insets.top + 18,
          paddingBottom: insets.bottom + 30,
          gap: 18,
        }}
      >
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          {canGoBack ? (
            <Press
              onPress={back}
              label="Voltar"
              style={{
                width: 42,
                height: 42,
                borderRadius: 15,
                backgroundColor: colors.card,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="arrow-left" size={19} color={colors.ink} />
            </Press>
          ) : (
            <Text
              style={{
                fontFamily: fonts.display,
                fontSize: 22,
                letterSpacing: -0.6,
                color: colors.ink,
              }}
            >
              Luminix
            </Text>
          )}
          <Press
            onPress={() => router.push('/conta')}
            label="Meu perfil"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              padding: 5,
              paddingRight: 10,
              borderRadius: 99,
              backgroundColor: colors.card,
            }}
          >
            <Avatar name={account?.name ?? ''} photo={account?.anamnesis?.photo} size={36} />
            <Icon name="chevron-right" size={16} color={palette.muted} />
          </Press>
        </View>

        <ConfirmSheet
          visible={removing !== null}
          emoji="🏷️"
          title={`Remover ${removing?.name ?? 'espaço'}?`}
          body="O espaço mantém seu cadastro e histórico. Você pode adicioná-lo de novo quando quiser."
          confirmLabel="Remover da lista"
          busy={leaving}
          error={removeError}
          onConfirm={async () => {
            if (!removing) return
            setLeaving(true)
            const failure = await leaveSpace(removing.slug)
            setLeaving(false)
            if (failure) return setRemoveError(failure)
            setRemoving(null)
            setView(null)
          }}
          onCancel={() => setRemoving(null)}
        />
        <Enter key={view} style={{ gap: 18 }}>
          {view === 'list' && (
            <>
              <Text style={type.h1}>Olá, {firstName(account?.name ?? '')}</Text>
              <Text style={[type.body, { color: palette.muted }]}>
                {linked.length === 1 ? 'Seu espaço' : 'Escolha um espaço'}
              </Text>
              {linked.map((item) => (
                <SpaceCard
                  key={item.summary.slug}
                  space={item.summary}
                  single={linked.length === 1}
                  unread={unreadBySpace[item.summary.slug]}
                  onPress={() => open(item.summary.slug)}
                  onRemove={() => {
                    setRemoving(item.summary)
                    setRemoveError('')
                  }}
                />
              ))}
              <Press
                onPress={() => setView('how')}
                label="Acessar outro espaço"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 14,
                  padding: 14,
                  borderRadius: 22,
                  borderWidth: 1.5,
                  borderStyle: 'dashed',
                  borderColor: palette.accent,
                }}
              >
                <View
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 16,
                    ...deepFill(palette),
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="plus" size={22} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={type.strong}>Acessar outro espaço</Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    Pelo código ou pelo nome
                  </Text>
                </View>
              </Press>
            </>
          )}

          {view === 'how' && (
            <>
              <Text style={type.h1}>
                {linked.length
                  ? 'Como quer encontrar?'
                  : `${firstName(account?.name ?? '')}, qual é o seu espaço?`}
              </Text>
              <Text style={[type.body, { color: palette.muted }]}>
                O espaço passou um código? É o caminho mais rápido.
              </Text>
              <ChoiceCard
                icon="hash"
                title="Tenho um código"
                body="Duas letras e quatro números, como KW-4374"
                onPress={() => {
                  setHow('code')
                  setCode('')
                  setView('search')
                }}
              />
              <ChoiceCard
                icon="search"
                title="Buscar pelo nome"
                body="Do jeito que aparece no site do espaço"
                onPress={() => {
                  setHow('name')
                  setName('')
                  setView('search')
                }}
              />
            </>
          )}

          {view === 'search' && (
            <>
              <Text style={type.h1}>
                {how === 'code' ? 'Digite o código' : 'Qual é o nome do espaço?'}
              </Text>
              {how === 'code' ? (
                <Field
                  label="Código do espaço"
                  value={code}
                  onChangeText={(text) => setCode(maskSpaceCode(text))}
                  placeholder="AA-0000"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  autoFocus
                  maxLength={7}
                  style={{
                    fontFamily: fonts.display,
                    fontSize: 28,
                    letterSpacing: 6,
                    textAlign: 'center',
                  }}
                />
              ) : (
                <Field
                  label="Nome do espaço"
                  value={name}
                  onChangeText={setName}
                  placeholder="Ex.: Espaço Vanessa"
                  autoCorrect={false}
                  autoFocus
                  right={
                    <View style={{ paddingRight: 10 }}>
                      <Icon name="search" size={19} color={palette.muted} />
                    </View>
                  }
                />
              )}
              {query && !current ? (
                <View
                  style={{
                    flexDirection: 'row',
                    gap: 10,
                    alignItems: 'center',
                    paddingVertical: 6,
                  }}
                >
                  <ActivityIndicator color={palette.deep} />
                  <Text style={[type.small, { color: palette.muted }]}>Procurando o espaço…</Text>
                </View>
              ) : null}
              {current?.spaces?.map((space, index) => (
                <Enter key={space.slug} delay={index * 70}>
                  <SpaceCard space={space} onPress={() => router.push(`/espaco/${space.slug}`)} />
                </Enter>
              ))}
              {current && !current.spaces?.length ? (
                <View
                  style={{
                    padding: 22,
                    borderRadius: radius.card,
                    backgroundColor: colors.card,
                    gap: 6,
                    alignItems: 'center',
                  }}
                >
                  <Text style={[type.strong, { fontFamily: fonts.displayMedium, fontSize: 17 }]}>
                    {current.spaces ? 'Nenhum espaço encontrado' : 'Sem conexão com o Luminix'}
                  </Text>
                  <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>
                    {current.spaces
                      ? how === 'code'
                        ? 'Confira o código com a equipe.'
                        : 'Tente o nome completo, como aparece no site do espaço.'
                      : 'Verifique sua internet e tente de novo.'}
                  </Text>
                </View>
              ) : null}
            </>
          )}
        </Enter>
      </ScrollView>
    </View>
  )
}

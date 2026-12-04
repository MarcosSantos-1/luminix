import { LoadingStatus } from '../../src/ui/loading'
import { levelNames, missingSteps, recordState, type Level } from '@luminix/contracts/anamnesis'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { loadSpace, type SpaceSummary } from '../../src/api'
import { useStore } from '../../src/store'
import { colors, fonts, paletteFor, radius } from '../../src/theme'
import { Button, Enter, Icon, Press, SpaceLogo, type } from '../../src/ui'
import { Preparing } from '../../src/ui/preparing'
import { mapsUrl, SpaceMap } from '../../src/ui/space-map'

const mapQueryOf = (space: SpaceSummary) => `${space.name} ${space.mapQuery ?? ''}`

export default function SpaceConfirm() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const { account, enterSpace, joinSpace } = useStore()
  const [state, setState] = useState<{ slug: string; space: SpaceSummary | null } | null>(null)
  const [entering, setEntering] = useState(false)
  // Second window: how this space gets the record (account record or one of its own).
  const [choosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void loadSpace(slug).then((found) => {
      if (active) setState({ slug, space: found?.summary ?? null })
    })
    return () => {
      active = false
    }
  }, [slug])

  const space = state?.slug === slug ? state.space : undefined
  const finish = useRef(() => {})
  finish.current = () => {
    router.dismissAll()
    router.replace('/(tabs)')
  }

  /** Linked space: straight in when its record is enough, else through the record. */
  function enterKnown() {
    if (!space || !account) return
    const known = account.spaces.find((item) => item.summary.slug === space.slug)
    if (!known) return
    enterSpace(space.slug)
    const record = known.shareAnamnesis ? account.anamnesis : known.ownAnamnesis
    if (recordState(record, known.requiredLevel, known.rules) === 'ok') return setEntering(true)
    router.replace(`/anamnese?espaco=${space.slug}&entrar=1`)
  }

  async function join(share: boolean) {
    if (!space) return
    setBusy(true)
    const failure = await joinSpace(space, share)
    setBusy(false)
    if (failure) return setError(failure)
    // The record screen decides: nothing to fill (straight in), missing steps or a new record.
    router.replace(`/anamnese?espaco=${space.slug}&entrar=1`)
  }

  if (space === undefined)
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.bg,
        }}
      >
        <LoadingStatus label="Carregando o espaço…" />
      </View>
    )

  if (!space)
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
          padding: 30,
          backgroundColor: colors.bg,
        }}
      >
        <Text style={[type.h2, { textAlign: 'center' }]}>Não foi possível abrir este espaço</Text>
        <Text style={[type.body, { textAlign: 'center', color: paletteFor(null).muted }]}>
          Verifique sua conexão ou confira o código com a equipe.
        </Text>
        <Button label="Voltar" variant="ghost" onPress={() => router.back()} />
      </View>
    )

  const palette = paletteFor(space.theme)
  const known = account?.spaces.some((item) => item.summary.slug === space.slug)
  const needed = (space.anamnesisLevel ?? 1) as Level
  const toFill = account?.anamnesis
    ? missingSteps(needed, account.anamnesis.answers, account.anamnesis.photo).length
    : 0
  const location = [space.address, space.city].filter(Boolean).join(' · ')

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingTop: Platform.OS === 'ios' ? 20 : insets.top + 16,
          paddingBottom: insets.bottom + 24,
          gap: 16,
        }}
      >
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Text style={type.h2}>É este o espaço?</Text>
          <Press
            onPress={() => router.back()}
            label="Fechar"
            style={{
              width: 40,
              height: 40,
              borderRadius: 14,
              backgroundColor: colors.card,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="x" size={18} color={colors.ink} />
          </Press>
        </View>

        {space.mapQuery ? (
          <Enter>
            <SpaceMap query={space.mapQuery} name={space.name} theme={space.theme} />
          </Enter>
        ) : null}

        <Enter
          delay={120}
          style={{ backgroundColor: colors.card, borderRadius: radius.card, padding: 18, gap: 14 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <SpaceLogo space={space} size={62} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[type.h2, { fontSize: 21 }]}>{space.name}</Text>
              <Text style={[type.small, { color: palette.muted }]}>
                {[space.category, space.code && `Código ${space.code}`].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </View>
          {location ? (
            <View
              style={{
                flexDirection: 'row',
                gap: 10,
                paddingTop: 12,
                borderTopWidth: 1,
                borderTopColor: colors.line,
              }}
            >
              <Icon name="map-pin" size={17} color={palette.accent} />
              <Text style={[type.body, { flex: 1, color: palette.muted }]}>{location}</Text>
            </View>
          ) : null}
          {space.mapQuery ? (
            <Press
              onPress={() => void Linking.openURL(mapsUrl(mapQueryOf(space)))}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: palette.accent }}>
                Como chegar
              </Text>
              <Icon name="arrow-up-right" size={15} color={palette.accent} />
            </Press>
          ) : null}
          {space.demo ? (
            <Text style={[type.small, { color: palette.muted }]}>
              Espaço de demonstração, com dados e endereço de exemplo.
            </Text>
          ) : null}
        </Enter>

        <Enter delay={220}>
          {error ? (
            <Text style={[type.small, { color: colors.danger, marginBottom: 10 }]}>{error}</Text>
          ) : null}
          <Button
            label={known ? 'Entrar neste espaço' : 'Sim, é este'}
            icon="arrow-right"
            palette={palette}
            disabled={busy || (space.demo && !known)}
            onPress={() => (known ? enterKnown() : setChoosing(true))}
          />
          {space.demo ? (
            <Text
              style={[type.small, { color: palette.muted, textAlign: 'center', marginTop: 10 }]}
            >
              Espaços de demonstração servem só para conhecer: não dá para agendar neles.
            </Text>
          ) : null}
        </Enter>
      </ScrollView>
      {choosing && account && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
          <ScrollView
            contentContainerStyle={{
              padding: 22,
              paddingTop: Platform.OS === 'ios' ? 22 : insets.top + 16,
              paddingBottom: insets.bottom + 24,
              gap: 16,
            }}
          >
            <Press
              onPress={() => setChoosing(false)}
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
            <Enter style={{ gap: 14 }}>
              <Text style={type.h1}>Sua ficha para {space.name}</Text>
              <Text style={[type.body, { color: palette.muted }]}>
                Este espaço pede a {levelNames[needed].toLowerCase()}. Escolha como quer responder.
              </Text>
              {[
                {
                  share: true,
                  icon: 'clipboard' as const,
                  title: 'Usar a ficha da minha conta',
                  body: toFill
                    ? `Foto e dados já preenchidos. Faltam ${toFill} ${toFill === 1 ? 'etapa' : 'etapas'}.`
                    : 'Tudo pronto: nada para preencher.',
                },
                {
                  share: false,
                  icon: 'file-plus' as const,
                  title: 'Preencher uma ficha só para este espaço',
                  body: 'Seus dados salvos não são compartilhados com ele.',
                },
              ].map((option) => (
                <Press
                  key={option.title}
                  onPress={() => void join(option.share)}
                  disabled={busy}
                  label={option.title}
                  style={{
                    padding: 18,
                    gap: 6,
                    borderRadius: 22,
                    backgroundColor: colors.card,
                    borderWidth: 1.5,
                    borderColor: colors.line,
                  }}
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
                    <Icon name={option.icon} size={21} color={palette.deep} />
                  </View>
                  <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.ink }}>
                    {option.title}
                  </Text>
                  <Text style={[type.small, { color: palette.muted }]}>{option.body}</Text>
                </Press>
              ))}
              {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
              <Text style={[type.small, { color: palette.muted }]}>
                A equipe só vê a ficha do espaço que você escolheu.
              </Text>
            </Enter>
          </ScrollView>
        </View>
      )}
      {entering && <Preparing space={space} onDone={() => finish.current()} />}
    </View>
  )
}

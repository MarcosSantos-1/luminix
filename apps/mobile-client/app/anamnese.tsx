import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { ScrollView, Text } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  extraStep,
  recordState,
  type Answers,
  type Level,
  type Step,
} from '@luminix/contracts/anamnesis'
import { fetchSpaceAnamnesis, signedInWithSocial, useStore } from '../src/store'
import { paletteFor } from '../src/theme'
import { Button, ErrorText, type } from '../src/ui'
import { ContactFields, type Contact } from '../src/ui/contact-fields'
import { AnamnesisWizard, type WizardMode } from '../src/ui/anamnesis-wizard'
import { Preparing } from '../src/ui/preparing'

/**
 * Every record situation in one screen (same rules as the site):
 * no record yet → basic record; shared space needing more → only missing steps; space with its
 * own record → that record; past its yearly validity → prefilled, to confirm.
 * `?espaco=<slug>` picks the space; `&entrar=1` ends with the welcome animation.
 */
export default function AnamnesisScreen() {
  const { espaco, entrar } = useLocalSearchParams<{ espaco?: string; entrar?: string }>()
  const { account } = useStore()
  const space = espaco
    ? (account?.spaces.find((item) => item.summary.slug === espaco) ?? null)
    : null
  const own = Boolean(space && !space.shareAnamnesis)
  const initial = own ? space!.ownAnamnesis : (account?.anamnesis ?? null)
  const level = (
    own ? space!.requiredLevel : Math.max(account?.anamnesis?.level ?? 1, space?.requiredLevel ?? 1)
  ) as Level
  const state = recordState(initial, level)
  const mode: WizardMode = !initial
    ? 'new'
    : state === 'incomplete'
      ? 'upgrade'
      : state === 'expired'
        ? 'renew'
        : 'edit'
  return (
    <Form
      key={espaco ?? 'conta'}
      mode={mode}
      level={level}
      own={own}
      slug={space?.summary.slug ?? null}
      entering={entrar === '1'}
      alreadyOk={state === 'ok'}
    />
  )
}

function Form(props: {
  mode: WizardMode
  level: Level
  own: boolean
  slug: string | null
  entering: boolean
  alreadyOk: boolean
}) {
  // Saving refreshes the account and would change the situation; keep the one it opened with.
  const [{ mode, level, own, slug, entering, alreadyOk }] = useState(props)
  const router = useRouter()
  const { account, saveAnamnesis, saveProfile, enterSpace } = useStore()
  const insets = useSafeAreaInsets()
  // New account from Google/Apple: she confirms how she wants to be called before the record.
  const [confirming, setConfirming] = useState(() => mode === 'new' && signedInWithSocial())
  const [contact, setContact] = useState<Contact>({
    name: account?.name ?? '',
    phone: account?.phone ?? '',
    email: account?.email ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(entering && alreadyOk)
  const [extra, setExtra] = useState<Step | null>(null)
  useEffect(() => {
    if (!slug) return
    let live = true
    fetchSpaceAnamnesis(slug)
      .then((settings) => live && setExtra(extraStep(settings.extra, level)))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [slug, level])
  const space = slug ? (account?.spaces.find((item) => item.summary.slug === slug) ?? null) : null
  const initial = own ? (space?.ownAnamnesis ?? null) : (account?.anamnesis ?? null)

  async function save(record: { level: Level; answers: Answers; photo: string }) {
    setSaving(true)
    const failure = await saveAnamnesis(own ? slug : null, record)
    setSaving(false)
    if (failure) return setError(failure)
    if (entering && space) return setDone(true)
    if (!slug && mode === 'new') return router.replace('/')
    if (router.canGoBack()) return router.back()
    router.replace('/')
  }

  if (done && space)
    return (
      <Preparing
        space={space.summary}
        onDone={() => {
          enterSpace(space.summary.slug)
          router.dismissAll()
          router.replace('/(tabs)')
        }}
      />
    )

  async function confirmContact() {
    if (contact.name.trim().length < 2) return setError('Informe seu nome.')
    setSaving(true)
    const failure = await saveProfile(contact)
    setSaving(false)
    setError(failure ?? '')
    if (!failure) setConfirming(false)
  }

  if (confirming)
    return (
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          padding: 24,
          paddingTop: insets.top + 32,
          paddingBottom: insets.bottom + 32,
          gap: 14,
        }}
      >
        <Text style={type.h1}>Confira os seus dados</Text>
        <Text style={type.body}>
          É assim que os espaços vão ver você. Dá para mudar depois em Meus dados.
        </Text>
        <ContactFields value={contact} onChange={setContact} palette={paletteFor(null)} />
        <ErrorText>{error}</ErrorText>
        <Button
          label={saving ? 'Salvando…' : 'Continuar'}
          disabled={saving}
          onPress={() => void confirmContact()}
        />
      </ScrollView>
    )

  return (
    <AnamnesisWizard
      mode={mode}
      level={level}
      initial={initial}
      space={space?.summary ?? null}
      saving={saving}
      error={error}
      extra={extra}
      onSave={(record) => void save(record)}
      onClose={mode === 'edit' && router.canGoBack() ? () => router.back() : undefined}
    />
  )
}

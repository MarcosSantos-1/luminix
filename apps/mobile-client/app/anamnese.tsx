import { LoadingStatus } from '../src/ui/loading'
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { recordState, type Level } from '@luminix/contracts/anamnesis'
import {
  fetchSpaceAnamnesis,
  loadKnownIdentity,
  useStore,
  type KnownIdentity,
  type SpaceAnamnesis,
} from '../src/store'
import { colors } from '../src/theme'
import { AnamnesisWizard, type WizardMode, type WizardResult } from '../src/ui/anamnesis-wizard'
import { Preparing } from '../src/ui/preparing'

/**
 * Every record situation in one screen (same rules as the site):
 * no record yet → basic record; shared space needing more → only missing steps; space with its
 * own record → that record; past the space's validity (or asked by the team) → prefilled.
 * `?espaco=<slug>` picks the space; `&entrar=1` ends with the welcome animation.
 */
export default function AnamnesisScreen() {
  const { espaco, entrar } = useLocalSearchParams<{ espaco?: string; entrar?: string }>()
  const { account, ready } = useStore()
  // The form keeps the situation it opens with, so the account has to be here first.
  if (!account) return ready ? <Redirect href="/" /> : <LoadingRecord />
  const space = espaco
    ? (account.spaces.find((item) => item.summary.slug === espaco) ?? null)
    : null
  const own = Boolean(space && !space.shareAnamnesis)
  const initial = own ? space!.ownAnamnesis : account.anamnesis
  const level = (
    own ? space!.requiredLevel : Math.max(account.anamnesis?.level ?? 1, space?.requiredLevel ?? 1)
  ) as Level
  const state = recordState(initial, level, space?.rules)
  const mode: WizardMode = !initial
    ? 'new'
    : state === 'incomplete'
      ? 'upgrade'
      : state === 'expired'
        ? 'renew'
        : // Entering a space with a record that already serves it: at most "como descobriu".
          entrar === '1'
          ? 'upgrade'
          : 'edit'
  return (
    <Form
      key={espaco ?? 'conta'}
      mode={mode}
      level={level}
      own={own}
      slug={space?.summary.slug ?? null}
      entering={entrar === '1'}
      nothingToAsk={state === 'ok' && !space?.discoveryPending && Boolean(account.phone)}
    />
  )
}

function LoadingRecord() {
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}>
      <LoadingStatus label="Carregando sua ficha…" />
    </View>
  )
}

function Form(props: {
  mode: WizardMode
  level: Level
  own: boolean
  slug: string | null
  entering: boolean
  nothingToAsk: boolean
}) {
  // Saving refreshes the account and would change the situation; keep the one it opened with.
  const [{ mode, level, own, slug, entering, nothingToAsk }] = useState(props)
  const router = useRouter()
  const { account, saveAnamnesis, saveProfile, saveDiscovery, enterSpace } = useStore()
  const space = slug ? (account?.spaces.find((item) => item.summary.slug === slug) ?? null) : null
  const [discoveryPending] = useState(Boolean(space?.discoveryPending))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(entering && nothingToAsk)
  // The space's own questions decide the screens: wait for them before starting.
  const [settings, setSettings] = useState<SpaceAnamnesis | null | undefined>(
    slug ? undefined : null,
  )
  useEffect(() => {
    if (!slug) return
    let live = true
    fetchSpaceAnamnesis(slug)
      .then((found) => live && setSettings(found))
      .catch(() => live && setSettings(null))
    return () => {
      live = false
    }
  }, [slug])
  // Sex, birth date and CPF already on record are not asked again.
  const [locked, setLocked] = useState<KnownIdentity>()
  useEffect(() => {
    let live = true
    void loadKnownIdentity(slug).then((found) => live && setLocked(found))
    return () => {
      live = false
    }
  }, [slug])
  const initial = own ? (space?.ownAnamnesis ?? null) : (account?.anamnesis ?? null)

  async function save({ discovery, discoveryOnly, ...record }: WizardResult) {
    setSaving(true)
    const failure =
      (discovery && slug ? await saveDiscovery(slug, discovery) : null) ??
      (discoveryOnly ? null : await saveAnamnesis(own ? slug : null, record, slug))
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

  if (!account || settings === undefined || locked === undefined) return <LoadingRecord />

  return (
    <AnamnesisWizard
      mode={mode}
      level={level}
      locked={locked}
      initial={initial}
      space={space?.summary ?? null}
      saving={saving}
      error={error}
      extra={settings?.extra}
      hidden={settings?.hidden ?? space?.rules.hidden}
      identity={space?.rules.identityRequired}
      discovery={discoveryPending ? (space?.summary.name ?? null) : null}
      account={{ name: account.name, phone: account.phone, email: account.email }}
      onContact={saveProfile}
      onSave={(record) => void save(record)}
      onClose={mode === 'edit' && router.canGoBack() ? () => router.back() : undefined}
    />
  )
}

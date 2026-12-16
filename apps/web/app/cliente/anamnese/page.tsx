'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { recordState, type Level } from '@luminix/contracts/anamnesis'
import {
  loadKnownIdentity,
  loadSpaceAnamnesis,
  saveAnamnesis,
  saveDiscovery,
  updateAccount,
  useClient,
  type SpaceAnamnesis,
} from '../../../lib/client-app/store'
import { safeReturnPath } from '../../../lib/client-app/booking-draft'
import { Splash } from '../../../components/client-app/shell'
import { Preparing } from '../../../components/client-app/ui'
import {
  AnamnesisWizard,
  type LockedIdentity,
  type WizardMode,
  type WizardResult,
} from '../../../components/client-app/anamnesis-wizard'

/**
 * One page for every record situation:
 * - no account record yet (right after sign-up): basic record, level I;
 * - a space that reuses the account record and needs a higher level: only the missing steps;
 * - a space with its own record (client did not share): that record, from scratch;
 * - a record past the space's validity (or asked by the team): everything prefilled, to confirm.
 * `?espaco=<slug>` picks the space; `&entrar=1` shows the welcome animation at the end.
 */
export default function AnamnesisPage() {
  const router = useRouter()
  const { ready, account } = useClient()
  const [params, setParams] = useState<{
    slug: string | null
    entering: boolean
    back: string | null
  } | null>(null)

  useEffect(() => {
    const search = new URLSearchParams(window.location.search)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL after hydration
    setParams({
      slug: search.get('espaco'),
      entering: search.get('entrar') === '1',
      back: safeReturnPath(search.get('voltar')),
    })
  }, [])
  useEffect(() => {
    if (ready && !account) router.replace('/cliente/entrar')
  }, [ready, account, router])

  if (!ready || !account || !params) return <Splash />
  const space = params.slug ? (account.spaces[params.slug] ?? null) : null
  const own = Boolean(space && !space.shareAnamnesis)
  const initial = own ? space!.anamnesis : account.anamnesis
  const level = (
    own ? space!.requiredLevel : Math.max(account.anamnesis?.level ?? 1, space?.requiredLevel ?? 1)
  ) as Level
  const state = recordState(initial, level, space?.rules)
  const nothingToAsk = state === 'ok' && !space?.discoveryPending && Boolean(account.phone)
  const mode: WizardMode = !initial
    ? 'new'
    : state === 'incomplete'
      ? 'upgrade'
      : state === 'expired'
        ? 'renew'
        : // Entering a space with a record that already serves it: at most "como descobriu".
          params.entering
          ? 'upgrade'
          : 'edit'

  return (
    <Form
      key={params.slug ?? 'conta'}
      mode={mode}
      level={level}
      own={own}
      slug={space?.summary.slug ?? null}
      entering={params.entering}
      back={params.back}
      nothingToAsk={nothingToAsk}
    />
  )
}

function Form(props: {
  mode: WizardMode
  level: Level
  own: boolean
  slug: string | null
  entering: boolean
  back: string | null
  nothingToAsk: boolean
}) {
  // Saving refreshes the account and would change the situation; the form keeps the one it opened.
  const [{ mode, level, own, slug, entering, back, nothingToAsk }] = useState(props)
  const router = useRouter()
  const { account } = useClient()
  const space = slug && account ? (account.spaces[slug] ?? null) : null
  const [discoveryPending] = useState(Boolean(space?.discoveryPending))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Entering a space with nothing to ask: straight in.
  const [done, setDone] = useState(entering && nothingToAsk)
  // The space's own questions decide the screens: wait for them before starting.
  const [settings, setSettings] = useState<SpaceAnamnesis | null | undefined>(
    slug ? undefined : null,
  )
  useEffect(() => {
    if (!slug) return
    let live = true
    void loadSpaceAnamnesis(slug).then((found) => live && setSettings(found))
    return () => {
      live = false
    }
  }, [slug])
  // Sex, birth date and CPF already on record are not asked again.
  const [locked, setLocked] = useState<LockedIdentity>()
  useEffect(() => {
    let live = true
    void loadKnownIdentity(slug).then((found) => live && setLocked(found))
    return () => {
      live = false
    }
  }, [slug])
  // Came from a booking on the space's site: back there, where it reopens.
  const goHome = useCallback(() => router.replace(back ?? '/cliente'), [router, back])
  const initial = own ? (space?.anamnesis ?? null) : (account?.anamnesis ?? null)

  async function save({ discovery, discoveryOnly, ...record }: WizardResult) {
    setSaving(true)
    const failure =
      (discovery && slug ? await saveDiscovery(slug, discovery) : null) ??
      (discoveryOnly ? null : await saveAnamnesis(own ? slug : null, record, slug))
    setSaving(false)
    if (failure) return setError(failure)
    if (entering && space) return setDone(true)
    if (back) return router.replace(back)
    // First record of a new account: next comes choosing the space.
    if (!slug && mode === 'new') return router.replace('/cliente/espacos')
    router.replace(mode === 'edit' ? '/cliente/perfil' : '/cliente')
  }

  if (done && space) return <Preparing space={space.summary} onDone={goHome} />
  if (!account || settings === undefined || locked === undefined) return <Splash />

  return (
    <div className="ca ca-flow" data-theme={space?.summary.theme ?? 'luminix'}>
      <div className="ca-flow-card">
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
          onContact={updateAccount}
          onSave={(record) => void save(record)}
          onCancel={mode === 'edit' ? () => router.back() : undefined}
        />
      </div>
    </div>
  )
}

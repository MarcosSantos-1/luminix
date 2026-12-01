'use client'

import type { PlanAccess } from './manager/manager-plan'
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import Link from 'next/link'
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation'
import { signOut } from 'firebase/auth'
import { AppStatus } from '@/components/app-status'
import { StatusPage } from '@/components/status/status-page'
import { useStaff } from '@/components/staff-provider'
import { SpaceThemeProvider } from '@/components/space-theme'
import { isSpaceKind, SpaceCopyEffect, SpaceKindProvider } from '@/lib/space-kind'
import { getFirebaseAuth } from '@/lib/firebase'

type ClinicContext = {
  clinic: {
    id: string
    name: string
    slug: string
    status: string
    share_code: string | null
    theme?: string
    space_kind?: string | null
    trial_ends_at?: string | null
  }
  permissions: string[]
  /** Luminix plan state (ADR-039), computed by the API. */
  access?: PlanAccess | null
}
const Context = createContext<ClinicContext | null>(null)

/** Synthetic context for the development-only visual fixture; never authorizes API access. */
export function ClinicVisualFixture({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV !== 'development') return null
  return (
    <Context.Provider
      value={{
        clinic: {
          id: '00000000-0000-4000-8000-000000000000',
          name: 'Espaço de teste',
          slug: 'visual-fixture',
          status: 'onboarding',
          share_code: null,
        },
        permissions: [],
      }}
    >
      {children}
    </Context.Provider>
  )
}
const clinicViews = new Map<string, ClinicContext>()
const clinicListeners = new Set<() => void>()

function subscribeClinics(listener: () => void) {
  clinicListeners.add(listener)
  return () => clinicListeners.delete(listener)
}

function rememberClinic(id: string, data: ClinicContext) {
  if (clinicViews.size >= 50 && !clinicViews.has(id)) {
    const oldest = clinicViews.keys().next().value
    if (oldest) clinicViews.delete(oldest)
  }
  clinicViews.set(id, data)
  clinicListeners.forEach((listener) => listener())
}

export function ClinicWorkspace({ children }: { children: ReactNode }) {
  const { clinicId } = useParams<{ clinicId: string }>()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const router = useRouter()
  const onboarding = pathname.endsWith('/onboarding')
  const onboardingPreview = onboarding && searchParams.get('simular') === '1'
  const staff = useStaff()
  const key = `${staff.user?.uid}/${clinicId}`
  const [state, setState] = useState<{
    key: string
    data?: ClinicContext
    denied?: boolean
    error?: string
  } | null>(null)
  const [logoutError, setLogoutError] = useState('')
  const cached = useSyncExternalStore(
    subscribeClinics,
    () => clinicViews.get(key) ?? null,
    () => null,
  )
  useEffect(() => {
    const user = staff.user
    if (!user || staff.loading || staff.error) return
    const abort = new AbortController()
    let active = true
    void (async () => {
      try {
        const response = await fetch(`/api/clinics/${clinicId}/context`, {
          headers: { authorization: `Bearer ${await user.getIdToken()}` },
          cache: 'no-store',
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(20_000)]),
        })
        if (!response.ok) {
          const denied = [401, 403, 404].includes(response.status)
          if (active && (denied || !clinicViews.has(key))) {
            clinicViews.delete(key)
            clinicListeners.forEach((listener) => listener())
            setState({
              key,
              denied,
              error:
                response.status === 429
                  ? 'Muitas solicitações seguidas. Aguarde um instante e tente novamente.'
                  : 'Não foi possível carregar a clínica agora.',
            })
          }
          return
        }
        const data = await response.json()
        const opened =
          data.clinic.id === clinicId ||
          data.clinic.share_code?.toUpperCase() === clinicId.toUpperCase()
        if (active && opened) {
          rememberClinic(key, data)
          setState({ key, data })
        }
      } catch {
        if (active && !clinicViews.get(key))
          setState({ key, error: 'Não foi possível carregar. Tente novamente.' })
      }
    })()
    return () => {
      active = false
      abort.abort()
    }
  }, [staff.user, staff.loading, staff.error, staff.revision, clinicId, key])
  const failed = state?.key === key && !state.data
  const visible =
    staff.loading || staff.error || !staff.user || failed
      ? undefined
      : state?.key === key
        ? state.data
        : cached
  useEffect(() => {
    if (!staff.loading && !staff.user) router.replace('/login')
  }, [staff.loading, staff.user, router])
  useEffect(() => {
    const code = visible?.clinic.share_code
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!code || !uuid.test(clinicId)) return
    const query = searchParams.toString()
    router.replace(`${pathname.replace(clinicId, code)}${query ? `?${query}` : ''}`)
  }, [visible, clinicId, pathname, router, searchParams])
  const scene = onboarding ? 'onboarding' : 'workspace'
  if (!staff.loading && !staff.user) return <AppStatus scene={scene} />
  if (!visible) {
    if (staff.error)
      return (
        <StatusPage
          kind={typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error'}
          text={staff.error}
          actions={[{ label: 'Tentar de novo', onClick: staff.refresh }]}
        />
      )
    if (staff.loading || state?.key !== key) return <AppStatus scene={scene} />
    return state?.denied ? (
      <StatusPage
        kind="forbidden"
        title="Este espaço não está liberado para você."
        text="O link pode ser de outro espaço ou o seu acesso a ele mudou. Volte ao painel para ver os espaços em que você trabalha."
        actions={[
          { label: 'Voltar ao painel', href: '/' },
          { label: 'Tentar de novo', onClick: staff.refresh },
        ]}
      />
    ) : (
      <StatusPage
        kind="error"
        text={state?.error}
        actions={[
          { label: 'Tentar de novo', onClick: staff.refresh },
          { label: 'Voltar ao painel', href: '/' },
        ]}
      />
    )
  }
  const spaceKind = visible.clinic.space_kind
  if (
    onboarding ||
    pathname === `/c/${clinicId}` ||
    pathname.endsWith('/recebimentos') ||
    pathname.endsWith('/settings') ||
    pathname.endsWith('/vitrine')
  )
    return (
      <Context.Provider value={visible}>
        <SpaceThemeProvider
          key={`${key}/${onboardingPreview}`}
          persist={!onboardingPreview}
          initialTheme={visible.clinic.theme}
          clinicId={visible.clinic.id}
          clinicCode={visible.clinic.share_code}
        >
          {/* The onboarding uses the kind of its own draft (it can still change there). */}
          <SpaceKindProvider kind={isSpaceKind(spaceKind) ? spaceKind : null}>
            {onboarding ? null : (
              <SpaceCopyEffect kind={isSpaceKind(spaceKind) ? spaceKind : null} />
            )}
            {children}
          </SpaceKindProvider>
        </SpaceThemeProvider>
      </Context.Provider>
    )
  return (
    <Context.Provider value={visible}>
      <main className="mx-auto max-w-3xl space-y-6 p-6">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5">
          <div>
            <h1 className="text-2xl font-bold">{visible.clinic.name}</h1>
            <p className="text-sm text-muted-foreground">
              {visible.clinic.status === 'draft' ? 'Clínica em configuração' : 'Clínica ativa'}
            </p>
          </div>
          <div className="flex gap-4">
            <button
              onClick={() => {
                void signOut(getFirebaseAuth()).catch(() =>
                  setLogoutError('Não foi possível sair.'),
                )
              }}
            >
              Sair
            </button>
          </div>
        </header>
        <nav className="flex gap-4" aria-label="Navegação da clínica">
          <Link href={`/c/${clinicId}`}>Início</Link>
          {visible.permissions.includes('settings:manage') && (
            <Link href={`/c/${clinicId}?secao=configuracoes`}>Configurações</Link>
          )}
          <button onClick={staff.refresh}>Atualizar acesso</button>
        </nav>
        {logoutError && <p role="alert">{logoutError}</p>}
        {children}
      </main>
    </Context.Provider>
  )
}
export function useClinic() {
  const context = useContext(Context)
  if (!context) throw new Error('ClinicWorkspace required')
  return context
}

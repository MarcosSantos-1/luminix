'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  Bell,
  CalendarDays,
  History,
  House,
  LayoutGrid,
  Plus,
  UserRound,
} from 'lucide-react'
import {
  chosenSpace,
  peekPendingSpace,
  rememberPendingSpace,
  setActiveSpace,
  useClient,
} from '../../lib/client-app/store'
import { recordState } from '@luminix/contracts/anamnesis'
import type { SpaceSummary } from '../../lib/client-app/types'
import { Avatar, Preparing, SpaceLogo } from './ui'
import { fetchSpace, useClinic } from './use-clinic'
import { loadPackages } from '../../lib/client-app/store'
import { Toaster } from './toast'
import { PendingPayment } from './pending-payment'

/**
 * Remembers `?espaco=<slug>` (button on the clinic site). Nothing is linked silently: the space
 * picker opens that space for confirmation once the visitor has a session and a record.
 */
/**
 * Safari on iPhone paints the bars (safe areas) with the theme-color: the space's deep color on
 * the home (its hero starts at the top), the page's light background elsewhere.
 */
function useSafeAreaTint(pathname: string) {
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const app = document.querySelector<HTMLElement>('.ca')
      const deep = app ? getComputedStyle(app).getPropertyValue('--deep').trim() : ''
      const color = pathname === '/cliente' && deep ? deep : '#f3f3f6'
      let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      if (!meta) {
        meta = document.createElement('meta')
        meta.name = 'theme-color'
        document.head.appendChild(meta)
      }
      meta.content = color
      document.documentElement.style.backgroundColor = color
    })
    return () => window.cancelAnimationFrame(frame)
  })
}

export function ClientRoot({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  useSafeAreaTint(pathname)
  // Arriving from the site's "Acessar Meu Espaço": the space's loading screen covers the
  // redirects (session check, space list, record) until a screen the person must see is up.
  const [arriving, setArriving] = useState<{
    slug: string
    space: SpaceSummary | null
    loaded: boolean
  } | null>(null)
  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get('espaco')
    if (!slug) return
    rememberPendingSpace(slug)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the URL
    setArriving({ slug, space: null, loaded: false })
    void fetchSpace(slug).then((found) =>
      setArriving(
        (current) => current && { ...current, space: found?.summary ?? null, loaded: true },
      ),
    )
    // A slow network still lets the person in.
    const timer = window.setTimeout(() => setArriving(null), 9000)
    return () => window.clearTimeout(timer)
  }, [])
  // Screens that need the person (sign in, record) or the space's own entry animation end it.
  // The sign-in screen takes the space's colors: it shows once they are known.
  const settled =
    (/^\/cliente\/(entrar|cadastro|anamnese|nova-senha)/.test(pathname) &&
      arriving?.loaded !== false) ||
    (pathname === '/cliente' && arriving !== null && !peekPendingSpace())
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ends the cover once settled
    if (settled && arriving) setArriving(null)
  }, [settled, arriving])
  return (
    <>
      {children}
      {arriving && !settled ? (
        arriving.space ? (
          <Preparing space={arriving.space} />
        ) : (
          <Splash />
        )
      ) : null}
    </>
  )
}

export function Splash() {
  return (
    <div className="ca ca-splash" data-theme="luminix" role="status" aria-label="Carregando">
      <span />
    </div>
  )
}

const home = { href: '/cliente', label: 'Início', icon: House }
const services = { href: '/cliente/servicos', label: 'Serviços', icon: LayoutGrid }
const agenda = { href: '/cliente/agenda', label: 'Agenda', icon: CalendarDays }
const history = { href: '/cliente/historico', label: 'Histórico', icon: History }
const profile = { href: '/cliente/perfil', label: 'Perfil', icon: UserRound }
// Phone bar: home sits in the middle, under the thumb.
const tabs: { href: string; label: string; icon: typeof House; primary?: boolean }[] = [
  history,
  services,
  { ...home, primary: true },
  agenda,
  profile,
]
const sideLinks = [home, services, agenda, history]

export function AppShell({ children }: { children: ReactNode }) {
  const { ready, account, space, anamnesis } = useClient()
  const router = useRouter()
  const pathname = usePathname()
  // A new tab has not picked a space yet, so the list comes first. The clinic site
  // (`?espaco=`) and a choice already made in this tab go straight in.
  const [gate, setGate] = useState<'wait' | 'in' | 'picker'>('wait')
  useEffect(() => {
    if (!ready || !account?.anamnesis) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- tab storage is read after hydration
      if (ready) setGate('in')
      return
    }
    const pending = peekPendingSpace()
    const chosen = chosenSpace()
    if (pending || !chosen || !account.spaces[chosen]) {
      setGate('picker')
      return
    }
    if (account.activeSlug !== chosen) setActiveSpace(chosen)
    setGate('in')
  }, [ready, account])
  const target =
    !ready || gate === 'wait'
      ? null
      : !account
        ? '/cliente/entrar'
        : !account.anamnesis
          ? '/cliente/anamnese'
          : gate === 'picker'
            ? '/cliente/espacos'
            : !space
              ? '/cliente/espacos'
              : recordState(anamnesis, space.requiredLevel, space.rules) !== 'ok'
                ? `/cliente/anamnese?espaco=${space.summary.slug}`
                : null
  useEffect(() => {
    if (target) router.replace(target)
  }, [target, router])
  // The space's screen stays up until its services and the client's visits are here, instead of
  // pages full of empty cards. Loaded once per visit; a slow network still gets in after 8 s.
  const slug = space?.summary.slug ?? null
  const { status: clinicStatus } = useClinic(slug)
  const [held, setHeld] = useState(true)
  const dataReady = Boolean(space?.loaded) && clinicStatus !== 'loading'
  useEffect(() => {
    if (slug) void loadPackages(slug)
  }, [slug])
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(() => setHeld(false), dataReady ? 700 : 8000)
    return () => clearTimeout(timer)
  }, [held, dataReady])
  if (!ready || gate !== 'in' || !account || !space || !anamnesis || target) return <Splash />
  if (held && !target) return <Preparing space={space.summary} />

  const unread = space.notices.filter((item) => !item.read).length
  // Exact segment match: /cliente/agendar must not light up /cliente/agenda.
  const isActive = (href: string) =>
    pathname === href || (href !== '/cliente' && pathname.startsWith(`${href}/`))

  return (
    <div className="ca ca-app" data-theme={space.summary.theme}>
      <aside className="ca-side">
        <Link className="ca-side-space" href="/cliente/espacos" aria-label="Trocar de espaço">
          <SpaceLogo space={space.summary} size={42} />
          <span>
            <strong>{space.summary.name}</strong>
            <small>Trocar de espaço</small>
          </span>
          <ArrowLeftRight size={16} aria-hidden />
        </Link>
        <nav aria-label="Navegação principal">
          <Link href="/cliente/agendar" className="ca-side-primary">
            <Plus size={19} aria-hidden /> Agendar
          </Link>
          {sideLinks.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-current={isActive(href) ? 'page' : undefined}>
              <Icon size={19} aria-hidden /> {label}
            </Link>
          ))}
          <Link
            href="/cliente/notificacoes"
            aria-current={isActive('/cliente/notificacoes') ? 'page' : undefined}
          >
            <Bell size={19} aria-hidden /> Notificações
            {unread > 0 && <b>{unread}</b>}
          </Link>
          <Link href={profile.href} aria-current={isActive(profile.href) ? 'page' : undefined}>
            <UserRound size={19} aria-hidden /> Perfil
          </Link>
        </nav>
        <Link className="ca-side-user" href="/cliente/perfil">
          <Avatar name={account.name} photo={anamnesis.photo} size={38} />
          <span>
            <strong>{account.name}</strong>
            <small>{account.email}</small>
          </span>
        </Link>
      </aside>
      <main className="ca-main" id="conteudo">
        <PendingPayment />
        {children}
      </main>
      <Toaster />
      <nav className="ca-tabs" aria-label="Navegação principal">
        {tabs.map(({ href, label, icon: Icon, primary }) => (
          <Link
            key={href}
            href={href}
            className={primary ? 'ca-tab-primary' : undefined}
            aria-current={isActive(href) ? 'page' : undefined}
            aria-label={label}
          >
            <Icon size={primary ? 22 : 20} aria-hidden />
            {!primary && <span>{label}</span>}
          </Link>
        ))}
      </nav>
    </div>
  )
}

'use client'

import { Avatar, Button, Card, Dropdown, Modal, SearchField } from '@heroui/react'
import {
  ArrowLeftRight,
  ArrowRight,
  Bell,
  Bug,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Crown,
  Download,
  ListChecks,
  PartyPopper,
  SlidersHorizontal,
  LogOut,
  Plus,
  RotateCcw,
  Sparkles,
  Search,
  Settings2,
  UserRound,
  Megaphone,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import './data-kit.css'
import { AccountModal, type OwnAccount } from './account-modal'
import { useManagerMessages } from '@/hooks/use-manager-messages'
import { useManagerLayout } from '@/hooks/use-manager-layout'
import { useManagerSpotlight } from '@/hooks/use-manager-spotlight'
import { useManagerSection } from '@/hooks/use-manager-section'
import {
  managerNavigation,
  sectionSearchExamples,
  sectionSketches,
  type ManagerSectionId,
} from './demo-data'
import { ManagerMessageModal } from './manager-message-modal'
import { createActions } from './create-actions'
import { ManagerAppearanceShell, ManagerDesignButton } from './manager-appearance'
import { ManagerMobileNav } from './manager-mobile-nav'
import { InstallAppModal } from './install-app-modal'
import { FirstSteps } from './first-steps'
import { SectionIntro } from './section-intro'
import { supportWhatsAppUrl } from './support'
import { TourFinishModal } from './tour-finish-modal'
import { setFlag } from '@/lib/first-steps'
import { setDebugNews, useDebugNews } from '@/lib/debug-news'
import { QuickModal } from './quick-modal'
import { detectDevice, listenForInstallPrompt, shouldOfferInstall } from '@/lib/install-app'
import {
  PlanBanner,
  PlanModal,
  planStatus,
  previewPlans,
  type PlanAccess,
  type PlanPreview,
} from './manager-plan'
import { ManagerSidebar } from './manager-sidebar'
import {
  firstManagerTourStep,
  clearTourHandoff,
  ManagerTour,
  takeTourHandoff,
  type ManagerTourStep,
} from './manager-tour'
import {
  ManagerSettingsNav,
  managerSettingsSections,
  type ManagerSettingsSection,
} from './manager-settings-nav'
import './manager-controls.css'
import { HomePanels } from './sections/home-panels'
import { SectionSketchView } from './sections/section-sketch'
import type { ClinicApi } from './settings/clinic-api'
import {
  NoticeCarousel,
  NotificationBell,
  WorkspaceSignals,
  type GoTarget,
  type SearchFocus,
} from './workspace/workspace-signals'
import { WorkspaceSearch } from './workspace/workspace-search'

export type MediaIncoming = { files: File[]; nonce: number }

/** The search bar lives only where a broad search makes sense. */
const searchSections = new Set<ManagerSectionId>(['inicio', 'configuracoes'])

function normalize(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function ManagerHome({
  clinicName = 'Clínica de demonstração',
  userName: givenName = 'Marcos',
  onAccountSaved,
  canManageSettings = true,
  sections,
  settingsTabs,
  profile,
  settings,
  paymentsAction,
  onboardingPreviewHref,
  media,
  panels,
  shareCode,
  banner,
  initialSection = 'inicio',
  initialSettingsTab,
  messages,
  userEmail,
  workspace,
  onLogout,
  signingOut = false,
  logoutError,
  trialEndsAt,
  access,
  canPay = false,
}: {
  clinicName?: string
  userName?: string
  /** Runs after "Minha conta" is saved (keeps the sign-in profile name in step). */
  onAccountSaved?: (name: string) => void | Promise<void>
  canManageSettings?: boolean
  /** Sections allowed by the person's access level; all when omitted (demo). */
  sections?: ManagerSectionId[]
  settingsTabs?: ManagerSettingsSection[]
  profile?: ReactNode
  paymentsAction?: ReactNode
  onboardingPreviewHref?: string
  /**
   * Media library (Mídia); a placeholder explains it in the demo. The function form receives
   * photos picked from the mobile "+" menu, to be sent as soon as the library opens.
   */
  media?: ReactNode | ((incoming: MediaIncoming | null, focus: SearchFocus | null) => ReactNode)
  /** Real section content backed by the API; replaces the illustrative sketch. */
  panels?: Partial<
    Record<
      ManagerSectionId,
      (context: {
        createSignal: number
        navigate: (label: string) => void
        /** Set when a search result opened this page with its search box filled. */
        focus: SearchFocus | null
        tourOpen: boolean
        go: (target: GoTarget) => void
      }) => ReactNode
    >
  >
  settings?: (tab: ManagerSettingsSection, open: (section: ManagerSectionId) => void) => ReactNode
  shareCode?: string | null
  banner?: ReactNode
  initialSection?: string
  initialSettingsTab?: string
  messages?: {
    welcome: boolean
    scope?: string
    demoPublicUrl?: string
    getPublicUrl?: (signal: AbortSignal) => Promise<string | null>
  }
  userEmail?: string
  /** Real clinic: notifications, notices on top and the indexed search. */
  workspace?: { api: ClinicApi; clinicId: string; canAudit: boolean }
  onLogout?: () => void
  signingOut?: boolean
  logoutError?: string
  trialEndsAt?: string | null
  /** Luminix plan state (ADR-039), from the clinic context. */
  access?: PlanAccess | null
  /** Who may subscribe and manage the card (settings:manage). */
  canPay?: boolean
} = {}) {
  const navigation = useMemo(
    () =>
      managerNavigation.filter(
        (item) =>
          (item.id !== 'configuracoes' || canManageSettings) &&
          (!sections || sections.includes(item.id)),
      ),
    [canManageSettings, sections],
  )
  const allowedIds = useMemo(() => navigation.map((item) => item.id), [navigation])
  const showPlan = !workspace || canPay
  const { section: sectionId, select } = useManagerSection(allowedIds, initialSection)
  const section = navigation.find((item) => item.id === sectionId) ?? navigation[0]
  // "+" asks one page to open its creation form. It is tied to that page, so opening the
  // page later through the menu never reopens the form.
  const [create, setCreate] = useState({ section: '', count: 0 })
  const requestCreate = (target: string) =>
    setCreate((current) => ({ section: target, count: current.count + 1 }))
  // Every page starts at the top, wherever the previous one was scrolled to.
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [sectionId])
  // A request made for another page is spent once the person leaves it.
  const [seenSection, setSeenSection] = useState(sectionId)
  if (seenSection !== sectionId) {
    setSeenSection(sectionId)
    if (create.section && create.section !== sectionId) setCreate({ section: '', count: 0 })
  }
  const createSignal = create.section === sectionId ? create.count : 0
  // "Minha conta": the name and photo the person keeps in this space win over the sign-in name.
  const [account, setAccount] = useState<OwnAccount | null>(null)
  const [accountOpen, setAccountOpen] = useState(false)
  const accountApi = workspace?.api
  useEffect(() => {
    if (!accountApi?.ready) return
    let active = true
    void accountApi
      .get<OwnAccount>('account')
      .then((data) => active && setAccount(data))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [accountApi])
  const userName = account?.name || givenName
  const firstName = userName.trim().split(/\s+/)[0] || 'Gestor'
  const initials =
    userName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase() || 'G'
  const message = useManagerMessages(messages?.welcome ?? false, messages?.scope)
  const [tourOpen, setTourOpen] = useState(false)
  const [spotlight, setSpotlight] = useState<string>()
  const [settingsTab, setSettingsTab] = useState<ManagerSettingsSection>(
    () =>
      managerSettingsSections.find(
        ({ id }) =>
          id === (initialSettingsTab === 'acessos' ? 'equipe' : initialSettingsTab) &&
          (!settingsTabs || settingsTabs.includes(id)),
      )?.id ??
      settingsTabs?.[0] ??
      'espaco',
  )
  const shell = useRef<HTMLDivElement>(null)
  useManagerSpotlight(shell, spotlight)
  const { collapsed, setCollapsed, searchOpen, changeSearch, query, setQuery, searchTrigger } =
    useManagerLayout(!message.view && !spotlight)
  const fileInput = useRef<HTMLInputElement>(null)
  const glassPanel = useRef<HTMLDivElement>(null)
  const sectionHeading = useRef<HTMLHeadingElement>(null)
  const router = useRouter()
  const [planOpen, setPlanOpen] = useState(false)
  const [planNow, setPlanNow] = useState(() => Date.now())
  const [debugPlanOpen, setDebugPlanOpen] = useState(false)
  /** "Tenha o Luminix na tela inicial": offered on phones after the tour, or on its own. */
  const [installApp, setInstallApp] = useState<'auto' | 'manual' | 'debug' | null>(null)
  /** Welcome at the end of the tour: 12 free days, notifications, next steps. */
  const [finishOpen, setFinishOpen] = useState(false)
  const installOffered = useRef(false)
  useEffect(() => listenForInstallPrompt(), [])
  const [trialDays, setTrialDays] = useState(12)
  useEffect(() => {
    const update = () => setPlanNow(Date.now())
    const timer = window.setInterval(update, 15_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  const [simulation, setSimulation] = useState<{
    scope: string
    plan: PlanPreview
    days?: number
  } | null>(null)
  const planScope = workspace?.clinicId ?? messages?.scope ?? clinicName
  const firstStepsScope = workspace?.clinicId ?? 'preview'
  const preview = simulation?.scope === planScope ? simulation.plan : undefined
  const previewDays = preview ? simulation?.days : undefined
  const currentPlanStatus =
    previewDays !== undefined
      ? planStatus(new Date(planNow + previewDays * 86_400_000).toISOString(), planNow)
      : preview
        ? previewPlans[preview].title
        : planStatus(trialEndsAt, planNow, access)
  const openPlan = () => {
    setPlanNow(Date.now())
    setPlanOpen(true)
  }
  // A write refused for the plan (402) opens "Meu plano" instead of a generic error.
  useEffect(() => {
    const open = () => {
      setPlanNow(Date.now())
      setPlanOpen(true)
    }
    window.addEventListener('luminix:subscription-required', open)
    return () => window.removeEventListener('luminix:subscription-required', open)
  }, [])
  const [notice, setNotice] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState(true)
  const showNews = useDebugNews()
  const [focus, setFocus] = useState<SearchFocus | null>(null)
  const [incomingMedia, setIncomingMedia] = useState<MediaIncoming | null>(null)
  const realClinic = shareCode !== undefined
  const isHome = section.id === 'inicio'
  const messageOpen = Boolean(message.view)
  // On a phone, a few seconds after the home settles (no welcome, no tour on screen).
  useEffect(() => {
    if (!isHome || messageOpen || tourOpen || finishOpen || installOffered.current) return
    const timer = window.setTimeout(() => {
      if (installOffered.current || !shouldOfferInstall(detectDevice())) return
      installOffered.current = true
      setInstallApp('auto')
    }, 6000)
    return () => window.clearTimeout(timer)
  }, [isHome, messageOpen, tourOpen, finishOpen])

  /** Where the tour resumes when the person comes back from the site editor. */
  const [tourResume, setTourResume] = useState<string>()
  useEffect(() => {
    const after = takeTourHandoff()
    if (!after) return
    /* eslint-disable react-hooks/set-state-in-effect -- resumes once, reading sessionStorage */
    setTourResume(after)
    setTourOpen(true)
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [])

  function startTour() {
    setTourResume(undefined)
    setTourOpen(true)
    showTourStep(firstManagerTourStep)
  }

  /** The tour only opens the section; it never locks the panel (the person can tap around). */
  function showTourStep(step: ManagerTourStep | null) {
    if (!step) return
    if (step.settings) setSettingsTab(step.settings)
    select(step.section, 'replace')
  }

  function offerInstall() {
    if (installOffered.current || !shouldOfferInstall(detectDevice())) return
    installOffered.current = true
    setInstallApp('auto')
  }

  function closeTour() {
    clearTourHandoff()
    setSpotlight(undefined)
    setTourOpen(false)
    offerInstall()
    requestAnimationFrame(() => sectionHeading.current?.focus({ preventScroll: true }))
  }

  /** Last step: back on Início, with the welcome screen; the phone install comes after it. */
  function finishTour() {
    clearTourHandoff()
    setSpotlight(undefined)
    setTourOpen(false)
    select('inicio', 'replace')
    setFinishOpen(true)
  }

  function closeFinish() {
    setFinishOpen(false)
    offerInstall()
  }

  function closeNotice() {
    setNotice(null)
  }

  function openNotice(label: string) {
    setNotice(label)
  }

  function openAccount() {
    if (workspace) setAccountOpen(true)
    else openNotice('Minha conta')
  }

  function navigate(label: string) {
    if (label === 'Novo agendamento') {
      select('agenda')
      requestCreate('agenda')
      return
    }
    if (label === 'Adicionar cliente') {
      select('clientes')
      requestCreate('clientes')
      return
    }
    if (label === 'Agenda semanal' || label === 'Agenda completa') {
      select('agenda')
      return
    }
    if (label === 'Programar locação') {
      go({ section: 'servicos', tab: 'equipment' })
      return
    }
    const match = navigation.find((item) => item.label === label)
    if (match) {
      select(match.id)
      return
    }
    const settingsTarget = managerSettingsSections.find(
      (item) =>
        item.label ===
        (label === 'Equipe e horários' || label === 'Acessos e logins' ? 'Equipe' : label),
    )
    if (settingsTarget) {
      select('configuracoes')
      setSettingsTab(settingsTarget.id)
      return
    }
    // The "+" action of a real section opens its own creation form.
    if (panels?.[section.id] && label === section.createLabel) {
      requestCreate(section.id)
      return
    }
    openNotice(label)
  }

  /** Opens a page (and settings tab), optionally filling its search or pointing at a field. */
  function go(target: GoTarget) {
    // "Receber pelo app" is its own page (Stripe); notices about it lead to the next steps.
    if (target.section === 'recebimentos') {
      if (workspace) router.push(`/c/${workspace.clinicId}/recebimentos#proximos-passos`)
      return
    }
    if (!allowedIds.includes(target.section as ManagerSectionId)) return
    changeSearch(false)
    select(target.section as ManagerSectionId)
    if (target.tab) {
      const tab = managerSettingsSections.find(({ id }) => id === target.tab)?.id
      if (tab && (!settingsTabs || settingsTabs.includes(tab))) setSettingsTab(tab)
    }
    if (target.create) requestCreate(target.section)
    setFocus(
      target.overdue ||
        target.query ||
        ((target.section === 'servicos' || target.section === 'marketing') && target.tab)
        ? {
            section: target.section,
            query: target.query ?? '',
            tab: target.tab,
            equipmentId: target.equipmentId,
            overdue: target.overdue,
            nonce: Date.now(),
          }
        : null,
    )
    if (target.anchor) highlightAnchor(target.anchor)
  }

  const needle = normalize(query)
  const results = [
    ...navigation.map((item) => ({
      key: `page-${item.id}`,
      title: item.label,
      detail: 'Página do gestor',
      sectionId: item.id as ManagerSectionId | undefined,
    })),
    ...sectionSearchExamples(section.id).map((item, index) => ({
      key: `example-${index}-${item.title}`,
      title: item.title,
      detail: item.detail,
      sectionId: undefined,
    })),
  ].filter((item) => normalize(`${item.title} ${item.detail}`).includes(needle))

  const realPanel = panels?.[section.id]
  const panelFocus = focus?.section === section.id ? focus : null
  const sketch =
    realPanel ||
    (realClinic && section.id === 'financeiro') ||
    section.id === 'inicio' ||
    section.id === 'configuracoes' ||
    section.id === 'midia' ||
    (realClinic && (section.id === 'agenda' || section.id === 'clientes'))
      ? null
      : sectionSketches[section.id]
  // Only example content is labelled; real pages need no caption.
  const showDemoLabel = !realClinic || Boolean(sketch)
  const demoLabel = realClinic ? 'ESBOÇO' : 'PRÉVIA DO GESTOR'
  const demoDetail = isHome
    ? 'Agenda e indicadores demonstrativos'
    : 'Exemplos ilustrativos desta seção'

  const quickActions = createActions.filter((action) => allowedIds.includes(action.section))
  const hasContextAction = !['inicio', 'agenda', 'clientes', 'midia'].includes(section.id)

  const shellContent = (
    <ManagerAppearanceShell
      legacyScope={messages?.scope ?? (realClinic ? undefined : 'preview')}
      panelRef={glassPanel}
      className={`manager-shell ${collapsed ? 'is-collapsed' : ''}`}
      ref={shell}
      data-theme="manager-glass"
    >
      <a href="#manager-content" className="manager-skip">
        Pular para o conteúdo
      </a>
      <ManagerSidebar
        navigation={navigation}
        activeLabel={section.label}
        collapsed={collapsed}
        showPlan={showPlan}
        planStatus={currentPlanStatus}
        onPlan={openPlan}
        onToggle={() => setCollapsed((value) => !value)}
        onNavigate={navigate}
      />
      <main className="manager-main" id="manager-content">
        {preview || !showPlan ? null : <PlanBanner access={access} onOpen={openPlan} />}
        <header className="manager-header">
          <div className="manager-greeting">
            {isHome ? (
              <>
                <h1 ref={sectionHeading} tabIndex={-1} data-manager-spotlight="section-heading">
                  Olá, {firstName}!{' '}
                  <span className="manager-wave" aria-hidden>
                    👋
                  </span>
                </h1>
                <span>{clinicName}</span>
              </>
            ) : (
              <>
                <p>{clinicName}</p>
                <h1 ref={sectionHeading} tabIndex={-1} data-manager-spotlight="section-heading">
                  {section.label}
                </h1>
              </>
            )}
          </div>
          {searchSections.has(section.id) ? (
            <Button
              ref={searchTrigger}
              data-manager-spotlight="search"
              className="manager-search-trigger"
              variant="secondary"
              onPress={() => changeSearch(true)}
              aria-label={`Buscar em ${section.label} (Control ou Command K)`}
            >
              <Search size={19} />
              <span>{section.searchPlaceholder}</span>
              <kbd>Ctrl/⌘ K</kbd>
            </Button>
          ) : null}
          <div className="manager-header-actions">
            {(quickActions.length > 0 || hasContextAction) && (
              <Dropdown>
                <Dropdown.Trigger className="manager-create-trigger" aria-label="Criação rápida">
                  <Plus size={21} aria-hidden />
                </Dropdown.Trigger>
                <Dropdown.Popover
                  className="manager-account-menu manager-create-menu"
                  placement="bottom end"
                >
                  <Dropdown.Menu
                    aria-label="Criação rápida"
                    onAction={(key) => {
                      if (key === 'current') return navigate(section.createLabel)
                      const action = quickActions.find(({ id }) => id === key)
                      if (action?.upload) fileInput.current?.click()
                      else if (action) go({ section: action.section, create: action.create })
                    }}
                  >
                    {hasContextAction && (
                      <Dropdown.Item id="current" textValue={section.createLabel}>
                        <section.icon size={18} aria-hidden />
                        <span>{section.createLabel}</span>
                      </Dropdown.Item>
                    )}
                    {quickActions.map(({ id, label, detail, icon: Icon }) => (
                      <Dropdown.Item key={id} id={id} textValue={label}>
                        <Icon size={18} aria-hidden />
                        <span>
                          <strong>{label}</strong>
                          <small>{detail}</small>
                        </span>
                      </Dropdown.Item>
                    ))}
                  </Dropdown.Menu>
                </Dropdown.Popover>
              </Dropdown>
            )}
            {workspace ? (
              <NotificationBell api={workspace.api} go={go} />
            ) : (
              <Button
                isIconOnly
                aria-label="Novidades e avisos"
                className="manager-icon-button"
                onPress={message.openUpdates}
              >
                <Bell size={20} />
              </Button>
            )}
            <ManagerDesignButton />
            <Dropdown>
              <Dropdown.Trigger className="manager-profile" aria-label={`Conta: ${userName}`}>
                <Avatar size="sm">
                  {account?.photo ? <Avatar.Image src={account.photo} alt="" /> : null}
                  <Avatar.Fallback>{initials}</Avatar.Fallback>
                </Avatar>
                <span>
                  {firstName} <ChevronDown size={14} />
                </span>
              </Dropdown.Trigger>
              <Dropdown.Popover className="manager-account-menu" placement="bottom end">
                <div className="manager-account-head">
                  <strong>{userName}</strong>
                  {userEmail && <span>{userEmail}</span>}
                </div>
                <Dropdown.Menu
                  aria-label="Conta"
                  onAction={(key) => {
                    if (key === 'plan') openPlan()
                    if (key === 'spaces') router.push('/c')
                    if (key === 'design')
                      requestAnimationFrame(() => glassPanel.current?.showPopover())
                    if (key === 'account') openAccount()
                    if (key === 'settings') select('configuracoes')
                    if (key === 'logout') {
                      if (onLogout) onLogout()
                      else openNotice('Sair')
                    }
                  }}
                >
                  <Dropdown.Item id="account" textValue="Minha conta">
                    <UserRound size={18} />
                    <span>Minha conta</span>
                  </Dropdown.Item>
                  <Dropdown.Item id="spaces" textValue="Trocar de espaço">
                    <ArrowLeftRight size={18} />
                    <span>Trocar de espaço</span>
                  </Dropdown.Item>
                  {showPlan ? (
                    <Dropdown.Item id="plan" textValue="Meu plano">
                      <Crown size={18} />
                      <span>Meu plano</span>
                    </Dropdown.Item>
                  ) : null}
                  {/* Desktop has its own design button in the header; phones only here. */}
                  <Dropdown.Item
                    id="design"
                    textValue="Ajustar design"
                    className="manager-menu-mobile-only"
                  >
                    <SlidersHorizontal size={18} />
                    <span>Ajustar design</span>
                  </Dropdown.Item>
                  {canManageSettings ? (
                    <Dropdown.Item id="settings" textValue="Configurações">
                      <Settings2 size={18} />
                      <span>Configurações</span>
                    </Dropdown.Item>
                  ) : null}
                  <Dropdown.Item
                    id="logout"
                    textValue="Sair"
                    variant="danger"
                    isDisabled={signingOut}
                  >
                    <LogOut size={18} />
                    <span>{signingOut ? 'Saindo…' : 'Sair'}</span>
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </div>
        </header>
        {logoutError && (
          <p className="manager-logout-error" role="alert">
            {logoutError}
          </p>
        )}
        {showDemoLabel && (
          <div className="manager-demo-label">
            <span>
              <i />
              {demoLabel}
            </span>
            <span>{demoDetail}</span>
          </div>
        )}
        {workspace ? (
          <AccountModal
            api={workspace.api}
            fallbackName={givenName === 'Gestor' ? '' : givenName}
            fallbackEmail={userEmail}
            isOpen={accountOpen}
            onOpenChange={setAccountOpen}
            onSaved={async (saved) => {
              setAccount(saved)
              await onAccountSaved?.(saved.name)
            }}
          />
        ) : null}
        {workspace && isHome ? <NoticeCarousel go={go} /> : null}
        {canManageSettings &&
        (workspace || !realClinic) &&
        !(section.id === 'configuracoes' && settingsTab === 'ajuda') ? (
          <FirstSteps
            api={workspace?.api}
            scope={firstStepsScope}
            go={go}
            onNewAppointment={() => navigate('Novo agendamento')}
            onInstall={() => setInstallApp('manual')}
            onTour={startTour}
            getPublicUrl={messages?.getPublicUrl}
          />
        ) : null}
        {section.id !== 'configuracoes' && banner}
        {section.id === 'financeiro' && paymentsAction}
        {realPanel && !tourOpen && !finishOpen && !messageOpen ? (
          <SectionIntro key={section.id} section={section.id} scope={firstStepsScope} />
        ) : null}
        {realPanel ? realPanel({ createSignal, navigate, focus: panelFocus, go, tourOpen }) : null}
        {section.id === 'inicio' && !realPanel && (
          <HomePanels
            announcement={announcement && showNews}
            onDismissAnnouncement={() => setAnnouncement(false)}
            onNavigate={navigate}
          />
        )}
        {section.id === 'midia' &&
          (typeof media === 'function' ? media(incomingMedia, panelFocus) : media)}
        {sketch && (
          <SectionSketchView
            sketch={sketch}
            createLabel={section.createLabel}
            onAction={navigate}
          />
        )}
        {section.id === 'configuracoes' && (
          <>
            <ManagerSettingsNav
              current={settingsTab}
              onSelect={setSettingsTab}
              visible={settingsTabs}
            />
            {settingsTab === 'ajuda' ? (
              <>
                <FirstSteps
                  inline
                  api={workspace?.api}
                  scope={firstStepsScope}
                  go={go}
                  onNewAppointment={() => navigate('Novo agendamento')}
                  onInstall={() => setInstallApp('manual')}
                  onTour={startTour}
                  getPublicUrl={messages?.getPublicUrl}
                />
                <div className="fs-help">
                  <Button variant="secondary" onPress={startTour}>
                    Refazer o tour
                  </Button>
                  <a
                    className="button button--secondary"
                    href={supportWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Falar com o suporte
                  </a>
                </div>
              </>
            ) : settings ? (
              settings(settingsTab, select)
            ) : (
              <Card className="manager-panel">
                <Card.Header>
                  <Card.Title>
                    {managerSettingsSections.find(({ id }) => id === settingsTab)?.label}
                  </Card.Title>
                </Card.Header>
                <Card.Content>
                  <p>Os dados e controles desta seção ficam disponíveis no painel do seu espaço.</p>
                </Card.Content>
              </Card>
            )}
          </>
        )}
        <footer className="manager-footer">
          <span>Luminix · tempo para o que importa.</span>
          {/* Shortcuts to simulate states: only on a developer's machine, never published. */}
          {isHome && process.env.NODE_ENV === 'development' && (
            <Dropdown>
              <Dropdown.Trigger className="manager-debug-button" isDisabled={tourOpen}>
                <Bug size={15} aria-hidden /> Debug <ChevronUp size={14} aria-hidden />
              </Dropdown.Trigger>
              <Dropdown.Popover placement="top end" className="manager-account-menu">
                <Dropdown.Menu
                  aria-label="Debug"
                  onAction={(key) => {
                    if (key === 'tour') startTour()
                    if (key === 'plan') setDebugPlanOpen(true)
                    if (key === 'welcome') message.openWelcome()
                    if (key === 'install') setInstallApp('debug')
                    if (key === 'finish') setFinishOpen(true)
                    if (key === 'news') setDebugNews(!showNews)
                    if (key === 'steps') setFlag(firstStepsScope, 'hidden', false)
                  }}
                >
                  {onboardingPreviewHref && (
                    <Dropdown.Item
                      id="onboarding"
                      href={onboardingPreviewHref}
                      textValue="Voltar ao onboarding"
                    >
                      <RotateCcw size={16} aria-hidden /> Voltar ao onboarding
                    </Dropdown.Item>
                  )}
                  <Dropdown.Item id="welcome" textValue="Simular boas-vindas">
                    <Sparkles size={16} aria-hidden /> Simular boas-vindas
                  </Dropdown.Item>
                  <Dropdown.Item id="tour" textValue="Abrir tour">
                    <Bug size={16} aria-hidden /> Abrir tour
                  </Dropdown.Item>
                  <Dropdown.Item id="finish" textValue="Simular fim do tour">
                    <PartyPopper size={16} aria-hidden /> Simular fim do tour
                  </Dropdown.Item>
                  <Dropdown.Item id="steps" textValue="Reabrir primeiros passos">
                    <ListChecks size={16} aria-hidden /> Reabrir primeiros passos
                  </Dropdown.Item>
                  <Dropdown.Item id="news" textValue="Novidades Luminix">
                    <Megaphone size={16} aria-hidden />{' '}
                    {showNews ? 'Ocultar novidades Luminix' : 'Mostrar novidades Luminix'}
                  </Dropdown.Item>
                  <Dropdown.Item id="install" textValue="Simular baixar o app">
                    <Download size={16} aria-hidden /> Simular baixar o app
                  </Dropdown.Item>
                  <Dropdown.Item id="plan" textValue="Simular assinatura">
                    <CreditCard size={16} /> Simular assinatura
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          )}
        </footer>
      </main>
      <ManagerMobileNav
        navigation={navigation}
        current={section.id}
        onSelect={(id) => select(id)}
        go={go}
        onAccount={openAccount}
        showPlan={showPlan}
        planStatus={currentPlanStatus}
        onPlan={openPlan}
        pickMedia={() => fileInput.current?.click()}
      />
      <input
        ref={fileInput}
        hidden
        multiple
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (!files.length) return
          setIncomingMedia({ files, nonce: Date.now() })
          select('midia')
        }}
      />
      {isHome && debugPlanOpen && (
        <QuickModal
          isOpen
          onOpenChange={setDebugPlanOpen}
          title="Simular assinatura"
          subtitle="Veja como cada situação aparece em Meu plano. A simulação dura enquanto o painel estiver aberto."
        >
          <label className="plan-debug-days">
            Dias restantes no teste
            <input
              type="range"
              min={0}
              max={12}
              value={trialDays}
              onChange={(event) => setTrialDays(Number(event.target.value))}
            />
            <output>{trialDays}</output>
          </label>
          <Button
            variant="secondary"
            onPress={() => {
              setSimulation({
                scope: planScope,
                plan: trialDays === 0 ? 'expired' : 'trial',
                days: trialDays,
              })
              setDebugPlanOpen(false)
              openPlan()
            }}
          >
            Simular contagem
          </Button>
          <div className="plan-debug-options">
            {(Object.keys(previewPlans) as PlanPreview[]).map((id) => (
              <Button
                key={id}
                variant={preview === id ? 'primary' : 'secondary'}
                onPress={() => {
                  setSimulation({ scope: planScope, plan: id })
                  setDebugPlanOpen(false)
                  openPlan()
                }}
              >
                {previewPlans[id].title}
              </Button>
            ))}
          </div>
          <Button
            variant="ghost"
            onPress={() => {
              setSimulation(null)
              setDebugPlanOpen(false)
              openPlan()
            }}
          >
            Voltar ao status real
          </Button>
        </QuickModal>
      )}
      <PlanModal
        preview={preview}
        previewDays={previewDays}
        isOpen={planOpen}
        onOpenChange={setPlanOpen}
        status={currentPlanStatus}
        endsAt={trialEndsAt}
        now={planNow}
        clinicName={clinicName}
        access={access}
        api={workspace?.api}
        canPay={canPay}
      />
      <InstallAppModal
        isOpen={installApp !== null}
        debug={installApp === 'debug'}
        onClose={() => setInstallApp(null)}
      />
      <TourFinishModal
        isOpen={finishOpen}
        firstName={firstName}
        trialEndsAt={trialEndsAt}
        access={access}
        api={workspace?.api}
        onInstall={() => {
          setFinishOpen(false)
          setInstallApp('manual')
        }}
        onClose={closeFinish}
      />
      {tourOpen && (
        <ManagerTour
          canManageSettings={canManageSettings}
          sections={sections}
          startAfter={tourResume}
          onStep={showTourStep}
          onClose={closeTour}
          onFinish={finishTour}
        />
      )}
      {message.view && (
        <ManagerMessageModal
          key={message.view}
          view={message.view}
          clinicName={clinicName}
          canManageSettings={canManageSettings}
          demoPublicUrl={messages?.demoPublicUrl}
          getPublicUrl={messages?.getPublicUrl}
          onClose={message.close}
          onTour={() => {
            message.close()
            startTour()
          }}
          onShowcase={() => {
            message.close()
            setSettingsTab('vitrine')
            select('configuracoes')
          }}
        />
      )}
      <Modal.Backdrop
        isOpen={searchOpen && !message.view}
        onOpenChange={changeSearch}
        className="qm-back qm-back-glow"
      >
        <Modal.Container>
          <Modal.Dialog className="manager-dialog qm-glow">
            <Modal.CloseTrigger aria-label="Fechar" />
            <Modal.Header>
              <Modal.Heading>
                {workspace ? `Pesquisar · ${section.label}` : `Buscar em ${section.label}`}
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              {workspace ? (
                <WorkspaceSearch
                  api={workspace.api}
                  query={query}
                  onQueryChange={setQuery}
                  current={{
                    id: section.id,
                    label: section.label,
                    placeholder: section.searchPlaceholder,
                  }}
                  pages={navigation.map(({ id, label, subtitle }) => ({ id, label, subtitle }))}
                  settingsTabs={settingsTabs}
                  go={go}
                />
              ) : (
                <>
                  <SearchField
                    aria-label={`Buscar em ${section.label}`}
                    value={query}
                    onChange={setQuery}
                  >
                    <SearchField.Group>
                      <SearchField.SearchIcon />
                      <SearchField.Input autoFocus placeholder={section.searchPlaceholder} />
                      <SearchField.ClearButton aria-label="Limpar busca" />
                    </SearchField.Group>
                  </SearchField>
                  <p className="manager-search-hint">{section.searchHint}</p>
                  <div className="manager-search-results">
                    {results.length ? (
                      results.map((item) => (
                        <Button
                          variant="ghost"
                          key={item.key}
                          onPress={() => {
                            changeSearch(false)
                            if (item.sectionId) select(item.sectionId)
                            else openNotice(item.title)
                          }}
                        >
                          <span>
                            <strong>{item.title}</strong>
                            <small>{item.detail}</small>
                          </span>
                          <ArrowRight size={16} />
                        </Button>
                      ))
                    ) : (
                      <p role="status">Nenhum resultado encontrado.</p>
                    )}
                  </div>
                </>
              )}
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
      <Modal.Backdrop
        className="qm-back qm-back-glow"
        isOpen={notice !== null}
        onOpenChange={(open) => {
          if (!open) closeNotice()
        }}
      >
        <Modal.Container size="sm">
          <Modal.Dialog className="manager-dialog qm-glow">
            <Modal.CloseTrigger aria-label="Fechar" />
            <Modal.Header>
              <Modal.Heading>{notice}</Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              {notice === 'Minha conta' && profile ? (
                profile
              ) : (
                <p>
                  Esta funcionalidade ainda está em desenvolvimento. Os agendamentos, atividades e
                  indicadores exibidos são exemplos e não representam dados reais da clínica.
                </p>
              )}
            </Modal.Body>
            <Modal.Footer>
              <Button onPress={closeNotice}>Entendi</Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </ManagerAppearanceShell>
  )
  return workspace ? (
    <WorkspaceSignals
      api={workspace.api}
      clinicId={workspace.clinicId}
      canAudit={workspace.canAudit}
      go={go}
      onOpenUpdates={message.openUpdates}
    >
      {shellContent}
    </WorkspaceSignals>
  ) : (
    shellContent
  )
}

/** After opening a page from the search, scrolls to the field it pointed at and makes it glow. */
function highlightAnchor(anchor: string) {
  const wanted = normalize(anchor)
  let tries = 0
  const look = () => {
    const root = document.getElementById('manager-content')
    const candidates = root?.querySelectorAll<HTMLElement>(
      'h2, h3, h4, legend, label, .settings-card-title, [data-search-anchor]',
    )
    const found = [...(candidates ?? [])].find(
      (element) =>
        normalize(element.dataset.searchAnchor ?? element.textContent ?? '').trim() === wanted ||
        normalize(element.textContent ?? '')
          .trim()
          .startsWith(wanted),
    )
    if (!found) {
      if (++tries < 20) window.setTimeout(look, 150)
      return
    }
    const target =
      (found.closest('.lx-field, .settings-card, section, li') as HTMLElement | null) ?? found
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    target.classList.add('ws-flash')
    window.setTimeout(() => target.classList.remove('ws-flash'), 2400)
    const control =
      target.querySelector<HTMLElement>('input:not([type="hidden"]), textarea') ??
      target.querySelector<HTMLElement>('button:not([aria-label*="ajuda" i])')
    control?.focus({ preventScroll: true })
  }
  window.setTimeout(look, 120)
}

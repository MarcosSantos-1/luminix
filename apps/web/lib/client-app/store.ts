'use client'

// Client area state backed by the Luminix API (`/client/*`) and Firebase Authentication.
// The device keeps only conveniences: active space, view preferences and read notices.

import { useSyncExternalStore } from 'react'
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithPopup,
  verifyBeforeUpdateEmail,
  OAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  getRedirectResult,
  linkWithRedirect,
  signInWithPopup,
  signInWithRedirect,
  unlink,
  signOut as firebaseSignOut,
  updatePassword,
  type User,
} from 'firebase/auth'
import {
  normalizeRecord,
  type Answers,
  type ExtraQuestion,
  type Level,
} from '@luminix/contracts/anamnesis'
import { clientAuth } from './firebase'
import type { CancelPreview } from './cancel-note'
import type {
  Account,
  Anamnesis,
  Appointment,
  Availability,
  OpenDays,
  Deposit,
  BookingPolicy,
  Notice,
  OnlinePayment,
  Payment,
  SpaceLink,
  SpaceSummary,
  SpacePackage,
  SpacePackages,
  Gift,
  GiftView,
  OwnPackage,
} from './types'
import type { ClientVoucher } from './voucher'

type ApiAnamnesis = unknown
type Me = {
  profile: {
    name: string | null
    email: string | null
    phone: string | null
    anamnesis: ApiAnamnesis | null
    photo: string | null
    createdAt: string
  } | null
  spaces: {
    slug: string
    shareAnamnesis: boolean
    ownAnamnesis: ApiAnamnesis | null
    ownPhoto: string | null
    requiredLevel: Level
    linkedAt: string
    hidden?: string[]
    validityMonths?: number
    requestedAt?: string | null
    identityRequired?: boolean
    discoveryPending?: boolean
  }[]
}
type ApiAppointment = {
  id: string
  start: { date: string; clock: string }
  startsAt: string
  endsAt: string
  status: 'scheduled' | 'confirmed' | 'completed' | 'canceled' | 'no_show'
  source: Appointment['source']
  priceCents: number | null
  priceType?: Appointment['priceType']
  priceAgreed?: boolean
  atHome?: boolean
  homeAddress?: string | null
  proposedStart?: { date: string; clock: string } | null
  homeFeeCents?: number
  previousStartsAt: string | null
  rescheduledAt: string | null
  updatedAt: string
  createdAt: string
  paymentMethod: Payment['method'] | null
  paid: boolean
  paidCents?: number
  presenceConfirmed?: boolean
  rentalDates?: string[] | null
  canceledBySpace?: boolean
  cancelReason?: string | null
  deposit?: Deposit | null
  onlinePayment?: (Omit<OnlinePayment, 'kind' | 'amountCents'> & Partial<OnlinePayment>) | null
  service: { id: string; name: string; category: string | null }
  package?: { name: string; kind: 'sessions' | 'combo'; workMinutes: number | null } | null
  professional: { id: string; name: string } | null
}
type Prefs = Pick<Account, 'language' | 'notify'> & {
  activeSlug: string | null
  read: string[]
  /** Notices the client deleted (they are derived from data, so the device hides them). */
  hidden?: string[]
}

type VoucherNotice = { id: string; title: string; body: string; at: string }

type State = {
  authReady: boolean
  user: { uid: string; email: string } | null
  me: Me | null
  error: string | null
  summaries: Record<string, SpaceSummary>
  spaceData: Record<
    string,
    {
      policy: BookingPolicy
      appointments: Appointment[]
      voucherNotices?: VoucherNotice[]
      vouchers?: ClientVoucher[]
      blockedServiceIds?: string[]
    }
  >
  prefs: Prefs
  otherIdentity: OtherIdentity | null
}

/** Google/Apple opened an account that answers to another e-mail: she says whether it is hers. */
export type OtherIdentity = {
  provider: 'google.com' | 'apple.com'
  providerEmail: string
  accountEmail: string
  name: string | null
  /** False when this is the account's only way in: unlinking would lock it. */
  canUnlink: boolean
}

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'https://luminix-api.fly.dev').replace(
  /\/$/,
  '',
)
const DEFAULT_PREFS: Prefs = {
  language: 'pt-BR',
  notify: { reminders: true, promotions: true },
  activeSlug: null,
  read: [],
  hidden: [],
}
const INITIAL: State = {
  authReady: false,
  user: null,
  me: null,
  error: null,
  summaries: {},
  spaceData: {},
  prefs: DEFAULT_PREFS,
  otherIdentity: null,
}

let state: State = INITIAL
const listeners = new Set<() => void>()
let started = false
/** While sign-up writes the profile, the auth listener must not write a default one. */
let signingUp = false

function set(change: Partial<State>) {
  state = { ...state, ...change }
  listeners.forEach((listener) => listener())
}

const prefsKey = (email: string) => `luminix.cliente.prefs.${email}`

function readPrefs(email: string): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(prefsKey(email)) ?? 'null') as Partial<Prefs> | null
    return raw ? { ...DEFAULT_PREFS, ...raw } : DEFAULT_PREFS
  } catch {
    return DEFAULT_PREFS
  }
}

function savePrefs(change: Partial<Prefs>) {
  const prefs = { ...state.prefs, ...change }
  set({ prefs })
  try {
    if (state.user) localStorage.setItem(prefsKey(state.user.email), JSON.stringify(prefs))
  } catch {
    // Without storage the preference lasts for this visit only.
  }
}

/** Calls the client API as the signed-in person. Returns the parsed body or throws ApiError. */
class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code)
  }
}

async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const user = clientAuth().currentUser
  if (!user) throw new ApiError(401, 'Authentication required')
  const response = await fetch(`${API_URL}${path}`, {
    method: init?.method ?? 'GET',
    headers: {
      authorization: `Bearer ${await user.getIdToken()}`,
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  })
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'Request failed')
  return data as T
}

const messages: Record<string, string> = {
  'Service unavailable':
    'Este serviço está sem disponibilidade nessa data. Consulte os dias de locação.',
  'Home only':
    'Este espaço atende só a domicílio. Escolha um serviço feito em casa e informe o seu endereço.',
  'Home service unavailable':
    'O atendimento em casa não está disponível nesse dia. Escolha outro ou marque no espaço.',
  'Slot taken': 'Esse horário acabou de ser ocupado. Escolha outro.',
  'Booking paused':
    'O agendamento online deste espaço está pausado no momento. Fale direto com o espaço para marcar.',
  'Cancellation closed': 'O prazo para cancelar pelo app já passou. Fale com o espaço.',
  'Rescheduling closed': 'O prazo para remarcar pelo app já passou. Fale com o espaço.',
  'Too many requests': 'Muitas tentativas seguidas. Aguarde um minuto.',
  'Recent sign-in required': 'Confirme sua identidade de novo e tente outra vez.',
  'Account deletion incomplete':
    'Seus dados foram apagados, mas o acesso ainda não. Tente excluir de novo.',
  'Account deletion unavailable': 'A exclusão está indisponível agora. Tente mais tarde.',
  'Space not linked': 'Este espaço não está mais na sua conta.',
  'Record required': 'Complete a ficha que este espaço pede antes de agendar.',
  'Record expired': 'Sua ficha venceu. Confirme seus dados para agendar de novo.',
  'Payment unavailable': 'Este espaço recebe o pagamento no dia do atendimento.',
  'Pay after approval': 'Atendimento em casa é pago só depois que o espaço aprovar.',
  'Proposal closed': 'Essa sugestão de horário não vale mais. Abra a agenda de novo.',
  'Pix unavailable': 'Este espaço ainda não recebe Pix pelo app. Escolha cartão ou pague no local.',
  'Pay at the clinic':
    'Para horários tão próximos, o pagamento é feito no espaço. Escolha "pagar no local".',
  'Payment closed': 'O prazo para pagar este horário acabou. Agende de novo.',
  'Contact the space': 'Este horário já foi pago pelo app. Para cancelar, fale com o espaço.',
  'Deposit unavailable': 'O prazo do sinal acabou. Agende de novo ou fale com o espaço.',
  'Package payment unavailable':
    'Este espaço não recebe pacotes dessa forma. Escolha outra forma de pagamento.',
  'Package unavailable': 'Este pacote não está mais disponível. Fale com o espaço.',
  'Appointment closed': 'Este horário já passou ou foi encerrado.',
  'Service audience mismatch': 'Este espaço não realiza este serviço para o seu sexo biológico.',
  'Client sex required':
    'Para agendar este serviço, informe seu sexo biológico na sua ficha (Perfil → Ficha).',
  'Voucher unavailable':
    'Esse voucher não vale para este horário. Desmarque o voucher ou escolha outro dia.',
  'Deposit required': 'Este serviço pede um sinal para reservar o horário. Escolha como pagar.',
  'Gift unavailable': 'Este presente não está mais disponível.',
  'Own gift': 'Este presente é seu. Envie o link para quem vai ganhar ou fique com ele.',
  'Too many open gifts': 'Você tem presentes esperando pagamento. Conclua ou aguarde uma hora.',
  'Gift not found': 'Este link de presente não existe ou foi trocado por um novo.',
  'Invite unavailable': 'Este convite não está mais disponível. Peça um novo ao espaço.',
  'Already client':
    'Você já é cliente deste espaço com outra ficha. Avise o espaço para juntar os cadastros.',
}

function friendly(error: unknown) {
  if (error instanceof ApiError)
    return messages[error.code] ?? 'Não foi possível concluir. Tente de novo.'
  return 'Sem conexão com o Luminix. Verifique a internet e tente de novo.'
}

function firebaseMessage(error: unknown) {
  const code = (error as { code?: string })?.code ?? ''
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(code))
    return 'E-mail ou senha incorretos.'
  if (code.includes('email-already-in-use'))
    return 'Já existe uma conta com este e-mail. Entre com ela.'
  if (code.includes('weak-password'))
    return 'Escolha uma senha mais forte (pelo menos 8 caracteres).'
  if (code.includes('too-many-requests')) return 'Muitas tentativas. Aguarde alguns minutos.'
  if (code.includes('network')) return 'Sem conexão. Verifique a internet.'
  if (code.includes('account-exists-with-different-credential'))
    return 'Este e-mail já tem conta no Luminix. Entre com o mesmo jeito que você usou antes.'
  if (code.includes('unauthorized-domain'))
    return 'Entrar com Google ou Apple não funciona neste endereço. Use o e-mail.'
  if (code.includes('operation-not-allowed'))
    return 'Esta forma de entrar ainda está sendo ativada. Use outra por enquanto.'
  return 'Não foi possível entrar agora. Tente de novo.'
}

async function fetchSummary(slug: string): Promise<SpaceSummary | null> {
  try {
    const response = await fetch(`/api/espacos/${encodeURIComponent(slug)}`)
    if (!response.ok) return null
    return ((await response.json()) as { summary: SpaceSummary }).summary
  } catch {
    return null
  }
}

function toAnamnesis(record: ApiAnamnesis | null, photo: string | null): Anamnesis | null {
  return normalizeRecord(record, photo)
}

const statusMap: Record<ApiAppointment['status'], Appointment['status']> = {
  scheduled: 'requested',
  confirmed: 'confirmed',
  completed: 'done',
  canceled: 'cancelled',
  no_show: 'cancelled',
}

function toLocal(iso: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

function toAppointment(row: ApiAppointment): Appointment {
  return {
    id: row.id,
    rentalDates: row.rentalDates,
    canceledBySpace: row.canceledBySpace === true,
    cancelReason: row.cancelReason ?? null,
    serviceId: row.service.id,
    // A combo visit is the combo, not its first service.
    serviceName: row.package?.kind === 'combo' ? row.package.name : row.service.name,
    packageName: row.package?.name ?? null,
    category: row.service.category ?? '',
    start: `${row.start.date}T${row.start.clock}`,
    durationMinutes: Math.round(
      (new Date(row.endsAt).getTime() - new Date(row.startsAt).getTime()) / 60_000,
    ),
    // A combo that pauses at lunch: it ends later than its work time.
    endsAt:
      row.package?.workMinutes &&
      row.package.workMinutes <
        Math.round((new Date(row.endsAt).getTime() - new Date(row.startsAt).getTime()) / 60_000)
        ? toLocal(row.endsAt).slice(11, 16)
        : null,
    priceCents: row.priceCents ?? 0,
    priceType: row.priceType,
    priceAgreed: row.priceAgreed,
    atHome: row.atHome,
    homeAddress: row.homeAddress,
    proposedStart: row.proposedStart
      ? `${row.proposedStart.date}T${row.proposedStart.clock}`
      : null,
    homeFeeCents: row.homeFeeCents,
    status: statusMap[row.status],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    source: row.source,
    professionalId: row.professional?.id ?? null,
    professionalName: row.professional?.name ?? null,
    previousStart: row.previousStartsAt ? toLocal(row.previousStartsAt) : null,
    rescheduledAt: row.rescheduledAt,
    paymentMethod: row.paymentMethod,
    paid: row.paid,
    paidCents: row.paidCents ?? 0,
    // Older API answers lack it: the client's own bookings are confirmed by her.
    presenceConfirmed: row.presenceConfirmed ?? row.source === 'client',
    deposit: row.deposit ?? null,
    onlinePayment: row.onlinePayment
      ? {
          ...row.onlinePayment,
          kind: row.onlinePayment.kind ?? 'full',
          amountCents: row.onlinePayment.amountCents ?? null,
        }
      : null,
  }
}

/** Payments: Pix/card in the app count once Stripe confirms them (ADR-040); at the space, when
 * the clinic records them. */
function paymentsOf(appointments: Appointment[]): Payment[] {
  return appointments
    .filter((item) => item.priceCents > 0)
    .flatMap((item): Payment[] => {
      const method = item.paymentMethod ?? 'local'
      const online = item.onlinePayment?.status
      if (online === 'expired' || online === 'refunded') return []
      if (item.status === 'cancelled' && !item.paid) return []
      // Deposit paid in the app (ADR-042): the deposit, then the rest owed at the space.
      if (online === 'paid' && item.onlinePayment?.kind === 'deposit') {
        const deposit = item.onlinePayment.amountCents ?? item.deposit?.cents ?? 0
        return [
          {
            id: `deposit-${item.id}`,
            appointmentId: item.id,
            label: `Sinal · ${item.serviceName}`,
            amountCents: deposit,
            method,
            status: 'paid',
            at: item.createdAt,
            receipt: true,
          },
          ...(item.priceCents > deposit
            ? [
                {
                  id: `rest-${item.id}`,
                  appointmentId: item.id,
                  label: `Restante · ${item.serviceName}`,
                  amountCents: item.priceCents - deposit,
                  method: 'local' as const,
                  status: item.paid ? ('paid' as const) : ('pending' as const),
                  at: item.createdAt,
                },
              ]
            : []),
        ]
      }
      return [
        {
          id: `pay-${item.id}`,
          appointmentId: item.id,
          label:
            item.priceType === 'from' && !item.priceAgreed
              ? `${item.serviceName} (a partir de)`
              : item.serviceName,
          amountCents: item.priceCents,
          method,
          status: item.paid || online === 'paid' ? 'paid' : 'pending',
          at: item.createdAt,
          receipt: online === 'paid',
        },
      ]
    })
}

const short = (start: string) =>
  `${start.slice(8, 10)}/${start.slice(5, 7)} às ${start.slice(11, 16)}`

/** Notices derived from what the space did with the client's appointments. */
function noticesOf(link: { summary: SpaceSummary; linkedAt: string }, appointments: Appointment[]) {
  const now = Date.now()
  const list: Omit<Notice, 'read'>[] = [
    {
      id: `welcome-${link.summary.slug}`,
      kind: 'space',
      title: `Você entrou em ${link.summary.name}`,
      body: 'Conheça os serviços e marque seu horário quando quiser.',
      at: link.linkedAt,
      href: '/cliente/servicos',
    },
  ]
  for (const item of appointments) {
    const when = new Date(`${item.start}:00-03:00`).getTime()
    if (item.status === 'cancelled') {
      if (now - new Date(item.updatedAt).getTime() < 30 * 86_400_000)
        list.push({
          id: `cancel-${item.id}`,
          kind: 'booking',
          title: item.canceledBySpace ? 'O espaço cancelou seu horário' : 'Horário cancelado',
          body: item.canceledBySpace
            ? `${item.serviceName} de ${short(item.start)} foi cancelado pelo espaço.${item.cancelReason ? ` ${item.cancelReason}` : ''} Escolha um novo horário quando puder.`
            : `${item.serviceName} de ${short(item.start)} foi cancelado.`,
          at: item.updatedAt,
          href: '/cliente/agenda',
        })
      continue
    }
    if (item.rescheduledAt)
      list.push({
        id: `moved-${item.id}-${item.rescheduledAt}`,
        kind: 'booking',
        title: 'Horário remarcado',
        body: `${item.serviceName}: novo horário ${short(item.start)}.`,
        at: item.rescheduledAt,
        href: '/cliente/agenda',
      })
    if (when < now) continue
    list.push({
      id: `${item.status}-${item.id}`,
      kind: 'booking',
      title:
        item.source !== 'client'
          ? 'O espaço marcou um horário para você'
          : item.status === 'confirmed'
            ? 'Horário confirmado'
            : 'Pedido enviado ao espaço',
      body: `${item.serviceName} em ${short(item.start)}${item.professionalName ? ` com ${item.professionalName}` : ''}.`,
      at: item.status === 'confirmed' ? item.updatedAt : item.createdAt,
      href: '/cliente/agenda',
    })
    if (when - now < 48 * 3_600_000)
      list.push({
        id: `reminder-${item.id}-${item.start}`,
        kind: 'booking',
        title: 'Lembrete de horário',
        body: `${item.serviceName} ${when - now < 24 * 3_600_000 ? 'hoje ou amanhã' : 'em breve'}, ${short(item.start)}.`,
        at: new Date(
          Math.max(when - 48 * 3_600_000, new Date(item.createdAt).getTime()),
        ).toISOString(),
        href: '/cliente/agenda',
      })
  }
  return list.sort((a, b) => b.at.localeCompare(a.at))
}

let cachedAccount: { key: unknown[]; value: Account | null } | null = null

/** Builds the screen model; memoized so React sees a stable object between changes. */
function accountOf(current: State): Account | null {
  const key = [current.user, current.me, current.summaries, current.spaceData, current.prefs]
  if (cachedAccount && cachedAccount.key.every((value, index) => value === key[index]))
    return cachedAccount.value
  let value: Account | null = null
  if (current.user && current.me?.profile) {
    const profile = current.me.profile
    const read = new Set(current.prefs.read)
    const hidden = new Set(current.prefs.hidden ?? [])
    const spaces: Record<string, SpaceLink> = {}
    for (const link of current.me.spaces) {
      const summary = current.summaries[link.slug]
      if (!summary) continue
      const data = current.spaceData[link.slug]
      const appointments = data?.appointments ?? []
      spaces[link.slug] = {
        summary,
        linkedAt: link.linkedAt,
        shareAnamnesis: link.shareAnamnesis,
        anamnesis: toAnamnesis(link.ownAnamnesis, link.ownPhoto),
        requiredLevel: link.requiredLevel ?? 1,
        rules: {
          hidden: link.hidden ?? [],
          validityMonths: link.validityMonths,
          requestedAt: link.requestedAt,
          identityRequired: link.identityRequired === true,
        },
        discoveryPending: link.discoveryPending === true,
        loaded: Boolean(data),
        policy: data?.policy ?? null,
        appointments,
        vouchers: data?.vouchers ?? [],
        blockedServiceIds: data?.blockedServiceIds ?? [],
        payments: paymentsOf(appointments),
        notices: [
          ...noticesOf({ summary, linkedAt: link.linkedAt }, appointments),
          ...(data?.voucherNotices ?? []).map((item) => ({ ...item, kind: 'promo' as const })),
        ]
          .filter((item) => !hidden.has(item.id))
          .sort((a, b) => b.at.localeCompare(a.at))
          .map((item) => ({ ...item, read: read.has(item.id) })),
      }
    }
    // A new device has no preference yet: the oldest linked space opens.
    const activeSlug =
      current.prefs.activeSlug && spaces[current.prefs.activeSlug]
        ? current.prefs.activeSlug
        : (current.me.spaces.find((item) => spaces[item.slug])?.slug ?? null)
    value = {
      email: profile.email ?? current.user.email,
      name: profile.name ?? '',
      phone: profile.phone ?? '',
      createdAt: profile.createdAt,
      language: current.prefs.language,
      notify: current.prefs.notify,
      anamnesis: toAnamnesis(profile.anamnesis, profile.photo),
      activeSlug,
      spaces,
    }
  }
  cachedAccount = { key, value }
  return value
}

async function refreshMe() {
  const me = await api<Me>('/client/me')
  const missing = me.spaces.map((item) => item.slug).filter((slug) => !state.summaries[slug])
  const found = await Promise.all(missing.map(fetchSummary))
  const summaries = { ...state.summaries }
  found.forEach((summary, index) => {
    if (summary) summaries[missing[index]] = summary
  })
  set({ me, summaries, error: null })
  const active = me.spaces.some((item) => item.slug === state.prefs.activeSlug)
    ? state.prefs.activeSlug
    : me.spaces[0]?.slug
  if (active) await refreshSpace(active)
}

export async function refreshSpace(slug: string) {
  try {
    const data = await api<{
      policy: BookingPolicy
      appointments: ApiAppointment[]
      voucherNotices?: VoucherNotice[]
      vouchers?: ClientVoucher[]
      blockedServiceIds?: string[]
    }>(`/client/spaces/${encodeURIComponent(slug)}/appointments`)
    set({
      spaceData: {
        ...state.spaceData,
        [slug]: {
          policy: data.policy,
          appointments: data.appointments.map(toAppointment),
          voucherNotices: data.voucherNotices,
          vouchers: data.vouchers,
          blockedServiceIds: data.blockedServiceIds,
        },
      },
    })
  } catch {
    // Keeps what was shown; the next action or visit tries again.
  }
}

async function onUser(user: User | null) {
  if (!user) {
    cachedAccount = null
    set({
      authReady: true,
      user: null,
      me: null,
      spaceData: {},
      prefs: DEFAULT_PREFS,
      otherIdentity: null,
    })
    return
  }
  const email = user.email ?? ''
  // Before anything is read or written: the account may belong to someone else (an Apple ID
  // linked to a space's management login, for instance).
  const other = await otherIdentityOf(user)
  if (other) {
    set({ authReady: true, user: null, me: null, spaceData: {}, otherIdentity: other })
    return
  }
  set({ otherIdentity: null })
  set({ user: { uid: user.uid, email }, prefs: readPrefs(email) })
  try {
    await refreshMe()
    // A Luminix account without a client profile yet (e.g. staff): start one from the login.
    if (!state.me?.profile && !signingUp) {
      await api('/client/me', {
        method: 'PUT',
        body: { name: user.displayName || email.split('@')[0] || 'Cliente', email },
      })
      await refreshMe()
    }
  } catch (error) {
    set({ error: friendly(error) })
  }
  set({ authReady: true })
}

const ownKey = (uid: string, provider: string) => `luminix.cliente.conta.${uid}.${provider}`

async function otherIdentityOf(user: User): Promise<OtherIdentity | null> {
  try {
    const provider = (await user.getIdTokenResult()).signInProvider
    if (provider !== 'google.com' && provider !== 'apple.com') return null
    const used = user.providerData.find((item) => item.providerId === provider)?.email
    if (!used || !user.email || used.toLowerCase() === user.email.toLowerCase()) return null
    if (localStorage.getItem(ownKey(user.uid, provider))) return null
    return {
      provider,
      providerEmail: used,
      accountEmail: user.email,
      name: user.displayName,
      canUnlink: user.providerData.length > 1,
    }
  } catch {
    return null
  }
}

/** "Yes, this account is mine": remembered on this device. */
export async function keepThisAccount() {
  const user = clientAuth().currentUser
  const other = state.otherIdentity
  if (!user || !other) return
  try {
    localStorage.setItem(ownKey(user.uid, other.provider), '1')
  } catch {
    return
  }
  set({ authReady: false, otherIdentity: null })
  await onUser(user)
}

/** Takes this Google/Apple off that account, so the next sign-in with it creates her own. */
export async function unlinkOtherAccount(): Promise<string | null> {
  const user = clientAuth().currentUser
  const other = state.otherIdentity
  if (!user || !other?.canUnlink) return 'Sessão encerrada. Entre de novo.'
  try {
    await unlink(user, other.provider)
    await firebaseSignOut(clientAuth())
    return null
  } catch (error) {
    return firebaseMessage(error)
  }
}

export function useOtherIdentity() {
  return useSyncExternalStore(
    subscribe,
    () => state.otherIdentity,
    () => null,
  )
}

function start() {
  if (started || typeof window === 'undefined') return
  started = true
  try {
    onAuthStateChanged(clientAuth(), (user) => void onUser(user))
  } catch {
    set({ authReady: true, error: 'Login indisponível neste ambiente.' })
  }
}

function subscribe(listener: () => void) {
  start()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useClient() {
  const current = useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL,
  )
  const ready =
    current.authReady && (!current.user || Boolean(current.me) || Boolean(current.error))
  const account = accountOf(current)
  const space = account?.activeSlug ? (account.spaces[account.activeSlug] ?? null) : null
  /** The record the active space reads: the account one when shared, else its own. */
  const anamnesis = !account
    ? null
    : space && !space.shareAnamnesis
      ? space.anamnesis
      : account.anamnesis
  return { ready, account, space, anamnesis, error: current.error }
}

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)

export async function signUp(input: {
  name: string
  email: string
  phone: string
  password: string
}): Promise<string | null> {
  const email = input.email.trim().toLowerCase()
  if (input.name.trim().length < 2) return 'Informe seu nome.'
  if (!isEmail(email)) return 'Informe um e-mail válido.'
  if (input.password.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.'
  const digits = input.phone.replace(/\D/g, '')
  if (digits && digits.length < 10) return 'Confira o celular com DDD.'
  signingUp = true
  try {
    await createUserWithEmailAndPassword(clientAuth(), email, input.password)
  } catch (error) {
    signingUp = false
    return firebaseMessage(error)
  }
  try {
    await api('/client/me', {
      method: 'PUT',
      body: { name: input.name.trim(), email, ...(digits ? { phone: digits } : {}) },
    })
    await refreshMe()
    return null
  } catch (error) {
    return friendly(error)
  } finally {
    signingUp = false
  }
}

export async function signIn(emailInput: string, password: string): Promise<string | null> {
  try {
    await signInWithEmailAndPassword(clientAuth(), emailInput.trim().toLowerCase(), password)
    return null
  } catch (error) {
    return firebaseMessage(error)
  }
}

/**
 * Installed on the home screen, phones and narrow embedded browsers: Google/Apple open in the
 * same window and come back. A popup there often never reports back (stuck "Abrindo o Google…").
 */
function installedApp() {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    /iphone|ipad|ipod|android/i.test(navigator.userAgent) ||
    window.matchMedia?.('(pointer: coarse)').matches ||
    window.innerWidth < 768
  )
}

/**
 * Google or Apple. The first time, the client profile is created from the account's name and
 * e-mail (see `onUser`); the anamnesis comes next, as with e-mail sign-up.
 */
export async function signInWith(kind: 'google' | 'apple'): Promise<string | null> {
  const provider = kind === 'google' ? new GoogleAuthProvider() : new OAuthProvider('apple.com')
  if (provider instanceof OAuthProvider) {
    provider.addScope('email')
    provider.addScope('name')
    provider.setCustomParameters({ locale: 'pt_BR' })
  } else provider.setCustomParameters({ prompt: 'select_account' })
  try {
    // Installed on the iPhone's home screen the popup never reports back (the button would stay
    // "Abrindo o Google…" forever): the same window goes to Google/Apple and comes back instead.
    if (installedApp()) {
      await signInWithRedirect(clientAuth(), provider)
      return null
    }
    await signInWithPopup(clientAuth(), provider)
    return null
  } catch (error) {
    const code = (error as { code?: string })?.code ?? ''
    // Closing the window is not an error.
    if (/popup-closed-by-user|cancelled-popup-request|user-cancelled/.test(code)) return null
    // Some phones block the window: the same page then goes to Google/Apple and comes back.
    if (code.includes('popup-blocked')) {
      try {
        await signInWithRedirect(clientAuth(), provider)
        return null
      } catch (fallback) {
        return firebaseMessage(fallback)
      }
    }
    return firebaseMessage(error)
  }
}

/** Back from Google/Apple (redirect flow): a failed return is shown instead of silently ignored. */
export async function finishRedirectSignIn(): Promise<string | null> {
  try {
    await getRedirectResult(clientAuth())
    return null
  } catch (error) {
    return firebaseMessage(error)
  }
}

export async function resetPassword(emailInput: string): Promise<string | null> {
  const email = emailInput.trim().toLowerCase()
  if (!isEmail(email)) return 'Digite seu e-mail para receber o link.'
  // Luminix's own e-mail (logo, sender, our page); Firebase's generic one only as fallback.
  const response = await fetch(`${API_URL}/client/password-reset`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, area: 'cliente' }),
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null)
  if (response?.status === 429) return 'Muitas tentativas. Aguarde um minuto.'
  if (response?.ok) return null
  try {
    await sendPasswordResetEmail(clientAuth(), email)
  } catch (error) {
    const code = (error as { code?: string })?.code ?? ''
    // Never reveal whether an e-mail has an account.
    if (!code.includes('user-not-found')) return firebaseMessage(error)
  }
  return null
}

export function signOut() {
  void firebaseSignOut(clientAuth())
}

export const loginEmail = () => clientAuth().currentUser?.email ?? ''
export const hasGoogle = () =>
  (clientAuth().currentUser?.providerData ?? []).some((item) => item.providerId === 'google.com')

const recentLogin = 'Por segurança, saia da conta, entre de novo e repita.'

export async function connectGoogle(): Promise<string | null> {
  const user = clientAuth().currentUser
  if (!user) return 'Sessão encerrada. Entre de novo.'
  try {
    if (installedApp()) {
      await linkWithRedirect(user, new GoogleAuthProvider())
      return null
    }
    await linkWithPopup(user, new GoogleAuthProvider())
    return null
  } catch (error) {
    const code = (error as { code?: string })?.code ?? ''
    if (/popup-closed-by-user|cancelled-popup-request|user-cancelled/.test(code)) return null
    if (code.includes('requires-recent-login')) return recentLogin
    if (code.includes('credential-already-in-use'))
      return 'Essa conta Google já é usada em outro cadastro.'
    return firebaseMessage(error)
  }
}

/** The change happens only after the link sent to the new address is opened. */
export async function changeLoginEmail(email: string): Promise<string | null> {
  const user = clientAuth().currentUser
  const next = email.trim().toLowerCase()
  if (!user) return 'Sessão encerrada. Entre de novo.'
  if (!isEmail(next)) return 'Digite um e-mail válido.'
  try {
    await verifyBeforeUpdateEmail(user, next)
    return null
  } catch (error) {
    const code = (error as { code?: string })?.code ?? ''
    if (code.includes('requires-recent-login')) return recentLogin
    return firebaseMessage(error)
  }
}

/** Signed in with Google or Apple: the name came from there and was never confirmed. */
export function signedInWithSocial() {
  const providers = clientAuth().currentUser?.providerData ?? []
  return providers.length > 0 && providers.every((item) => item.providerId !== 'password')
}

export async function updateAccount(
  patch: Partial<Pick<Account, 'name' | 'phone' | 'email' | 'language' | 'notify'>>,
): Promise<string | null> {
  if (patch.language || patch.notify)
    savePrefs({
      ...(patch.language ? { language: patch.language } : {}),
      ...(patch.notify ? { notify: patch.notify } : {}),
    })
  if (patch.name === undefined && patch.phone === undefined && patch.email === undefined)
    return null
  if (patch.email?.trim() && !isEmail(patch.email.trim()))
    return 'Confira o e-mail ou deixe em branco.'
  const profile = state.me?.profile
  const digits = (patch.phone ?? profile?.phone ?? '').replace(/\D/g, '')
  try {
    await api('/client/me', {
      method: 'PUT',
      body: {
        name: (patch.name ?? profile?.name ?? '').trim(),
        email: (patch.email ?? profile?.email ?? state.user?.email ?? '').trim().toLowerCase(),
        ...(digits ? { phone: digits } : {}),
      },
    })
    await refreshMe()
    return null
  } catch (error) {
    return error instanceof ApiError && error.code === 'Invalid phone'
      ? 'Confira o celular com DDD.'
      : friendly(error)
  }
}

export async function changePassword(current: string, next: string): Promise<string | null> {
  const user = clientAuth().currentUser
  if (!user?.email) return 'Sessão encerrada. Entre de novo.'
  if (next.length < 8) return 'A nova senha precisa ter pelo menos 8 caracteres.'
  try {
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current))
  } catch {
    return 'Senha atual incorreta.'
  }
  try {
    await updatePassword(user, next)
    return null
  } catch (error) {
    return firebaseMessage(error)
  }
}

/** What deleting the account would do (GET /client/me/deletion). */
export type DeletionPreview = {
  appointments: {
    space: string
    service: string
    startsAt: string
    paidCents: number | null
    refundCents: number | null
    manualDepositCents: number | null
  }[]
  packages: { space: string; name: string }[]
  /** Spaces this person manages: that access stays. */
  staffSpaces: string[]
}

export async function loadDeletionPreview() {
  try {
    return await api<DeletionPreview>('/client/me/deletion')
  } catch {
    return null
  }
}

/** How the signed-in person proves it is them before deleting the account. */
export function confirmationMethod(): 'password' | 'google' | 'apple' {
  const providers = clientAuth().currentUser?.providerData.map((item) => item.providerId) ?? []
  if (providers.includes('password')) return 'password'
  return providers.includes('apple.com') ? 'apple' : 'google'
}

/** Returns an error, '' when the person closed the provider's window, or null once deleted. */
export async function deleteAccount(password: string): Promise<string | null> {
  const user = clientAuth().currentUser
  if (!user) return 'Sessão encerrada. Entre de novo.'
  const method = confirmationMethod()
  try {
    if (method === 'password')
      await reauthenticateWithCredential(
        user,
        EmailAuthProvider.credential(user.email ?? '', password),
      )
    else
      await reauthenticateWithPopup(
        user,
        method === 'google' ? new GoogleAuthProvider() : new OAuthProvider('apple.com'),
      )
  } catch (error) {
    const code = (error as { code?: string })?.code ?? ''
    if (/popup-closed-by-user|cancelled-popup-request|user-cancelled/.test(code)) return ''
    if (code.includes('user-mismatch')) return 'Use a mesma conta com que você entrou.'
    if (code.includes('popup-blocked'))
      return 'O navegador bloqueou a janela. Libere pop-ups para este site e tente de novo.'
    return method === 'password' ? 'Senha incorreta.' : firebaseMessage(error)
  }
  try {
    // The new token carries the time of the confirmation above.
    await user.getIdToken(true)
    await api('/client/me', { method: 'DELETE', body: { confirm: true } })
  } catch (error) {
    return friendly(error)
  }
  try {
    localStorage.removeItem(prefsKey(state.user?.email ?? ''))
    sessionStorage.clear()
  } catch {
    // Only conveniences live there.
  }
  return null
}

const WHATSAPP_CONSENT_KEY = 'luminix:whatsapp-consent'

/** The "receber avisos pelo WhatsApp" box on the sign-up screen; it travels with the first link. */
export function setWhatsappConsent(value: boolean) {
  try {
    localStorage.setItem(WHATSAPP_CONSENT_KEY, value ? '1' : '0')
  } catch {
    // Without storage the box is simply not remembered.
  }
}

function whatsappConsent() {
  try {
    return localStorage.getItem(WHATSAPP_CONSENT_KEY) === '1'
  } catch {
    return false
  }
}

/** Links (or reopens) a space on the server and makes it the active one. */
export async function linkSpace(summary: SpaceSummary, shareAnamnesis: boolean) {
  try {
    await api('/client/spaces', {
      method: 'POST',
      body: { slug: summary.slug, shareAnamnesis, whatsappConsent: whatsappConsent() },
    })
    set({ summaries: { ...state.summaries, [summary.slug]: summary } })
    savePrefs({ activeSlug: summary.slug })
    await refreshMe()
    return null
  } catch (error) {
    return friendly(error)
  }
}

export function setActiveSpace(slug: string) {
  savePrefs({ activeSlug: slug })
  if (!state.spaceData[slug]) void refreshSpace(slug)
}

export async function unlinkSpace(slug: string) {
  try {
    await api(`/client/spaces/${encodeURIComponent(slug)}`, { method: 'DELETE' })
    if (state.prefs.activeSlug === slug) savePrefs({ activeSlug: null })
    await refreshMe()
    return null
  } catch (error) {
    return friendly(error)
  }
}

export type SpaceAnamnesis = { level: number; extra: ExtraQuestion[]; hidden?: string[] }

/** Sex, birth date and CPF already on record (the CPF only as "there is one"). */
export async function loadKnownIdentity(slug: string | null) {
  try {
    return await api<{ sex?: string; birthDate?: string; cpf: boolean }>(
      `/client/me/identity${slug ? `?space=${encodeURIComponent(slug)}` : ''}`,
    )
  } catch {
    // The server keeps the recorded values anyway; the screen just asks.
    return {}
  }
}

/** Whose visit a confirmation link is, for the signed-in person. Null when it cannot be told. */
export async function visitOwnership(token: string) {
  try {
    return (
      await api<{ ownership: 'mine' | 'available' | 'other' }>(
        `/client/appointment-links/${token}/ownership`,
      )
    ).ownership
  } catch {
    return null
  }
}

/** Takes the visit of a confirmation link into this account, to change it here. */
export async function claimVisit(token: string) {
  try {
    const claim = await api<{ slug: string; appointmentId: string }>(
      `/client/appointment-links/${token}/claim`,
      { method: 'POST', body: {} },
    )
    await refreshMe()
    setActiveSpace(claim.slug)
    return { appointmentId: claim.appointmentId }
  } catch (error) {
    return { error: friendly(error) }
  }
}

/** Extra questions and steps turned off by the space. */
export async function loadSpaceAnamnesis(slug: string) {
  try {
    return await api<SpaceAnamnesis>(
      `/client/spaces/${encodeURIComponent(slug)}/anamnesis-settings`,
    )
  } catch {
    return null
  }
}

export type Cards = {
  /** False when the space does not take payments in the app. */
  available: boolean
  cards: { id: string; brand: string; last4: string; expMonth: number; expYear: number }[]
}
const cardsPath = (slug: string) => `/client/spaces/${encodeURIComponent(slug)}/cards`

export async function loadCards(slug: string) {
  try {
    return await api<Cards>(cardsPath(slug))
  } catch {
    return null
  }
}

/** Opens Stripe's page that saves a card without charging. */
export async function addCard(slug: string) {
  try {
    const { url } = await api<{ url: string }>(cardsPath(slug), { method: 'POST' })
    window.location.assign(url)
    return null
  } catch (error) {
    return friendly(error)
  }
}

export async function removeCard(slug: string, id: string) {
  try {
    await api(`${cardsPath(slug)}/${encodeURIComponent(id)}`, { method: 'DELETE' })
    return null
  } catch (error) {
    return friendly(error)
  }
}

export async function saveDiscovery(slug: string, source: string) {
  try {
    await api(`/client/spaces/${encodeURIComponent(slug)}/discovery`, {
      method: 'POST',
      body: { source },
    })
    await refreshMe()
    return null
  } catch (error) {
    return friendly(error)
  }
}

/**
 * `slug` null saves the account record; a slug saves that space's own record. `space` is the one
 * that asked, whose rules apply to the account record.
 */
export async function saveAnamnesis(
  slug: string | null,
  record: { level: Level; answers: Answers; photo: string; document?: string },
  space?: string | null,
) {
  try {
    await api(
      slug ? `/client/spaces/${encodeURIComponent(slug)}/anamnesis` : '/client/me/anamnesis',
      {
        method: 'PUT',
        body: { ...record, consent: true, ...(!slug && space ? { space } : {}) },
      },
    )
    await refreshMe()
    return null
  } catch (error) {
    return friendly(error)
  }
}

export async function loadAvailability(
  slug: string,
  serviceId: string,
  date: string,
  ignore?: string,
  /** A combo visit lasts what the package says (ADR-044). */
  packageId?: string,
  /** Home visit: only the days the space goes out. */
  atHome?: boolean,
): Promise<Availability | null> {
  try {
    const query = new URLSearchParams({
      serviceId,
      date,
      ...(ignore ? { ignore } : {}),
      ...(packageId ? { packageId } : {}),
      ...(atHome ? { home: '1' } : {}),
    })
    return await api<Availability>(
      `/client/spaces/${encodeURIComponent(slug)}/availability?${query}`,
    )
  } catch {
    return null
  }
}

export async function loadOpenDays(slug: string, serviceId: string): Promise<OpenDays | null> {
  try {
    return await api<OpenDays>(
      `/client/spaces/${encodeURIComponent(slug)}/open-days?${new URLSearchParams({ serviceId })}`,
    )
  } catch {
    return null
  }
}

export type AddressMatch = { label: string; lat: number; lng: number }

/** Address search for a home visit (Google, through the API). Null when it is unavailable. */
export async function searchAddress(query: string): Promise<AddressMatch[] | null> {
  try {
    const result = await api<{ results: AddressMatch[] }>(
      `/client/address-search?q=${encodeURIComponent(query)}`,
    )
    return result.results
  } catch {
    return null
  }
}

export async function book(
  slug: string,
  input: { serviceId: string; professionalId: string | null; start: string },
  method: Payment['method'],
  /** In the app: the whole visit or only the deposit (ADR-042). */
  payAmount: 'full' | 'deposit' = 'full',
  /** First session of this package (ADR-044). */
  packageId: string | null = null,
  /** Home visit: where to go. */
  homeAddress: string | null = null,
  /** The point picked in the address search (0098). */
  homePoint: { lat: number; lng: number } | null = null,
  /** A package she already has: the visit uses one of its sessions (0106). */
  ownedPackageId: string | null = null,
  /** Her voucher, discounted from this booking. */
  voucherId: string | null = null,
): Promise<{
  error: string | null
  status?: 'confirmed' | 'scheduled'
  id?: string
  deposit?: Deposit | null
  /** Stripe page to pay now (Pix or card in the app). */
  paymentUrl?: string | null
}> {
  try {
    const result = await api<{
      id: string
      status: 'confirmed' | 'scheduled'
      deposit?: Deposit | null
      payment?: { url: string } | null
    }>(`/client/spaces/${encodeURIComponent(slug)}/appointments`, {
      method: 'POST',
      body: {
        serviceId: input.serviceId,
        ...(input.professionalId ? { professionalId: input.professionalId } : {}),
        localStartsAt: input.start,
        paymentMethod: method,
        ...(voucherId ? { voucherId } : {}),
        ...(homeAddress ? { homeAddress } : {}),
        ...(homeAddress && homePoint ? { homeLat: homePoint.lat, homeLng: homePoint.lng } : {}),
        // This app shows the space's Pix code when the service asks for a deposit.
        ...(ownedPackageId
          ? { ownedPackageId }
          : packageId
            ? { packageId }
            : method === 'local'
              ? { deposit: 'pix' }
              : { payAmount }),
      },
    })
    await refreshSpace(slug)
    return {
      error: null,
      status: result.status,
      id: result.id,
      deposit: result.deposit ?? null,
      paymentUrl: result.payment?.url ?? null,
    }
  } catch (error) {
    return { error: friendly(error) }
  }
}

export async function reschedule(slug: string, appointmentId: string, start: string) {
  try {
    await api(
      `/client/spaces/${encodeURIComponent(slug)}/appointments/${appointmentId}/reschedule`,
      {
        method: 'POST',
        body: { localStartsAt: start },
      },
    )
    await refreshSpace(slug)
    return null
  } catch (error) {
    return friendly(error)
  }
}

/** Back to an unfinished payment: the open Stripe page, or an error when the time ran out. */
export async function resumePayment(slug: string, appointmentId: string) {
  try {
    const result = await api<{ url: string }>(
      `/client/spaces/${encodeURIComponent(slug)}/appointments/${appointmentId}/payment`,
      { method: 'POST' },
    )
    return { url: result.url, error: null }
  } catch (error) {
    await refreshSpace(slug)
    return { url: null, error: friendly(error) }
  }
}

const packageCache = new Map<string, Promise<SpacePackages | null>>()
/** Packages of the space; remembered for the visit, a failure is tried again next time. */
export function loadPackages(slug: string) {
  let pending = packageCache.get(slug)
  if (!pending) {
    pending = api<{ packages: SpacePackage[]; payment?: SpacePackages['payment'] }>(
      `/client/spaces/${encodeURIComponent(slug)}/packages`,
    )
      .then((data) => ({
        packages: data.packages,
        payment: data.payment ?? { clinic: true, app: false },
      }))
      .catch(() => null)
    packageCache.set(slug, pending)
    void pending.then((value) => {
      if (!value) packageCache.delete(slug)
    })
  }
  return pending
}

/** Stripe's receipt of a payment made in the app. */
export async function paymentReceipt(slug: string, appointmentId: string) {
  try {
    const result = await api<{ url: string }>(
      `/client/spaces/${encodeURIComponent(slug)}/appointments/${appointmentId}/receipt`,
    )
    return { url: result.url, error: null }
  } catch (error) {
    return {
      url: null,
      error:
        error instanceof ApiError && error.code === 'Receipt unavailable'
          ? 'O comprovante ainda não está disponível. Tente de novo em instantes.'
          : friendly(error),
    }
  }
}

/** "Já paguei": the hold stops expiring; the space confirms after checking the bank. */
export async function reportDeposit(slug: string, appointmentId: string) {
  try {
    await api(
      `/client/spaces/${encodeURIComponent(slug)}/appointments/${appointmentId}/deposit-paid`,
      { method: 'POST' },
    )
    await refreshSpace(slug)
    return null
  } catch (error) {
    return friendly(error)
  }
}

export async function previewCancel(slug: string, appointmentId: string) {
  try {
    return await api<CancelPreview>(
      `/client/spaces/${encodeURIComponent(slug)}/appointments/${appointmentId}/cancel`,
    )
  } catch {
    return null
  }
}

export async function cancelAppointment(slug: string, appointmentId: string) {
  try {
    await api(`/client/spaces/${encodeURIComponent(slug)}/appointments/${appointmentId}/cancel`, {
      method: 'POST',
    })
    await refreshSpace(slug)
    return null
  } catch (error) {
    return friendly(error)
  }
}

export function markNoticesRead(slug: string, noticeId?: string) {
  const space = accountOf(state)?.spaces[slug]
  if (!space) return
  const ids = noticeId ? [noticeId] : space.notices.map((item) => item.id)
  // Bounded: old ids fall off; they would no longer be listed anyway.
  savePrefs({ read: [...new Set([...state.prefs.read, ...ids])].slice(-400) })
}

/** Deletes notices from this device (one, or all the ones given). */
export function deleteNotices(ids: string[]) {
  if (!ids.length) return
  savePrefs({ hidden: [...new Set([...(state.prefs.hidden ?? []), ...ids])].slice(-600) })
}

/** "Vou, sim": the client confirms a visit the space booked for her (ADR-043). */
/** Home visit (0099): accepts or declines the time the space suggested. */
export async function answerHomeProposal(slug: string, appointmentId: string, accept: boolean) {
  try {
    await api(
      `/client/spaces/${encodeURIComponent(slug)}/appointments/${appointmentId}/home-proposal`,
      { method: 'POST', body: { accept } },
    )
    await refreshSpace(slug)
    return null
  } catch (error) {
    return friendly(error)
  }
}

export async function confirmPresence(slug: string, appointmentId: string) {
  try {
    await api(`/client/spaces/${encodeURIComponent(slug)}/appointments/${appointmentId}/confirm`, {
      method: 'POST',
    })
    await refreshSpace(slug)
    return null
  } catch (error) {
    return friendly(error)
  }
}

/** Space chosen in this tab. A new visit, without this, opens the space list first. */
const CHOSEN = 'luminix.cliente.escolha'
export function rememberChosenSpace(slug: string) {
  try {
    sessionStorage.setItem(CHOSEN, slug)
  } catch {
    // The list is shown again on the next navigation.
  }
}
export function chosenSpace() {
  try {
    return sessionStorage.getItem(CHOSEN)
  } catch {
    return null
  }
}

/** Space the visitor came from (site button), kept until a session can link it. */
const PENDING = 'luminix.cliente.espaco'
export function rememberPendingSpace(slug: string) {
  try {
    sessionStorage.setItem(PENDING, slug)
  } catch {
    // Without sessionStorage the visitor just picks the space manually.
  }
}
export function takePendingSpace() {
  try {
    const slug = sessionStorage.getItem(PENDING)
    sessionStorage.removeItem(PENDING)
    return slug
  } catch {
    return null
  }
}
export function peekPendingSpace() {
  try {
    return sessionStorage.getItem(PENDING)
  } catch {
    return null
  }
}

/** Browser push for the client account (ADR-057). */
export async function pushPublicKey() {
  return (await api<{ publicKey: string | null }>('/client/push/config')).publicKey
}
export async function savePushSubscription(subscription: {
  kind: 'web'
  endpoint: string
  keys: { p256dh: string; auth: string }
}) {
  await api('/client/push/subscription', { method: 'PUT', body: subscription })
}
export async function removePushSubscription(endpoint: string) {
  await api('/client/push/unsubscribe', { method: 'POST', body: { endpoint } })
}

/** Site booking (0083): days and times a visitor can see before signing in. */
async function visitorGet<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${API_URL}${path}`, { cache: 'no-store' })
    return response.ok ? ((await response.json()) as T) : null
  } catch {
    return null
  }
}
export function visitorOpenDays(slug: string, serviceId: string) {
  return visitorGet<OpenDays>(
    `/client/public/${encodeURIComponent(slug)}/open-days?${new URLSearchParams({ serviceId })}`,
  )
}
export function visitorAvailability(slug: string, serviceId: string, date: string, home = false) {
  return visitorGet<Availability>(
    `/client/public/${encodeURIComponent(slug)}/availability?${new URLSearchParams({ serviceId, date, ...(home ? { home: '1' } : {}) })}`,
  )
}

// ---------- Presente (ADR-049) ----------

const spacePath = (slug: string) => `/client/spaces/${encodeURIComponent(slug)}`

/** Packages she already has at this space, with sessions left. */
export async function loadOwnPackages(slug: string): Promise<OwnPackage[] | null> {
  try {
    return (await api<{ packages: OwnPackage[] }>(`${spacePath(slug)}/my-packages`)).packages
  } catch {
    return null
  }
}

/** Gifts she bought at this space. */
export async function loadGifts(slug: string): Promise<Gift[] | null> {
  try {
    return (await api<{ gifts: Gift[] }>(`${spacePath(slug)}/gifts`)).gifts
  } catch {
    return null
  }
}

/** Buys a gift: returns Stripe's page to pay, or no page for a Pix sent to the space. */
export async function buyGift(
  slug: string,
  input: {
    /** A package or a single service. */
    item: { kind: 'package' | 'service'; id: string }
    recipientName: string
    message: string
    method: 'pix' | 'card' | 'pix_direct'
  },
) {
  try {
    const result = await api<{ id: string; paymentUrl: string | null }>(
      `${spacePath(slug)}/gifts`,
      {
        method: 'POST',
        body: {
          ...(input.item.kind === 'service'
            ? { serviceId: input.item.id }
            : { packageId: input.item.id }),
          recipientName: input.recipientName.trim(),
          ...(input.message.trim() ? { message: input.message.trim() } : {}),
          paymentMethod: input.method,
        },
      },
    )
    return { url: result.paymentUrl, error: null }
  } catch (error) {
    return { url: null, error: friendly(error) }
  }
}

/** "Já paguei" of a Pix sent to the space. */
export async function reportGiftPix(slug: string, giftId: string) {
  try {
    await api(`${spacePath(slug)}/gifts/${giftId}/report`, { method: 'POST' })
    return null
  } catch (error) {
    return friendly(error)
  }
}

export async function resumeGiftPayment(slug: string, giftId: string) {
  try {
    const result = await api<{ url: string }>(`${spacePath(slug)}/gifts/${giftId}/payment`, {
      method: 'POST',
    })
    return { url: result.url, error: null }
  } catch (error) {
    return { url: null, error: friendly(error) }
  }
}

/** A new link for the gift; the previous one stops working. */
export async function renewGiftLink(slug: string, giftId: string) {
  try {
    const result = await api<{ url: string | null }>(`${spacePath(slug)}/gifts/${giftId}/link`, {
      method: 'POST',
    })
    return { url: result.url, error: null }
  } catch (error) {
    return { url: null, error: friendly(error) }
  }
}

/** She keeps the package herself. */
export async function keepGift(slug: string, giftId: string) {
  try {
    await api(`${spacePath(slug)}/gifts/${giftId}/keep`, { method: 'POST' })
    return null
  } catch (error) {
    return friendly(error)
  }
}

/** What a gift link shows (no login). `open` marks that a person opened it. */
export async function readGift(token: string, open: boolean) {
  try {
    const response = await fetch(
      `${API_URL}/client/gift-links/${encodeURIComponent(token)}${open ? '?open=1' : ''}`,
      { cache: 'no-store', referrerPolicy: 'no-referrer' },
    )
    if (response.status === 404) return { gift: null, error: messages['Gift not found'] }
    if (!response.ok) throw new Error('unavailable')
    return { gift: (await response.json()) as GiftView, error: null }
  } catch {
    return { gift: null, error: 'Sem conexão com o Luminix. Tente de novo.' }
  }
}

/** Takes the gift: joins the space and the package becomes hers. */
export async function claimGift(token: string, shareAnamnesis: boolean) {
  try {
    const result = await api<{ slug: string }>(
      `/client/gift-links/${encodeURIComponent(token)}/claim`,
      { method: 'POST', body: { shareAnamnesis } },
    )
    savePrefs({ activeSlug: result.slug })
    await refreshMe()
    return { slug: result.slug, error: null, needsSex: false }
  } catch (error) {
    const needsSex = error instanceof ApiError && error.code === 'Client sex required'
    const mismatch = error instanceof ApiError && error.code === 'Service audience mismatch'
    return {
      slug: null,
      needsSex,
      error: needsSex
        ? 'Este presente depende do sexo biológico. Preencha sua ficha para resgatar.'
        : mismatch
          ? 'O espaço não realiza este tratamento para o seu sexo biológico. Peça a quem presenteou para falar com o espaço.'
          : friendly(error),
    }
  }
}

/**
 * A gift link opened before signing in, taken up again after it. Kept on the device (not only
 * this tab): signing up can take a while, a social sign-in reloads the page, and she may come
 * back another day.
 */
const PENDING_GIFT = 'luminix.cliente.presente'
export function rememberPendingGift(token: string) {
  try {
    localStorage.setItem(PENDING_GIFT, token)
  } catch {
    // Without storage she opens the link again after signing in.
  }
}
export function peekPendingGift() {
  try {
    return localStorage.getItem(PENDING_GIFT)
  } catch {
    return null
  }
}
export function forgetPendingGift() {
  try {
    localStorage.removeItem(PENDING_GIFT)
  } catch {
    // Nothing to forget.
  }
}

// ---------- Convite da ficha (ADR-050) ----------

export type InviteView = {
  state: 'open' | 'accepted'
  firstName: string
  clinic: { name: string; slug: string | null; theme: string | null; logoUrl: string | null }
}

/** What an invite link shows (no login). `open` marks that a person opened it. */
export async function readInvite(token: string, open: boolean) {
  try {
    const response = await fetch(
      `${API_URL}/client/invites/${encodeURIComponent(token)}${open ? '?open=1' : ''}`,
      { cache: 'no-store', referrerPolicy: 'no-referrer' },
    )
    if (response.status === 404) return { invite: null, error: 'Este convite não existe.' }
    if (!response.ok) throw new Error('unavailable')
    return { invite: (await response.json()) as InviteView, error: null }
  } catch {
    return { invite: null, error: 'Sem conexão com o Luminix. Tente de novo.' }
  }
}

/** Takes the record the space created: her account now uses it. */
export async function acceptInvite(token: string, shareAnamnesis: boolean) {
  try {
    const result = await api<{ slug: string }>(
      `/client/invites/${encodeURIComponent(token)}/accept`,
      { method: 'POST', body: { shareAnamnesis } },
    )
    savePrefs({ activeSlug: result.slug })
    await refreshMe()
    return { slug: result.slug, error: null }
  } catch (error) {
    return { slug: null, error: friendly(error) }
  }
}

/** An invite opened before signing in, taken up again after it. */
const PENDING_INVITE = 'luminix.cliente.convite'
export function rememberPendingInvite(token: string) {
  try {
    sessionStorage.setItem(PENDING_INVITE, token)
  } catch {
    // Without storage she opens the link again after signing in.
  }
}
export function peekPendingInvite() {
  try {
    return sessionStorage.getItem(PENDING_INVITE)
  } catch {
    return null
  }
}
export function forgetPendingInvite() {
  try {
    sessionStorage.removeItem(PENDING_INVITE)
  } catch {
    // Nothing to forget.
  }
}

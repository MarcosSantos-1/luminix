import { devicePushToken } from './push'
import { DEMO, demoListen } from './demo'
import { openPayment } from './payment-browser'
import { AppState, Linking } from 'react-native'
// Client state backed by Firebase Authentication and the Luminix API (`/client/*`, ADR-029).
// Same account as the site: whatever is saved on one appears on the other. The phone keeps only
// conveniences: intro seen, permissions screen seen, active space and read notices.
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  unlink,
  updatePassword,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth'
import { socialLink, socialReauthenticate, socialSignOut } from './social-auth'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  normalizeRecord,
  type AnamnesisRecord,
  type Answers,
  type Level,
  type ExtraQuestion,
  type SpaceRules,
} from '@luminix/contracts/anamnesis'
import { loadSpace, type SpaceSummary } from './api'
import { clientAuth } from './firebase'
import type { CancelPreview } from './cancel-note'
import type { ClientVoucher } from './voucher'

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'https://luminix-api.fly.dev').replace(
  /\/$/,
  '',
)
const LOCAL_KEY = 'luminix.app.v2'

/** Record in the shared format (packages/contracts, ADR-030). */
export type Anamnesis = AnamnesisRecord
export type AppointmentStatus = 'requested' | 'confirmed' | 'done' | 'cancelled'
export type PaymentMethod = 'local' | 'pix' | 'card'
export type OnlinePayment = {
  status: 'awaiting' | 'paid' | 'expired' | 'refunded'
  dueAt: string | null
  /** Only the deposit, or the whole visit (ADR-042). */
  kind: 'full' | 'deposit'
  amountCents: number | null
}

export type Deposit = {
  cents: number
  status: 'awaiting' | 'reported' | 'confirmed' | 'expired'
  /** The space looked for the Pix and did not find it. */
  disputed?: boolean
  dueAt: string
  /** Only while it is still owed. */
  pix: { code: string; key: string; keyType: string; holder: string } | null
}

export type PackagePayment = {
  clinic: boolean
  app: boolean
  /** Gifts paid straight to the space's Pix (payments in the app are off). */
  giftPix?: boolean
  /** False when the space turned gifts off. */
  gifts?: boolean
}
export type SpacePackages = { payment: PackagePayment; packages: SpacePackage[] }

/** A package the space sells (sessions of one service, or a combo). Sold by the team. */
export type SpacePackage = {
  audience?: 'women' | 'men' | 'none' | null
  id: string
  name: string
  kind: 'sessions' | 'combo'
  sessions: number
  priceCents: number
  validityDays: number | null
  /** One visit of a combo (all its services together); null: each service's own. */
  durationMinutes?: number | null
  /** The same sessions one by one, when cheaper in the package. */
  singleCents: number | null
  items: { serviceId: string; name: string; sessions: number }[]
}

export type Appointment = {
  id: string
  serviceId: string
  rentalDates?: string[] | null
  /** The space canceled it because its agenda changed. */
  canceledBySpace?: boolean
  cancelReason?: string | null
  serviceName: string
  /** Visit of a package: its name (the price shown is the package's, not the visit's). */
  packageName?: string | null
  category: string
  /** Clinic local time, 2026-11-20T14:30 */
  start: string
  durationMinutes: number
  /** "HH:MM" when a combo pauses at the break and ends later than its work time. */
  endsAt?: string | null
  priceCents: number
  priceType?: 'fixed' | 'from' | 'quote'
  /** The space already set the final amount of an "a partir de"/"sob consulta" visit. */
  priceAgreed?: boolean
  atHome?: boolean
  homeAddress?: string | null
  /** Another time the space suggested for this home visit (0099), "2026-12-10T14:00". */
  proposedStart?: string | null
  homeFeeCents?: number
  status: AppointmentStatus
  presenceConfirmed: boolean
  source: 'client' | 'manager' | 'import'
  professionalId: string | null
  professionalName: string | null
  previousStart: string | null
  rescheduledAt: string | null
  paymentMethod: PaymentMethod | null
  onlinePayment?: OnlinePayment | null
  deposit?: Deposit | null
  paid: boolean
  /** Already paid for this visit (deposit, app or at the space). */
  paidCents: number
  createdAt: string
  updatedAt: string
}
export type Payment = {
  appointmentId: string
  receipt?: boolean
  id: string
  label: string
  amountCents: number
  method: PaymentMethod
  status: 'paid' | 'pending' | 'refunded'
  at: string
}
type VoucherNotice = { id: string; title: string; body: string; at: string }

export type Notice = {
  id: string
  kind: 'booking' | 'space' | 'promo'
  title: string
  body: string
  at: string
  read: boolean
  appointmentId?: string
}
export type Policy = {
  allowCancellation: boolean
  cancellationNoticeMinutes: number
  reschedulingNoticeMinutes: number | null
  instructions: string
  /** What the space keeps of a payment after the deadline, or on a no-show. */
  retention?: { lateChangePercent: number; noShowPercent: number } | null
  deposit?: {
    percent: number
    serviceIds: string[]
    amounts: { id: string; percent: number | null; cents: number | null }[]
  } | null
}
export type Professional = {
  id: string
  name: string
  role: string | null
  photoUrl: string | null
  gender?: 'male' | 'female' | null
}
export type Availability = {
  date: string
  lastDate: string
  durationMinutes: number
  bookingMode: 'instant' | 'request' | 'manual_release'
  choose: boolean
  /** Pix/card are offered only when the space accepts payments in the app. */
  deposit?: { percent: number | null; cents?: number | null; online: boolean; pix: boolean } | null
  inAppPayments: boolean
  /** Minutes before the visit up to which this service can be canceled with no cost. */
  cancelNoticeMinutes?: number
  professionals: Professional[]
  slots: Record<string, string[]>
  /** Combo times that pause over the break: where each one ends, per professional. */
  ends?: Record<string, Record<string, string>>
}
export type LinkedSpace = {
  summary: SpaceSummary
  linkedAt: string
  shareAnamnesis: boolean
  ownAnamnesis: Anamnesis | null
  /** Record level the space requires (I basic, II health, III complete). */
  requiredLevel: Level
  /** Steps turned off, validity and team requests of this space. */
  rules: SpaceRules
  discoveryPending: boolean
}
export type Account = {
  uid: string
  email: string
  name: string
  phone: string
  createdAt: string
  anamnesis: Anamnesis | null
  spaces: LinkedSpace[]
}

/**
 * Whether she has filled a health record anywhere. A space she did not share the record with keeps
 * its own, and then the account has none: that is not a missing record.
 */
export const hasAnyRecord = (account: Pick<Account, 'anamnesis' | 'spaces'>) =>
  Boolean(account.anamnesis) ||
  account.spaces.some((space) => !space.shareAnamnesis && Boolean(space.ownAnamnesis))

/** Already on record: not asked again, and only the space can change it. */
export type KnownIdentity = { sex?: string; birthDate?: string; cpf?: boolean }
export async function loadKnownIdentity(slug: string | null): Promise<KnownIdentity> {
  try {
    return await api<KnownIdentity>(
      `/client/me/identity${slug ? `?space=${encodeURIComponent(slug)}` : ''}`,
    )
  } catch {
    // The server keeps the recorded values anyway; the screen just asks.
    return {}
  }
}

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
  package?: { name: string; kind: 'combo' | 'sessions'; workMinutes: number | null } | null
  id: string
  start: { date: string; clock: string }
  startsAt: string
  endsAt: string
  status: 'scheduled' | 'confirmed' | 'completed' | 'canceled' | 'no_show'
  presenceConfirmed?: boolean
  source: Appointment['source']
  priceCents: number | null
  priceType?: Appointment['priceType']
  priceAgreed?: boolean
  atHome?: boolean
  homeAddress?: string | null
  /** Another time the space suggested for this home visit (0099), "2026-12-10T14:00". */
  proposedStart?: { date: string; clock: string } | null
  homeFeeCents?: number
  previousStartsAt: string | null
  rescheduledAt: string | null
  updatedAt: string
  createdAt: string
  paymentMethod: PaymentMethod | null
  onlinePayment?: OnlinePayment | null
  deposit?: Deposit | null
  paid: boolean
  paidCents?: number
  rentalDates?: string[] | null
  canceledBySpace?: boolean
  cancelReason?: string | null
  service: { id: string; name: string; category: string | null }
  professional: { id: string; name: string } | null
}
type Local = {
  seenIntro: boolean
  permissionsSeen: boolean
  activeSlug: string | null
  hidden?: string[]
  notify?: { reminders: boolean; promotions: boolean }
  read: string[]
  /** Gift links sent from this phone (gift → link): a new link counts as not sent. */
  sentGifts?: Record<string, string>
}

/** Google/Apple opened an account that answers to another e-mail: she says whether it is hers. */
export type OtherIdentity = {
  provider: 'google.com' | 'apple.com'
  providerEmail: string
  accountEmail: string
  /** False when this is the account's only way in: unlinking would lock it. */
  canUnlink: boolean
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code)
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
  })
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'Request failed')
  return data as T
}

export function fetchOpenDays(slug: string, serviceId: string, atHome: boolean) {
  return api<{ days: string[]; lastDate?: string; professionals: Professional[] }>(
    `/client/spaces/${encodeURIComponent(slug)}/open-days?${new URLSearchParams({ serviceId, ...(atHome ? { home: '1' } : {}) })}`,
  )
}

export type SpaceAnamnesis = { level: number; extra: ExtraQuestion[]; hidden?: string[] }

/** Extra questions and steps turned off by the space. */
export function fetchSpaceAnamnesis(slug: string) {
  return api<SpaceAnamnesis>(`/client/spaces/${encodeURIComponent(slug)}/anamnesis-settings`)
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

export const fetchDeletionPreview = () => api<DeletionPreview>('/client/me/deletion')

/** How the signed-in person proves it is them before deleting the account. */
export function confirmationMethod(): 'password' | 'google' | 'apple' {
  const providers = clientAuth().currentUser?.providerData.map((item) => item.providerId) ?? []
  if (providers.includes('password')) return 'password'
  return providers.includes('apple.com') ? 'apple' : 'google'
}

export type Cards = {
  /** False when the space does not take payments in the app. */
  available: boolean
  cards: { id: string; brand: string; last4: string; expMonth: number; expYear: number }[]
}
const cardsPath = (slug: string) => `/client/spaces/${encodeURIComponent(slug)}/cards`
export const fetchCancelPreview = (slug: string, id: string) =>
  api<CancelPreview>(`/client/spaces/${encodeURIComponent(slug)}/appointments/${id}/cancel`)

export const fetchCards = (slug: string) => api<Cards>(cardsPath(slug))
/** Stripe's page that saves a card without charging. */
export const addCard = (slug: string) => api<{ url: string }>(cardsPath(slug), { method: 'POST' })
export const removeCard = (slug: string, id: string) =>
  api(`${cardsPath(slug)}/${encodeURIComponent(id)}`, { method: 'DELETE' })

let pushToken: string | null = null
/** Sends this phone's Expo token to the API (ADR-057). `ask` shows the system prompt. */
export async function registerPushDevice(ask: boolean) {
  try {
    const token = await devicePushToken(ask)
    if (!token) return false
    await api('/client/push/subscription', {
      method: 'PUT',
      body: { kind: 'expo', endpoint: token },
    })
    pushToken = token
    return true
  } catch {
    return false
  }
}
async function forgetPushDevice() {
  if (!pushToken) return
  const token = pushToken
  pushToken = null
  await api('/client/push/unsubscribe', { method: 'POST', body: { endpoint: token } }).catch(
    () => undefined,
  )
}

export function fetchPackages(slug: string) {
  return api<{ packages: SpacePackage[]; payment?: PackagePayment }>(
    `/client/spaces/${encodeURIComponent(slug)}/packages`,
  ).then((data): SpacePackages => ({
    packages: data.packages,
    payment: data.payment ?? { clinic: true, app: false },
  }))
}

// ---------- Presente (ADR-049) ----------

/** A gift she bought at this space. */
export type Gift = {
  id: string
  status: 'awaiting' | 'ready' | 'claimed' | 'kept' | 'unclaimed' | 'expired'
  recipientName: string
  message: string | null
  amountCents: number
  packageName: string
  /** The link to send, while someone can still take it. */
  url: string | null
  claimUntil: string | null
  openedAt: string | null
  claimedAt: string | null
  createdAt: string
  /** Paid straight to the space's Pix and still to be confirmed by it. */
  directPix?: {
    reported: boolean
    disputed: boolean
    contactPhone: string | null
    pix: { code: string; key: string; holder: string } | null
  } | null
  /** Once taken: booked and used sessions of the gift. */
  usage?: {
    sessionsTotal: number
    sessionsBooked: number
    sessionsDone: number
    nextVisit: string | null
    expiresOn: string | null
  } | null
}

/** A package she already has, with sessions left to book. */
export type OwnPackage = {
  id: string
  catalogId: string | null
  name: string
  kind: 'sessions' | 'combo'
  sessionsLeft: number
  sessionsTotal: number
  expiresOn: string | null
  giftFrom: string | null
  items: { serviceId: string; name: string; left: number }[]
}

const spacePath = (slug: string) => `/client/spaces/${encodeURIComponent(slug)}`
export const fetchOwnPackages = (slug: string) =>
  api<{ packages: OwnPackage[] }>(`${spacePath(slug)}/my-packages`).then((data) => data.packages)
export const fetchGifts = (slug: string) =>
  api<{ gifts: Gift[] }>(`${spacePath(slug)}/gifts`).then((data) => data.gifts)

/** Wraps a call: the error becomes a message. */
async function attempt<T>(work: () => Promise<T>) {
  try {
    return { value: await work(), error: null }
  } catch (error) {
    return { value: null, error: friendly(error) }
  }
}
export const buyGift = (
  slug: string,
  input: {
    /** A package or a single service. */
    item: { kind: 'package' | 'service'; id: string }
    recipientName: string
    message: string
    /** pix_direct: straight to the space's Pix, no payment page. */
    method: 'pix' | 'card' | 'pix_direct'
  },
) =>
  attempt(() =>
    api<{ id: string; paymentUrl: string | null }>(`${spacePath(slug)}/gifts`, {
      method: 'POST',
      body: {
        ...(input.item.kind === 'service'
          ? { serviceId: input.item.id }
          : { packageId: input.item.id }),
        // Stripe sends her back into the app (/app-retorno on the site).
        returnTo: 'app',
        recipientName: input.recipientName.trim(),
        ...(input.message.trim() ? { message: input.message.trim() } : {}),
        paymentMethod: input.method,
      },
    }),
  )
/** "Já fiz o Pix" of a gift paid straight to the space. */
export const reportGiftPix = (slug: string, id: string) =>
  attempt(() => api<unknown>(`${spacePath(slug)}/gifts/${id}/report`, { method: 'POST' }))
export const resumeGiftPayment = (slug: string, id: string) =>
  attempt(() => api<{ url: string }>(`${spacePath(slug)}/gifts/${id}/payment`, { method: 'POST' }))
export const renewGiftLink = (slug: string, id: string) =>
  attempt(() =>
    api<{ url: string | null }>(`${spacePath(slug)}/gifts/${id}/link`, { method: 'POST' }),
  )
export const keepGift = (slug: string, id: string) =>
  attempt(() => api<{ ok: true }>(`${spacePath(slug)}/gifts/${id}/keep`, { method: 'POST' }))

const messages: Record<string, string> = {
  'Recent sign-in required': 'Confirme sua identidade de novo e tente outra vez.',
  'Account deletion incomplete':
    'Seus dados foram apagados, mas o acesso ainda não. Tente excluir de novo.',
  'Account deletion unavailable': 'A exclusão está indisponível agora. Tente mais tarde.',
  'Service unavailable':
    'Este serviço está sem disponibilidade nessa data. Consulte os dias de locação.',
  'Home only':
    'Este espaço atende só a domicílio. Escolha um serviço feito em casa e informe o seu endereço.',
  'Home service unavailable':
    'O atendimento em casa não está disponível nesse dia. Escolha outro ou marque no espaço.',
  'Slot taken': 'Esse horário acabou de ser ocupado. Escolha outro.',
  'Voucher unavailable':
    'Esse voucher não vale para este horário. Desmarque o voucher ou escolha outro dia.',
  'Booking paused':
    'O agendamento online deste espaço está pausado no momento. Fale direto com o espaço para marcar.',
  'Cancellation closed': 'O prazo para cancelar pelo app já passou. Fale com o espaço.',
  'Rescheduling closed': 'O prazo para remarcar pelo app já passou. Fale com o espaço.',
  'Too many requests': 'Muitas tentativas seguidas. Aguarde um minuto.',
  'Invalid phone': 'Confira o celular com DDD.',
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
  'Package unavailable': 'Este pacote não está mais disponível. Fale com o espaço.',
  'Gift unavailable': 'Este presente não está mais disponível.',
  'Space not linked': 'Este espaço não está mais na sua conta.',
  'Deposit unavailable': 'O prazo do sinal acabou. Agende de novo ou fale com o espaço.',
  'Deposit required': 'Este serviço pede um sinal para reservar o horário. Escolha como pagar.',
  'Package payment unavailable':
    'Este espaço não recebe pacotes dessa forma. Escolha outra forma de pagamento.',
  'Appointment closed': 'Este horário já passou ou foi encerrado.',
  'Service audience mismatch': 'Este espaço não realiza este serviço para o seu sexo biológico.',
  'Client sex required':
    'Para agendar este serviço, informe seu sexo biológico na sua ficha (Perfil → Ficha).',
  'Receipt unavailable': 'O comprovante ainda não está disponível. Tente de novo em instantes.',
  'Too many open gifts': 'Você tem presentes esperando pagamento. Conclua ou aguarde uma hora.',
}
export function friendly(error: unknown) {
  if (error instanceof ApiError)
    return messages[error.code] ?? 'Não foi possível concluir. Tente de novo.'
  return 'Sem conexão com o Luminix. Verifique a internet.'
}
export function firebaseMessage(error: unknown) {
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
  if (code.includes('operation-not-allowed'))
    return 'Esta forma de entrar ainda está sendo ativada. Use outra por enquanto.'
  return 'Não foi possível entrar agora. Tente de novo.'
}

const statusMap: Record<ApiAppointment['status'], AppointmentStatus> = {
  scheduled: 'requested',
  confirmed: 'confirmed',
  completed: 'done',
  canceled: 'cancelled',
  no_show: 'cancelled',
}

function toLocal(iso: string) {
  // São Paulo has no daylight saving time: a fixed -03:00 offset is exact.
  return new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString().slice(0, 16)
}

function toAppointment(row: ApiAppointment): Appointment {
  const minutes = Math.round((Date.parse(row.endsAt) - Date.parse(row.startsAt)) / 60_000)
  const work = row.package?.workMinutes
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
    durationMinutes: minutes,
    // A combo that pauses at lunch: it ends later than its work time.
    endsAt: work && work < minutes ? toLocal(row.endsAt).slice(11, 16) : null,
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
    source: row.source,
    presenceConfirmed: row.presenceConfirmed ?? row.source === 'client',
    professionalId: row.professional?.id ?? null,
    professionalName: row.professional?.name ?? null,
    previousStart: row.previousStartsAt ? toLocal(row.previousStartsAt) : null,
    rescheduledAt: row.rescheduledAt,
    paymentMethod: row.paymentMethod,
    paid: row.paid,
    paidCents: row.paidCents ?? 0,
    onlinePayment: row.onlinePayment,
    deposit: row.deposit,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/** Epoch ms of a clinic-local start. */
export const startTime = (start: string) => Date.parse(`${start}:00-03:00`)

/** A confirmed time that already ended counts as done; an unanswered request, as lapsed. */
export function displayStatus(item: Appointment, now = Date.now()): AppointmentStatus {
  const ended = startTime(item.start) + item.durationMinutes * 60_000 < now
  if (item.status === 'confirmed' && ended) return 'done'
  if (item.status === 'requested' && ended) return 'cancelled'
  return item.status
}

/** Booked by the space, still in the future and not confirmed by the client (ADR-043). */
export function awaitsPresence(item: Appointment, now = Date.now()) {
  return (
    !item.presenceConfirmed &&
    ['confirmed', 'requested'].includes(displayStatus(item, now)) &&
    startTime(item.start) > now
  )
}

export function paymentsOf(appointments: Appointment[]): Payment[] {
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

function noticesOf(space: LinkedSpace, appointments: Appointment[], read: Set<string>): Notice[] {
  const now = Date.now()
  const list: Omit<Notice, 'read'>[] = [
    {
      id: `welcome-${space.summary.slug}`,
      kind: 'space',
      title: `Você entrou em ${space.summary.name}`,
      body: 'Conheça os serviços e marque seu horário quando quiser.',
      at: space.linkedAt,
    },
  ]
  for (const item of appointments) {
    const when = startTime(item.start)
    if (item.status === 'cancelled') {
      if (now - Date.parse(item.updatedAt) < 30 * 86_400_000)
        list.push({
          id: `cancel-${item.id}`,
          appointmentId: item.id,
          kind: 'booking',
          title: item.canceledBySpace ? 'O espaço cancelou seu horário' : 'Horário cancelado',
          body: item.canceledBySpace
            ? `${item.serviceName} de ${short(item.start)} foi cancelado pelo espaço.${item.cancelReason ? ` ${item.cancelReason}` : ''} Escolha um novo horário quando puder.`
            : `${item.serviceName} de ${short(item.start)} foi cancelado.`,
          at: item.updatedAt,
        })
      continue
    }
    if (item.rescheduledAt)
      list.push({
        id: `moved-${item.id}-${item.rescheduledAt}`,
        appointmentId: item.id,
        kind: 'booking',
        title: 'Horário remarcado',
        body: `${item.serviceName}: novo horário ${short(item.start)}.`,
        at: item.rescheduledAt,
      })
    if (when < now) continue
    list.push({
      id: `${item.status}-${item.id}`,
      appointmentId: item.id,
      kind: 'booking',
      title:
        item.source !== 'client'
          ? 'O espaço marcou um horário para você'
          : item.status === 'confirmed'
            ? 'Horário confirmado'
            : 'Pedido enviado ao espaço',
      body: `${item.serviceName} em ${short(item.start)}${item.professionalName ? ` com ${item.professionalName}` : ''}.`,
      at: item.status === 'confirmed' ? item.updatedAt : item.createdAt,
    })
    if (when - now < 48 * 3_600_000)
      list.push({
        id: `reminder-${item.id}-${item.start}`,
        appointmentId: item.id,
        kind: 'booking',
        title: 'Lembrete de horário',
        body: `${item.serviceName}, ${short(item.start)}. Até lá!`,
        at: new Date(Math.max(when - 48 * 3_600_000, Date.parse(item.createdAt))).toISOString(),
      })
  }
  return list
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((item) => ({ ...item, read: read.has(item.id) }))
}

type Store = {
  accountError: string | null
  retryAccount: () => void
  ready: boolean
  seenIntro: boolean
  permissionsSeen: boolean
  account: Account | null
  space: LinkedSpace | null
  /** The record the active space reads: the account one when shared, else its own. */
  anamnesis: Anamnesis | null
  appointments: Appointment[] | null
  policy: Policy | null
  /** Vouchers she can still use at this space. */
  vouchers: ClientVoucher[]
  /** Services whose audience is not hers: not offered to her. */
  blockedServiceIds: string[]
  /** The discount she switched on in a list: it goes with her into the booking. */
  discount: ClientVoucher | null
  toggleDiscount: (id: string) => void
  /** Sent from this phone, or already opened by whoever received it. */
  giftWasSent: (gift: Gift) => boolean
  markGiftSent: (gift: Gift) => void
  /** Google/Apple opened someone else's account: nothing is shown until she answers. */
  otherIdentity: OtherIdentity | null
  keepThisAccount: () => Promise<void>
  unlinkOtherAccount: () => Promise<string | null>
  payments: Payment[]
  notices: Notice[]
  unreadBySpace: Record<string, number>
  unread: number
  refreshing: boolean
  refreshNotices: () => void
  finishIntro: () => void
  markPermissionsSeen: () => void
  signUp: (input: {
    name: string
    email: string
    phone: string
    password: string
  }) => Promise<string | null>
  signIn: (email: string, password: string) => Promise<string | null>
  resetPassword: (email: string) => Promise<string | null>
  changePassword: (current: string, next: string) => Promise<string | null>
  signOut: () => void
  /** Returns an error, '' when the person gave up at the provider, or null once deleted. */
  deleteAccount: (password: string) => Promise<string | null>
  saveProfile: (input: { name: string; phone: string; email: string }) => Promise<string | null>
  saveDiscovery: (slug: string, source: string) => Promise<string | null>
  saveAnamnesis: (
    slug: string | null,
    record: { level: Level; answers: Answers; photo: string; document?: string },
    /** Space that asked for it: its rules apply to the account record. */
    space?: string | null,
  ) => Promise<string | null>
  joinSpace: (space: SpaceSummary, share: boolean) => Promise<string | null>
  enterSpace: (slug: string) => void
  leaveSpace: (slug: string) => Promise<string | null>
  refresh: () => Promise<void>
  appointmentAction: (
    id: string,
    action: 'deposit-paid' | 'receipt' | 'payment',
  ) => Promise<string | null>
  availability: (
    serviceId: string,
    date: string,
    ignore?: string,
    packageId?: string,
    /** Home visit: only the days the space goes out. */
    atHome?: boolean,
  ) => Promise<Availability | null>
  book: (input: {
    serviceId: string
    professionalId: string | null
    start: string
    method: PaymentMethod
    packageId?: string
    /** A package she already has (0106): the visit uses one of its sessions. */
    ownedPackageId?: string
    payAmount?: 'deposit' | 'full'
    /** Her voucher, discounted from this booking. */
    voucherId?: string
    homeAddress?: string
    /** The point picked in the address search (0098). */
    homePoint?: { lat: number; lng: number }
  }) => Promise<{
    error: string | null
    /** The health record is what is missing: the screen offers to open it. */
    needsRecord?: boolean
    status?: 'confirmed' | 'scheduled'
    paymentUrl?: string
    id?: string
    deposit?: Deposit | null
  }>
  reschedule: (id: string, start: string) => Promise<string | null>
  confirmPresence: (id: string) => Promise<string | null>
  /** Home visit (0099): accepts or declines the time the space suggested. */
  answerHomeProposal: (id: string, accept: boolean) => Promise<string | null>
  cancel: (id: string) => Promise<string | null>
  notify: { reminders: boolean; promotions: boolean }
  setNotify: (value: { reminders: boolean; promotions: boolean }) => void
  hideNotices: (ids: string[]) => void
  markRead: (id?: string) => void
}

const Context = createContext<Store | null>(null)
const DEFAULT_LOCAL: Local = {
  seenIntro: false,
  permissionsSeen: false,
  activeSlug: null,
  read: [],
}

/** Signed in with Google or Apple: the name came from there and was never confirmed. */
export function signedInWithSocial() {
  const providers = clientAuth().currentUser?.providerData ?? []
  return providers.length > 0 && providers.every((item) => item.providerId !== 'password')
}

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)

const ownKey = (uid: string, provider: string) => `luminix.conta.${uid}.${provider}`

async function otherIdentityOf(user: User): Promise<OtherIdentity | null> {
  if (DEMO) return null
  try {
    const provider = (await user.getIdTokenResult()).signInProvider
    if (provider !== 'google.com' && provider !== 'apple.com') return null
    const used = user.providerData.find((item) => item.providerId === provider)?.email
    if (!used || !user.email || used.toLowerCase() === user.email.toLowerCase()) return null
    if (await AsyncStorage.getItem(ownKey(user.uid, provider))) return null
    return {
      provider,
      providerEmail: used,
      accountEmail: user.email,
      canUnlink: user.providerData.length > 1,
    }
  } catch {
    return null
  }
}

export const loginEmail = () => clientAuth().currentUser?.email ?? ''
export const hasGoogle = () =>
  (clientAuth().currentUser?.providerData ?? []).some((item) => item.providerId === 'google.com')

const recentLogin = 'Por segurança, saia da conta, entre de novo e repita.'

/** Error text, '' when she gave up at Google, or null once connected. */
export async function connectGoogle(): Promise<string | null> {
  if (!clientAuth().currentUser) return 'Sessão encerrada. Entre de novo.'
  try {
    return (await socialLink('google')) ? null : ''
  } catch (error) {
    const code = String((error as { code?: string })?.code ?? '')
    if (/CANCELED|popup-closed-by-user|cancelled-popup-request/i.test(code)) return ''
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
    if (String((error as { code?: string })?.code).includes('requires-recent-login'))
      return recentLogin
    return firebaseMessage(error)
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [local, setLocal] = useState<Local | null>(null)
  const [accountError, setAccountError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [authReady, setAuthReady] = useState(false)
  const [user, setUser] = useState<{ uid: string; email: string } | null>(null)
  const [me, setMe] = useState<Me | null>(null)
  const [summaries, setSummaries] = useState<Record<string, SpaceSummary>>({})
  const [data, setData] = useState<
    Record<
      string,
      {
        policy: Policy
        appointments: Appointment[]
        voucherNotices?: VoucherNotice[]
        vouchers?: ClientVoucher[]
        blockedServiceIds?: string[]
      }
    >
  >({})
  const [refreshing, setRefreshing] = useState(false)
  const [discountId, setDiscountId] = useState<string | null>(null)
  const [otherIdentity, setOtherIdentity] = useState<OtherIdentity | null>(null)
  const signingUp = useRef(false)
  const summariesRef = useRef(summaries)
  summariesRef.current = summaries

  useEffect(() => {
    AsyncStorage.getItem(LOCAL_KEY)
      .then((raw) =>
        setLocal(raw ? { ...DEFAULT_LOCAL, ...(JSON.parse(raw) as Local) } : DEFAULT_LOCAL),
      )
      .catch(() => setLocal(DEFAULT_LOCAL))
  }, [])

  const patchLocal = useCallback((change: Partial<Local>) => {
    setLocal((current) => {
      const next = { ...(current ?? DEFAULT_LOCAL), ...change }
      void AsyncStorage.setItem(LOCAL_KEY, JSON.stringify(next)).catch(() => {})
      return next
    })
  }, [])

  const loadAppointments = useCallback(async (slug: string) => {
    const owner = clientAuth().currentUser?.uid
    try {
      const result = await api<{
        policy: Policy
        appointments: ApiAppointment[]
        voucherNotices?: VoucherNotice[]
        vouchers?: ClientVoucher[]
        blockedServiceIds?: string[]
      }>(`/client/spaces/${encodeURIComponent(slug)}/appointments`)
      if (clientAuth().currentUser?.uid !== owner) return
      setData((current) => ({
        ...current,
        [slug]: {
          policy: result.policy,
          appointments: result.appointments.map(toAppointment),
          voucherNotices: result.voucherNotices,
          vouchers: result.vouchers,
          blockedServiceIds: result.blockedServiceIds,
        },
      }))
    } catch {
      // Keeps what is shown; pull to refresh tries again.
    }
  }, [])

  const loadMe = useCallback(async () => {
    const owner = clientAuth().currentUser?.uid
    const next = await api<Me>('/client/me')
    const missing = next.spaces
      .map((item) => item.slug)
      .filter((slug) => !summariesRef.current[slug])
    const found = await Promise.all(missing.map((slug) => loadSpace(slug)))
    if (clientAuth().currentUser?.uid !== owner) throw new Error('Sessão encerrada.')
    setSummaries((current) => {
      const copy = { ...current }
      found.forEach((item, index) => {
        if (item) copy[missing[index]] = item.summary
      })
      return copy
    })
    setMe(next)
    return next
  }, [])

  useEffect(
    () =>
      (DEMO ? (demoListen as unknown as typeof onAuthStateChanged) : onAuthStateChanged)(
        clientAuth(),
        (current) => {
          setAccountError(null)
          if (!current) {
            setUser(null)
            setMe(null)
            setData({})
            setDiscountId(null)
            setOtherIdentity(null)
            setAuthReady(true)
            return
          }
          const email = current.email ?? ''
          // Not ready until the account is loaded, so the gate never routes on half the data.
          setAuthReady(false)
          void (async () => {
            // Before anything is read or written: the account may belong to someone else (an
            // Apple ID linked to a space's management login, for instance).
            const other = await otherIdentityOf(current)
            if (clientAuth().currentUser?.uid !== current.uid) return
            if (other) {
              setUser(null)
              setMe(null)
              setData({})
              setOtherIdentity(other)
              setAuthReady(true)
              return
            }
            setOtherIdentity(null)
            setUser({ uid: current.uid, email })
            try {
              const loaded = await loadMe()
              if (!loaded.profile && !signingUp.current) {
                await api('/client/me', {
                  method: 'PUT',
                  body: { name: current.displayName || email.split('@')[0] || 'Cliente', email },
                })
                await loadMe()
              }
            } catch (error) {
              if (clientAuth().currentUser?.uid === current.uid) setAccountError(friendly(error))
            }
            if (clientAuth().currentUser?.uid === current.uid) {
              setAuthReady(true)
              void registerPushDevice(false)
            }
          })()
        },
      ),
    [loadMe, attempt],
  )

  const account = useMemo<Account | null>(() => {
    if (!user || !me?.profile) return null
    const profile = me.profile
    const toRecord = (record: ApiAnamnesis | null, photo: string | null) =>
      normalizeRecord(record, photo)
    return {
      uid: user.uid,
      email: profile.email ?? user.email,
      name: profile.name ?? '',
      phone: profile.phone ?? '',
      createdAt: profile.createdAt,
      anamnesis: toRecord(profile.anamnesis, profile.photo),
      spaces: me.spaces.map((item) => ({
        // Membership comes from the authenticated account even if the public directory is offline.
        summary: summaries[item.slug] ?? {
          slug: item.slug,
          name: item.slug,
          theme: 'luminix',
          code: null,
          logoUrl: null,
          city: null,
          address: null,
          category: null,
          mapQuery: null,
          demo: false,
        },
        linkedAt: item.linkedAt,
        shareAnamnesis: item.shareAnamnesis,
        ownAnamnesis: toRecord(item.ownAnamnesis, item.ownPhoto),
        requiredLevel: item.requiredLevel ?? 1,
        rules: {
          hidden: item.hidden ?? [],
          validityMonths: item.validityMonths,
          requestedAt: item.requestedAt,
          identityRequired: item.identityRequired === true,
        },
        discoveryPending: item.discoveryPending === true,
      })),
    }
  }, [user, me, summaries])

  const space = account?.spaces.find((item) => item.summary.slug === local?.activeSlug) ?? null
  const slug = space?.summary.slug ?? null

  useEffect(() => {
    if (!slug) return
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadAppointments(slug)
    })
    return () => listener.remove()
  }, [slug, loadAppointments])

  const current = slug ? data[slug] : undefined
  const appointments = current?.appointments ?? null
  const read = useMemo(() => new Set(local?.read ?? []), [local?.read])
  const hidden = useMemo(() => new Set(local?.hidden), [local?.hidden])
  const notices = useMemo(
    () =>
      [
        ...(space && appointments ? noticesOf(space, appointments, read) : []),
        ...(current?.voucherNotices ?? []).map((item) => ({
          ...item,
          kind: 'promo' as const,
          read: read.has(item.id),
        })),
      ]
        .filter((item) => !hidden.has(item.id))
        .sort((a, b) => b.at.localeCompare(a.at)),
    [space, appointments, current?.voucherNotices, read, hidden],
  )

  const unreadBySpace = useMemo(
    () =>
      Object.fromEntries(
        (account?.spaces ?? []).map((link) => {
          const loaded = data[link.summary.slug]
          const notices = noticesOf(link, loaded?.appointments ?? [], read)
          return [
            link.summary.slug,
            notices.filter((item) => !item.read && !hidden.has(item.id)).length +
              (loaded?.voucherNotices ?? []).filter(
                (item) => !read.has(item.id) && !hidden.has(item.id),
              ).length,
          ]
        }),
      ),
    [account, data, read, hidden],
  )

  useEffect(() => {
    for (const link of account?.spaces ?? []) void loadAppointments(link.summary.slug)
  }, [account, loadAppointments])

  const refreshNotices = useCallback(() => {
    if (slug) void loadAppointments(slug)
  }, [slug, loadAppointments])

  const store = useMemo<Store>(
    () => ({
      accountError,
      retryAccount: () => {
        setAccountError(null)
        setAttempt((value) => value + 1)
      },
      ready: Boolean(local) && authReady && (!user || Boolean(me)),
      seenIntro: local?.seenIntro ?? false,
      permissionsSeen: local?.permissionsSeen ?? false,
      account,
      space,
      anamnesis: !account
        ? null
        : space && !space.shareAnamnesis
          ? space.ownAnamnesis
          : account.anamnesis,
      appointments,
      policy: current?.policy ?? null,
      vouchers: current?.vouchers ?? [],
      blockedServiceIds: current?.blockedServiceIds ?? [],
      discount:
        current?.vouchers?.find((item) => item.id === discountId && item.type !== 'service') ??
        null,
      toggleDiscount: (id) => setDiscountId((value) => (value === id ? null : id)),
      giftWasSent: (gift) =>
        Boolean(gift.openedAt) || Boolean(gift.url && local?.sentGifts?.[gift.id] === gift.url),
      markGiftSent: (gift) => {
        if (gift.url)
          patchLocal({ sentGifts: { ...(local?.sentGifts ?? {}), [gift.id]: gift.url } })
      },
      otherIdentity,
      async keepThisAccount() {
        const signed = clientAuth().currentUser
        if (!signed || !otherIdentity) return
        await AsyncStorage.setItem(ownKey(signed.uid, otherIdentity.provider), '1').catch(() => {})
        setAuthReady(false)
        setOtherIdentity(null)
        // Listens again: this time the account opens.
        setAttempt((value) => value + 1)
      },
      async unlinkOtherAccount() {
        const signed = clientAuth().currentUser
        if (!signed || !otherIdentity?.canUnlink) return 'Sessão encerrada. Entre de novo.'
        try {
          await unlink(signed, otherIdentity.provider)
          await socialSignOut()
          await firebaseSignOut(clientAuth())
          return null
        } catch (error) {
          return firebaseMessage(error)
        }
      },
      payments: appointments ? paymentsOf(appointments) : [],
      notices,
      unreadBySpace,
      unread: notices.filter((item) => !item.read).length,
      refreshing,
      refreshNotices,
      finishIntro: () => patchLocal({ seenIntro: true }),
      markPermissionsSeen: () => patchLocal({ permissionsSeen: true }),
      async signUp({ name, email: rawEmail, phone, password }) {
        const email = rawEmail.trim().toLowerCase()
        if (name.trim().length < 2) return 'Informe seu nome.'
        if (!isEmail(email)) return 'Informe um e-mail válido.'
        if (password.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.'
        const digits = phone.replace(/\D/g, '')
        if (digits && digits.length < 10) return 'Confira o celular com DDD.'
        signingUp.current = true
        try {
          await createUserWithEmailAndPassword(clientAuth(), email, password)
        } catch (error) {
          signingUp.current = false
          return firebaseMessage(error)
        }
        try {
          await api('/client/me', {
            method: 'PUT',
            body: { name: name.trim(), email, ...(digits ? { phone: digits } : {}) },
          })
          await loadMe()
          return null
        } catch (error) {
          return friendly(error)
        } finally {
          signingUp.current = false
        }
      },
      async signIn(email, password) {
        try {
          await signInWithEmailAndPassword(clientAuth(), email.trim().toLowerCase(), password)
          return null
        } catch (error) {
          return firebaseMessage(error)
        }
      },
      async resetPassword(rawEmail) {
        const email = rawEmail.trim().toLowerCase()
        if (!isEmail(email)) return 'Digite seu e-mail para receber o link.'
        // Luminix's own e-mail (logo, sender, the site's page); Firebase's only as fallback.
        const response = await fetch(`${API_URL}/client/password-reset`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email, area: 'cliente' }),
        }).catch(() => null)
        if (response?.status === 429) return 'Muitas tentativas. Aguarde um minuto.'
        if (response?.ok) return null
        try {
          await sendPasswordResetEmail(clientAuth(), email)
        } catch (error) {
          if (!String((error as { code?: string })?.code).includes('user-not-found'))
            return firebaseMessage(error)
        }
        return null
      },
      async changePassword(currentPassword, next) {
        const signed = clientAuth().currentUser
        if (!signed?.email) return 'Sessão encerrada. Entre de novo.'
        if (next.length < 8) return 'A nova senha precisa ter pelo menos 8 caracteres.'
        try {
          await reauthenticateWithCredential(
            signed,
            EmailAuthProvider.credential(signed.email, currentPassword),
          )
        } catch {
          return 'Senha atual incorreta.'
        }
        try {
          await updatePassword(signed, next)
          return null
        } catch (error) {
          return firebaseMessage(error)
        }
      },
      signOut: () => {
        patchLocal({ activeSlug: null, read: [], hidden: [], notify: undefined })
        setDiscountId(null)
        void forgetPushDevice()
          .then(socialSignOut)
          .finally(() => firebaseSignOut(clientAuth()))
      },
      async deleteAccount(password) {
        const signed = clientAuth().currentUser
        if (!signed) return 'Sessão encerrada. Entre de novo.'
        const method = confirmationMethod()
        try {
          if (method === 'password') {
            await reauthenticateWithCredential(
              signed,
              EmailAuthProvider.credential(signed.email ?? '', password),
            )
          } else if (!(await socialReauthenticate(method))) return ''
        } catch (error) {
          const code = (error as { code?: string })?.code ?? ''
          if (code.includes('user-mismatch')) return 'Use a mesma conta com que você entrou.'
          return method === 'password' ? 'Senha incorreta.' : firebaseMessage(error)
        }
        try {
          // The new token carries the time of the confirmation above.
          await signed.getIdToken(true)
          await api('/client/me', { method: 'DELETE', body: { confirm: true } })
          return null
        } catch (error) {
          return friendly(error)
        }
      },
      async saveProfile({ name, phone, email }) {
        const digits = phone.replace(/\D/g, '')
        const contact = email.trim().toLowerCase()
        if (contact && !isEmail(contact)) return 'Confira o e-mail ou deixe em branco.'
        try {
          await api('/client/me', {
            method: 'PUT',
            body: {
              name: name.trim(),
              email: contact,
              ...(digits ? { phone: digits } : {}),
            },
          })
          await loadMe()
          return null
        } catch (error) {
          return friendly(error)
        }
      },
      async saveDiscovery(target, source) {
        try {
          await api(`/client/spaces/${encodeURIComponent(target)}/discovery`, {
            method: 'POST',
            body: { source },
          })
          await loadMe()
          return null
        } catch (error) {
          return friendly(error)
        }
      },
      async saveAnamnesis(target, record, space) {
        try {
          await api(
            target
              ? `/client/spaces/${encodeURIComponent(target)}/anamnesis`
              : '/client/me/anamnesis',
            {
              method: 'PUT',
              // The account record is checked against the rules of the space that asked.
              body: { ...record, consent: true, ...(!target && space ? { space } : {}) },
            },
          )
          await loadMe()
          return null
        } catch (error) {
          return friendly(error)
        }
      },
      async joinSpace(summary, share) {
        try {
          await api('/client/spaces', {
            method: 'POST',
            body: { slug: summary.slug, shareAnamnesis: share },
          })
          setSummaries((copy) => ({ ...copy, [summary.slug]: summary }))
          patchLocal({ activeSlug: summary.slug })
          await loadMe()
          return null
        } catch (error) {
          return friendly(error)
        }
      },
      enterSpace: (target) => patchLocal({ activeSlug: target }),
      async leaveSpace(target) {
        try {
          await api(`/client/spaces/${encodeURIComponent(target)}`, { method: 'DELETE' })
          if (local?.activeSlug === target) patchLocal({ activeSlug: null })
          await loadMe()
          return null
        } catch (error) {
          return friendly(error)
        }
      },
      async refresh() {
        setRefreshing(true)
        try {
          await loadMe()
          if (slug) await loadAppointments(slug)
        } catch {
          // Offline: keep what is on screen.
        }
        setRefreshing(false)
      },
      async availability(serviceId, date, ignore, packageId, atHome) {
        if (!slug) return null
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
      },
      async book({
        serviceId,
        professionalId,
        start,
        method,
        packageId,
        ownedPackageId,
        payAmount,
        homeAddress,
        homePoint,
        voucherId,
      }) {
        if (!slug) return { error: 'Escolha um espaço.' }
        try {
          const result = await api<{
            id: string
            status: 'confirmed' | 'scheduled'
            deposit?: Deposit | null
            payment?: { url: string } | null
          }>(`/client/spaces/${encodeURIComponent(slug)}/appointments`, {
            method: 'POST',
            body: {
              serviceId,
              ...(professionalId ? { professionalId } : {}),
              localStartsAt: start,
              paymentMethod: method,
              ...(voucherId ? { voucherId } : {}),
              ...(method !== 'local' ? { returnTo: 'app' } : {}),
              ...(homeAddress ? { homeAddress } : {}),
              ...(homeAddress && homePoint
                ? { homeLat: homePoint.lat, homeLng: homePoint.lng }
                : {}),
              ...(ownedPackageId
                ? { ownedPackageId }
                : packageId
                  ? { packageId }
                  : method === 'local'
                    ? { deposit: 'pix' }
                    : { payAmount: payAmount ?? 'full' }),
            },
          })
          await loadAppointments(slug)
          // Pix/card in the app (ADR-040): the payment happens on the Stripe page.
          return {
            error: null,
            status: result.status,
            paymentUrl: result.payment?.url,
            id: result.id,
            deposit: result.deposit,
          }
        } catch (error) {
          return {
            error: friendly(error),
            needsRecord:
              error instanceof ApiError &&
              ['Client sex required', 'Record required', 'Record expired'].includes(error.code),
          }
        }
      },
      async reschedule(id, start) {
        if (!slug) return 'Escolha um espaço.'
        try {
          await api(`/client/spaces/${encodeURIComponent(slug)}/appointments/${id}/reschedule`, {
            method: 'POST',
            body: { localStartsAt: start },
          })
          await loadAppointments(slug)
          return null
        } catch (error) {
          return friendly(error)
        }
      },
      async appointmentAction(id, action) {
        if (!slug) return 'Escolha um espaço.'
        try {
          const result = await api<{ url?: string }>(
            `/client/spaces/${encodeURIComponent(slug)}/appointments/${encodeURIComponent(id)}/${action}`,
            { method: action === 'receipt' ? 'GET' : 'POST' },
          )
          // Paying opens Stripe inside the app; a receipt opens in the browser.
          if (result.url) {
            if (action === 'payment') await openPayment(result.url)
            else await Linking.openURL(result.url)
          }
          await loadAppointments(slug)
          return null
        } catch (error) {
          return friendly(error)
        }
      },
      async answerHomeProposal(id, accept) {
        if (!slug) return 'Escolha um espaço.'
        try {
          await api(`/client/spaces/${encodeURIComponent(slug)}/appointments/${id}/home-proposal`, {
            method: 'POST',
            body: { accept },
          })
          await loadAppointments(slug)
          return null
        } catch (error) {
          return friendly(error)
        }
      },
      async confirmPresence(id) {
        if (!slug) return 'Escolha um espaço.'
        try {
          await api(`/client/spaces/${encodeURIComponent(slug)}/appointments/${id}/confirm`, {
            method: 'POST',
          })
          await loadAppointments(slug)
          return null
        } catch (error) {
          return friendly(error)
        }
      },
      async cancel(id) {
        if (!slug) return 'Escolha um espaço.'
        try {
          await api(`/client/spaces/${encodeURIComponent(slug)}/appointments/${id}/cancel`, {
            method: 'POST',
          })
          await loadAppointments(slug)
          return null
        } catch (error) {
          return friendly(error)
        }
      },
      notify: local?.notify ?? { reminders: true, promotions: true },
      setNotify: (notify) => patchLocal({ notify }),
      hideNotices: (ids) =>
        patchLocal({ hidden: [...new Set([...(local?.hidden ?? []), ...ids])].slice(-600) }),
      markRead: (id) => {
        const ids = id ? [id] : notices.map((item) => item.id)
        patchLocal({ read: [...new Set([...(local?.read ?? []), ...ids])].slice(-400) })
      },
    }),
    [
      local,
      authReady,
      unreadBySpace,
      accountError,
      user,
      me,
      account,
      space,
      appointments,
      current,
      notices,
      refreshing,
      refreshNotices,
      slug,
      discountId,
      otherIdentity,
      patchLocal,
      loadMe,
      loadAppointments,
    ],
  )

  return <Context.Provider value={store}>{children}</Context.Provider>
}

export function useStore() {
  const store = useContext(Context)
  if (!store) throw new Error('useStore outside StoreProvider')
  return store
}

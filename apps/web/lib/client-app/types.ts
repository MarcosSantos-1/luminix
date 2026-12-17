import type { ClientVoucher } from './voucher'
import type { AnamnesisRecord, Level, SpaceRules } from '@luminix/contracts/anamnesis'

// Client area model, filled from the Luminix API (`/client/*`, ADR-029). Only view preferences,
// the active space and which notices were read stay on the device.

export type Sex = 'female' | 'male'

export type Account = {
  email: string
  name: string
  phone: string
  createdAt: string
  language: 'pt-BR' | 'en' | 'es'
  notify: { reminders: boolean; promotions: boolean }
  /** Answered once after sign-up; spaces use it when the client allows (see SpaceLink). */
  anamnesis: Anamnesis | null
  activeSlug: string | null
  spaces: Record<string, SpaceLink>
}

export type SpaceSummary = {
  slug: string
  code: string | null
  name: string
  theme: string
  logoUrl: string | null
  city: string | null
  address: string | null
  category: string | null
  /** Text for the map lookup; null when the space publishes no address. */
  mapQuery: string | null
  /** Record level the space will ask for (preview; the API decides after linking). */
  anamnesisLevel: Level
  demo: boolean
}

/** Record in the shared format (packages/contracts, ADR-030). */
export type Anamnesis = AnamnesisRecord

export type AppointmentStatus = 'requested' | 'confirmed' | 'done' | 'cancelled'

export type Appointment = {
  id: string
  serviceId: string
  rentalDates?: string[] | null
  /** The space canceled it because its agenda changed. */
  canceledBySpace?: boolean
  cancelReason?: string | null
  serviceName: string
  /** The package this visit belongs to (a combo's name is also its serviceName). */
  packageName?: string | null
  category: string
  /** Clinic local time: 2026-11-20T14:30 */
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
  createdAt: string
  updatedAt: string
  /** Who created it: the client in the app, or the clinic. */
  source: 'client' | 'manager' | 'import'
  professionalId: string | null
  professionalName: string | null
  previousStart: string | null
  rescheduledAt: string | null
  paymentMethod: Payment['method'] | null
  paid: boolean
  /** She booked it, or confirmed a visit the space booked (ADR-043). */
  presenceConfirmed: boolean
  /** Already paid for this visit (deposit, app or at the space). */
  paidCents: number
  /** Sinal por Pix do espaço (ADR-037). */
  deposit?: Deposit | null
  /** Paid in the app through Stripe (ADR-040). */
  onlinePayment?: OnlinePayment | null
}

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

export type Payment = {
  id: string
  appointmentId: string | null
  label: string
  amountCents: number
  method: 'pix' | 'card' | 'local'
  status: 'paid' | 'pending' | 'refunded'
  at: string
  /** Paid in the app: Stripe has a receipt for it. */
  receipt?: boolean
}

export type NoticeKind = 'booking' | 'promo' | 'space' | 'app'

export type Notice = {
  id: string
  kind: NoticeKind
  title: string
  body: string
  at: string
  read: boolean
  href?: string
}

export type BookingPolicy = {
  allowCancellation: boolean
  cancellationNoticeMinutes: number
  reschedulingNoticeMinutes: number | null
  instructions: string
  /** What the space keeps of an in-app payment after the deadline, or on a no-show. */
  retention?: { lateChangePercent: number; noShowPercent: number } | null
  /** Services that ask for a deposit to hold the time (ADR-042). */
  deposit?: {
    percent: number
    serviceIds: string[]
    /** Null percent and null cents: use the clinic percent. Cents wins when set. */
    amounts?: { id: string; percent: number | null; cents: number | null }[]
  } | null
}

export type SpaceLink = {
  summary: SpaceSummary
  linkedAt: string
  /** True: this space reads the account record. False: it needs its own record below. */
  shareAnamnesis: boolean
  anamnesis: Anamnesis | null
  /** Record level the space requires (I basic, II health, III complete). */
  requiredLevel: Level
  /** Steps turned off, validity and team requests of this space. */
  rules: SpaceRules
  discoveryPending: boolean
  /** False until the appointments of this space were fetched at least once. */
  loaded: boolean
  policy: BookingPolicy | null
  appointments: Appointment[]
  /** Vouchers she can still use at this space. */
  vouchers: ClientVoucher[]
  /** Services whose audience is not hers: not offered to her. */
  blockedServiceIds: string[]
  payments: Payment[]
  notices: Notice[]
}

export type Professional = {
  id: string
  name: string
  role: string | null
  photoUrl: string | null
}

export type Availability = {
  date: string
  lastDate: string
  durationMinutes: number
  bookingMode: 'instant' | 'request' | 'manual_release'
  /** More than one professional can do it: the client picks (or leaves it to the space). */
  choose: boolean
  /** Pix/card are offered only when the space accepts payments in the app. */
  inAppPayments: boolean
  /** Minutes before the visit up to which this service can be canceled with no cost. */
  cancelNoticeMinutes?: number
  /** The service asks for a deposit: paid in the app (online) or by the space's Pix. */
  deposit?: { percent: number | null; cents?: number | null; online: boolean; pix: boolean } | null
  professionals: Professional[]
  /** Free start times per professional id; "" is the single agenda of a space without team. */
  slots: Record<string, string[]>
  /** Combo times that pause over the break: where each one ends, per professional. */
  ends?: Record<string, Record<string, string>>
}

/** Days the agenda opens inside the space's booking window (a listed day may still be full). */
export type OpenDays = { today: string; lastDate: string; days: string[] }

/** Where a package can be paid right now (ADR-044). */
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

/** A gift the client bought at this space (ADR-049). */
export type Gift = {
  id: string
  /** awaiting payment · ready to send · claimed · kept by her · unclaimed past 90 days · expired */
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

/** A package the client already has, with what is left to book. */
export type OwnPackage = {
  id: string
  catalogId: string | null
  name: string
  kind: 'sessions' | 'combo'
  sessionsLeft: number
  sessionsTotal: number
  expiresOn: string | null
  /** First name of whoever gave it, when it was a gift. */
  giftFrom: string | null
  items: { serviceId: string; name: string; left: number }[]
}

/** What a gift link shows to whoever opens it. */
export type GiftView = {
  state: 'ready' | 'claimed' | 'expired'
  /** Only women or only men can use it. */
  audience?: 'women' | 'men' | 'none' | null
  recipientName: string
  buyerName: string
  message: string | null
  claimUntil: string | null
  package: {
    name: string
    /** 'service': a single treatment given as a gift. */
    kind: 'sessions' | 'combo' | 'service'
    sessions: number
    validityDays: number | null
    /** A treatment given as a gift: months to use it after taking it. */
    validityMonths?: number | null
    durationMinutes?: number | null
    items: { name: string; sessions: number }[]
  }
  clinic: { name: string; slug: string | null; theme: string | null; logoUrl: string | null }
}

import { appointmentRentalDates } from '../operations/rental-calendar.js'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import { createStaffAuthenticator, type AuthDependencies } from '../../shared/auth/staff-session.js'
import type { TenantPool } from '../../shared/tenant/clinic-transaction.js'
import { publicMediaUrl } from '../clinics/media-storage.js'
import { isPaid } from '../../shared/tenant/route-helpers.js'
import { localDateTime, zonedLocalToUtc } from '../operations/routes.js'
import { pixCopyPaste, type PixKeyType } from '../../shared/pix.js'
import { connectReady, createConnectProvider } from '../payments/stripe-connect.js'
import { refundDue } from '../payments/refunds.js'
import { searchAddresses } from '../../shared/integrations/maps.js'
import { giftRoutes } from './gifts.js'
import { hashLinkToken, linkTokenPattern } from './appointment-links.js'
import { loadClinicContact, sendLater } from '../notifications/clinic-mail.js'
import { clientWelcomeEmail } from '../../shared/integrations/email/client-emails.js'
import { inviteRoutes } from './invites.js'
import { isValidBrazilianTaxId } from '../clinics/tax-id.js'
import {
  createOnlinePaymentsProvider,
  PixUnavailableError,
  type OnlinePaymentsProvider,
} from '../payments/online-checkout.js'

// Client area API (ADR-029). The person comes only from the verified Firebase token; the clinic
// comes from a slug the person is linked to, resolved by `client_clinic_scope`. Reads then run
// under the clinic RLS scope and are filtered by the person's own local record.

type Period = { start: string; end: string }
type Scope = {
  clinicId: string
  clientId: string
  sex: string | null
  /** Why the space cannot take bookings from this person yet, if anything. */
  recordProblem: string | null
  /** Steps of the standard record this space turned off. */
  hidden: string[]
}

const uuid = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
const slug = '^[a-z0-9]+(-[a-z0-9]+)*$'
const localStart = '^\\d{4}-\\d{2}-\\d{2}T(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
const ymd = '^\\d{4}-\\d{2}-\\d{2}$'
const timezone = 'America/Sao_Paulo'
const slotStepMinutes = 30
const active = ['scheduled', 'confirmed']

const slugParams = {
  type: 'object',
  additionalProperties: false,
  required: ['slug'],
  properties: { slug: { type: 'string', pattern: slug, maxLength: 80 } },
} as const

const appointmentParams = {
  type: 'object',
  additionalProperties: false,
  required: ['slug', 'appointmentId'],
  properties: {
    slug: { type: 'string', pattern: slug, maxLength: 80 },
    appointmentId: { type: 'string', pattern: uuid },
  },
} as const

// Answers follow the shared script in packages/contracts (ADR-030). The API checks the shape and
// the keys each level requires; the wording and step order live in the clients.
const anamnesisBody = {
  type: 'object',
  additionalProperties: false,
  required: ['level', 'answers', 'photo', 'consent'],
  properties: {
    level: { type: 'integer', enum: [1, 2, 3] },
    answers: {
      type: 'object',
      maxProperties: 80,
      propertyNames: { pattern: '^[a-zA-Z]{1,40}$' },
      additionalProperties: {
        anyOf: [
          { type: 'string', maxLength: 500 },
          { type: 'boolean' },
          { type: 'integer', minimum: 0, maximum: 100 },
          { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 40 } },
        ],
      },
    },
    photo: {
      type: 'string',
      pattern: '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$',
      maxLength: 400000,
    },
    consent: { type: 'boolean', const: true },
    // Identity document photo, for who has no CPF.
    document: {
      type: 'string',
      pattern: '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$',
      maxLength: 600000,
    },
    // Space whose rules (steps turned off) apply when saving the account record.
    space: { type: 'string', pattern: '^[a-z0-9-]{1,80}$' },
  },
} as const

type Level = 1 | 2 | 3
type AnamnesisBody = {
  level: Level
  answers: Record<string, string | boolean | number | string[]>
  photo: string
  consent: true
  document?: string
  space?: string
}

/** Keys each step of a level must answer (mirrors `required` of the shared steps). */
const requiredKeys: { level: Level; step: string; keys: string[] }[] = [
  { level: 1, step: 'about', keys: ['sex', 'birthDate'] },
  { level: 1, step: 'allergies', keys: ['allergies', 'cosmeticAllergy'] },
  { level: 2, step: 'health', keys: ['diagnosedDisease', 'medicalTreatment'] },
  { level: 2, step: 'medications', keys: ['continuousMedications'] },
  { level: 2, step: 'attention', keys: ['aestheticReaction'] },
  { level: 3, step: 'body', keys: ['physicalLimitation'] },
  { level: 3, step: 'habits', keys: ['smoking', 'alcohol'] },
  { level: 3, step: 'activity', keys: ['physicalActivity', 'waterIntake'] },
  { level: 3, step: 'skin', keys: ['skinType'] },
  { level: 3, step: 'procedures', keys: ['previousAesthetic'] },
]

/** `hidden` are the steps the space turned off: their answers are not demanded. */
export function missingKeys(
  level: number,
  answers: Record<string, unknown>,
  hidden: string[] = [],
) {
  const keys = requiredKeys
    .filter((item) => item.level <= level && !hidden.includes(item.step))
    .flatMap((item) => item.keys)
  if (level >= 2 && answers.sex === 'female') keys.push('pregnant')
  return keys.filter((key) => answers[key] === undefined || answers[key] === '')
}

/** Nobody under 12 has a record of their own (same limit as `@luminix/contracts`). */
function latestBirthDate(now = new Date()) {
  return new Date(Date.UTC(now.getFullYear() - 12, now.getMonth(), now.getDate()))
    .toISOString()
    .slice(0, 10)
}

function validRecord(body: AnamnesisBody, hidden: string[] = []) {
  const { sex, birthDate, cpf } = body.answers
  // Checked when sent; not demanded, so app versions without the CPF step keep saving.
  if (cpf !== undefined && !isValidBrazilianTaxId('cpf', String(cpf))) return false
  if (!['female', 'male'].includes(String(sex))) return false
  if (typeof birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return false
  const birth = Date.parse(`${birthDate}T12:00:00Z`)
  return (
    birth > Date.parse('1900-01-01') &&
    birthDate <= latestBirthDate() &&
    !missingKeys(body.level, body.answers, hidden).length
  )
}

const validCpf = (cpf: unknown) => cpf !== undefined && isValidBrazilianTaxId('cpf', String(cpf))

type KnownIdentity = { sex?: string; birthDate?: string; cpf?: string }

async function knownIdentity(connection: SqlConnection, space: string | null) {
  const { rows } = await connection.query('SELECT luminix.client_known_identity($1) AS known', [
    space,
  ])
  return (rows[0]?.known ?? {}) as KnownIdentity
}

/** Sex, birth date and CPF already known cannot be changed from the client area. */
async function keepIdentity(connection: SqlConnection, body: AnamnesisBody, space: string | null) {
  Object.assign(body.answers, await knownIdentity(connection, space))
}

/** Saves the document sent with the record and checks what the space asks to identify her. */
async function identityProblem(
  connection: SqlConnection,
  body: AnamnesisBody,
  clinicId: string | null,
) {
  const hasDocument =
    Boolean(body.document) ||
    (await connection.query('SELECT luminix.client_has_identity_document() AS found')).rows[0]
      ?.found === true
  // The marker is only true when there is a document behind it.
  if (body.answers.identityDocument !== undefined && !hasDocument) return true
  if (clinicId && !validCpf(body.answers.cpf) && !hasDocument) {
    const rule = await connection.query('SELECT luminix.clinic_requires_identity($1) AS required', [
      clinicId,
    ])
    if (rule.rows[0]?.required === true) return true
  }
  if (body.document)
    await connection.query('SELECT luminix.client_save_identity_document($1)', [body.document])
  return false
}

/** Version of the privacy policy shown when the record is saved (apps/web legal-page). */
const CONSENT_VERSION = '1.0'

function record(body: AnamnesisBody) {
  return {
    version: 2,
    level: body.level,
    answeredAt: new Date().toISOString(),
    answers: body.answers,
    // Specific consent for health data (LGPD art. 11), with the policy version shown.
    consent: { at: new Date().toISOString(), version: CONSENT_VERSION },
  }
}

/** How long an answer stays valid is the space's choice (months, 0 = never). */
function recordProblem(
  raw: unknown,
  hasPhoto: boolean,
  requiredLevel: number,
  rules: { hidden: string[]; validityMonths: number; requestedAt: Date | null },
) {
  const value = raw as {
    version?: number
    level?: number
    answeredAt?: string
    answers?: Record<string, unknown>
  } | null
  if (!value || !hasPhoto) return 'Record required'
  const level = value.version === 2 ? Number(value.level ?? 1) : 1
  const answers = value.version === 2 ? (value.answers ?? {}) : (value as Record<string, unknown>)
  if (level < requiredLevel || missingKeys(requiredLevel, answers, rules.hidden).length) {
    // Version 1 records only had sex and birth date: they serve level I spaces.
    if (!(value.version !== 2 && requiredLevel === 1)) return 'Record required'
  }
  const answeredAt = Date.parse(value.answeredAt ?? '') || 0
  if (rules.requestedAt && answeredAt < rules.requestedAt.getTime()) return 'Record expired'
  if (
    rules.validityMonths > 0 &&
    answeredAt + Math.round(rules.validityMonths * 30.42) * 86_400_000 < Date.now()
  )
    return 'Record expired'
  return null
}

/** Browser origins of the client area. Bearer tokens only: no cookies cross these origins. */
function allowedOrigins() {
  return new Set([
    'https://luminix.beauty',
    'https://www.luminix.beauty',
    'https://luminix-web.vercel.app',
    'https://luminix-client.vercel.app',
    ...(process.env.CLIENT_WEB_ORIGINS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    ...(process.env.NODE_ENV !== 'production'
      ? ['http://localhost:3001', 'http://localhost:8081', 'http://localhost:19006']
      : []),
  ])
}

function minutes(value: string) {
  const [hour, minute] = value.split(':').map(Number)
  return hour * 60 + minute
}

const clock = (value: number) =>
  `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`

function intersect(left: Period[], right: Period[]): Period[] {
  const result: Period[] = []
  for (const a of left)
    for (const b of right) {
      const start = Math.max(minutes(a.start), minutes(b.start))
      const end = Math.min(minutes(a.end), minutes(b.end))
      if (start < end) result.push({ start: clock(start), end: clock(end) })
    }
  return result
}

type DayRow = { is_available?: unknown; periods?: unknown } | undefined

/** First start and last end of a day's hours (breaks ignored); null when there are none. */
function spanOf(periods: Period[]) {
  if (!periods.length) return null
  return [
    Math.min(...periods.map((item) => minutes(item.start))),
    Math.max(...periods.map((item) => minutes(item.end))),
  ] as const
}

/** Her usual hours with the first start and the last end opened: her breaks stay, but her shift
 *  ends no longer cap a day the space gave its own hours. */
function openEnds(periods: Period[]): Period[] {
  const sorted = [...periods].sort((a, b) => minutes(a.start) - minutes(b.start))
  return sorted.map((item, index) => ({
    start: index === 0 ? '00:00' : item.start,
    end: index === sorted.length - 1 ? '24:00' : item.end,
  }))
}

/**
 * A professional's hours on a date the SPACE gave its own hours ("Personalizado", or a day it
 * opened). Whoever follows the space works the space's day: her breaks stay, but her usual ends no
 * longer cap it. That is the only attendant of the space (she and the space are one thing) and
 * whoever has the same first start and last end as the space's week that weekday (copied hours).
 * A professional with a shift of her own keeps it inside the space's day, as before. Must match
 * luminix.schedule_appointment_states.
 */
function onSpaceDay(clinicPeriods: Period[], own: DayRow, space: DayRow, solo: boolean): Period[] {
  const ownOpen = own?.is_available === true
  const ownPeriods = (own?.periods ?? []) as Period[]
  const ownSpan = ownOpen ? spanOf(ownPeriods) : null
  const spaceSpan = space?.is_available === true ? spanOf((space.periods ?? []) as Period[]) : null
  const sameShift =
    ownSpan !== null &&
    spaceSpan !== null &&
    ownSpan[0] === spaceSpan[0] &&
    ownSpan[1] === spaceSpan[1]
  if (solo || sameShift)
    return ownOpen ? intersect(clinicPeriods, openEnds(ownPeriods)) : clinicPeriods
  return own ? intersect(clinicPeriods, ownOpen ? ownPeriods : []) : clinicPeriods
}

/**
 * Where a visit that may pause across the agenda's breaks ends (a combo longer than any single
 * period): the work minutes run inside the periods, in order, and the break is skipped. Returns
 * the end in minutes of the day, or null when the day has not enough work time left.
 */
export function spannedVisitEnd(periods: Period[], start: number, durationMinutes: number) {
  const sorted = periods
    .map((item) => ({ start: minutes(item.start), end: minutes(item.end) }))
    .filter((item) => item.end > start)
    .sort((a, b) => a.start - b.start)
  let left = durationMinutes
  for (const period of sorted) {
    const from = Math.max(start, period.start)
    if (from >= period.end) continue
    if (left <= period.end - from) return from + left
    left -= period.end - from
  }
  return null
}

/** Database errors raised on purpose by the client functions, mapped to safe answers. */
function sqlFailure(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  const code = (error as { code?: string })?.code
  if (code === '23P01' || message.includes('Slot taken'))
    return { status: 409, error: 'Slot taken' }
  // The machine is with someone else at that time.
  if (message.includes('Equipment busy')) return { status: 409, error: 'Slot taken' }
  if (message.includes('Equipment unavailable'))
    return { status: 409, error: 'Service unavailable' }
  if (message.includes('Cancellation closed')) return { status: 409, error: 'Cancellation closed' }
  if (message.includes('Rescheduling closed')) return { status: 409, error: 'Rescheduling closed' }
  if (message.includes('Voucher covers the visit'))
    return { status: 409, error: 'Pay at the clinic' }
  if (message.includes('Voucher deposit required'))
    return { status: 409, error: 'Deposit required' }
  if (message.includes('Voucher unavailable')) return { status: 409, error: 'Voucher unavailable' }
  if (message.includes('Service audience mismatch'))
    return { status: 409, error: 'Service audience mismatch' }
  if (message.includes('Client sex required')) return { status: 409, error: 'Client sex required' }
  if (message.includes('Deposit unavailable')) return { status: 409, error: 'Deposit unavailable' }
  if (message.includes('Appointment closed')) return { status: 409, error: 'Appointment closed' }
  if (message.includes('Package unavailable')) return { status: 409, error: 'Package unavailable' }
  if (message.includes('Gift unavailable')) return { status: 409, error: 'Gift unavailable' }
  if (message.includes('Own gift')) return { status: 409, error: 'Own gift' }
  if (message.includes('Invite unavailable')) return { status: 409, error: 'Invite unavailable' }
  if (message.includes('Already client')) return { status: 409, error: 'Already client' }
  if (message.includes('Too many open gifts')) return { status: 409, error: 'Too many open gifts' }
  if (message.includes('Proposal not found') || message.includes('Proposal expired'))
    return { status: 409, error: 'Proposal closed' }
  if (message.includes('Pay after approval')) return { status: 409, error: 'Pay after approval' }
  if (code === '42501') return { status: 403, error: 'Access denied' }
  if (code === '22023' || code === '23514' || code === '22P02')
    return { status: 400, error: 'Invalid request' }
  return null
}

export async function clientRoutes(app: FastifyInstance, dependencies: AuthDependencies) {
  // Own counter, more generous than the staff one: browsing days and times is many small reads.
  const authenticate = createStaffAuthenticator(dependencies, 120)
  const pool: TenantPool | undefined = dependencies.tenantPool
  // Pay the visit in the app (ADR-040). Absent provider: read from env; null: disabled.
  let onlinePayments: OnlinePaymentsProvider | null | undefined = dependencies.onlinePayments
  const payments = () => {
    if (onlinePayments === undefined) onlinePayments = createOnlinePaymentsProvider()
    return onlinePayments
  }
  /** Where the client lands after the Stripe page (the site's client agenda). */
  const paymentReturnUrl = () => {
    const fallback = process.env.NODE_ENV !== 'production' ? 'http://localhost:3001' : undefined
    const raw = process.env.PUBLIC_CLINIC_WEB_ORIGIN || fallback
    try {
      const url = raw ? new URL(raw) : null
      const local = url?.hostname === 'localhost' && process.env.NODE_ENV !== 'production'
      return url && (url.protocol === 'https:' || local) ? `${url.origin}/cliente/agenda` : null
    } catch {
      return null
    }
  }
  const origins = allowedOrigins()

  // CORS only for /client routes: the web area and the app's web build call the API directly.
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/client/')) return
    const origin = request.headers.origin
    // Development servers move between local ports; production accepts only the listed origins.
    const localDev =
      process.env.NODE_ENV !== 'production' && /^http:\/\/localhost:\d{2,5}$/.test(origin ?? '')
    if (origin && (origins.has(origin) || localDev)) {
      reply.header('Access-Control-Allow-Origin', origin)
      reply.header('Vary', 'Origin')
      reply.header('Access-Control-Allow-Headers', 'authorization, content-type')
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE')
      reply.header('Access-Control-Max-Age', '600')
    }
  })
  app.options('/client/*', async (_request, reply) => reply.code(204).send())

  /** One transaction as the verified person; optionally scoped to a linked clinic. */
  async function asClient<T>(
    request: FastifyRequest,
    reply: FastifyReply,
    clinicSlug: string | null,
    work: (connection: SqlConnection, scope: Scope | null) => Promise<T>,
  ) {
    const identityId = await authenticate(request, reply)
    if (!identityId) return
    if (!pool) return reply.code(503).send({ error: 'Client area unavailable' })
    const connection = await pool.connect()
    let discard = false
    try {
      await connection.query('BEGIN')
      await connection.query("SELECT set_config('luminix.identity_id', $1, true)", [identityId])
      let scope: Scope | null = null
      if (clinicSlug) {
        const found = (
          await connection.query('SELECT * FROM luminix.client_clinic_scope($1)', [clinicSlug])
        ).rows[0]
        if (!found) {
          await connection.query('ROLLBACK')
          return reply.code(404).send({ error: 'Space not linked' })
        }
        const identity = (
          await connection.query(
            `SELECT luminix.clinic_requires_identity($1) AS required,
                    luminix.client_has_identity_document() AS document`,
            [found.clinic_id],
          )
        ).rows[0]
        const answers = (found.anamnesis as { answers?: Record<string, unknown> } | null)?.answers
        const unidentified =
          identity?.required === true && identity.document !== true && !validCpf(answers?.cpf)
        scope = {
          clinicId: String(found.clinic_id),
          clientId: String(found.clinic_client_id),
          sex: found.client_sex ? String(found.client_sex) : null,
          recordProblem:
            (unidentified ? 'Record required' : null) ??
            recordProblem(
              found.anamnesis,
              Boolean(found.has_photo),
              Number(found.required_level ?? 1),
              {
                hidden: (found.hidden_steps as string[] | null) ?? [],
                validityMonths: Number(found.validity_months ?? 6),
                requestedAt: found.requested_at ? new Date(found.requested_at as string) : null,
              },
            ),
          hidden: (found.hidden_steps as string[] | null) ?? [],
        }
        await connection.query("SELECT set_config('luminix.clinic_id', $1, true)", [scope.clinicId])
      }
      const result = await work(connection, scope)
      await connection.query('COMMIT')
      return result
    } catch (error) {
      try {
        await connection.query('ROLLBACK')
      } catch {
        discard = true
      }
      const failure = sqlFailure(error)
      if (failure) return reply.code(failure.status).send({ error: failure.error })
      request.log.warn({ event: 'client_request_failed' }, 'Client request failed')
      return reply.code(503).send({ error: 'Client area unavailable' })
    } finally {
      connection.release(discard)
    }
  }

  const addressSearches = new Map<string, { count: number; until: number }>()
  app.get<{ Querystring: { q: string } }>(
    '/client/address-search',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['q'],
          properties: { q: { type: 'string', minLength: 4, maxLength: 200 } },
        },
      },
    },
    async (request, reply) => {
      const identityId = await authenticate(request, reply)
      if (!identityId) return
      const now = Date.now()
      for (const [key, value] of addressSearches)
        if (value.until <= now) addressSearches.delete(key)
      const current = addressSearches.get(identityId)
      if ((current?.count ?? 0) >= 30 || (!current && addressSearches.size >= 10_000))
        return reply.code(429).header('Retry-After', '60').send({ error: 'Too many requests' })
      addressSearches.set(identityId, {
        count: (current?.count ?? 0) + 1,
        until: current?.until ?? now + 60_000,
      })
      const results = await searchAddresses(request.query.q.trim())
      if (results === null) return reply.code(503).send({ error: 'Address search unavailable' })
      return { results }
    },
  )

  app.get('/client/me', async (request, reply) =>
    asClient(request, reply, null, async (connection) => {
      const me = (await connection.query('SELECT luminix.client_me() AS me')).rows[0]?.me
      if (!me) return { profile: null, spaces: [] }
      const rules = (await connection.query('SELECT luminix.client_anamnesis_rules() AS rules'))
        .rows[0]?.rules as Record<string, object> | undefined
      const spaces = (me as { spaces: { slug: string }[] }).spaces
      return { ...me, spaces: spaces.map((item) => ({ ...item, ...rules?.[item.slug] })) }
    }),
  )

  // Confirmation screen: is this visit hers, free to join her account, or someone else's?
  app.get<{ Params: { token: string } }>(
    '/client/appointment-links/:token/ownership',
    {
      schema: {
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['token'],
          properties: { token: { type: 'string', pattern: linkTokenPattern } },
        },
      },
    },
    async (request, reply) =>
      asClient(request, reply, null, async (connection) => {
        try {
          const result = await connection.query(
            'SELECT luminix.client_link_ownership($1) AS ownership',
            [hashLinkToken(request.params.token)],
          )
          return { ownership: result.rows[0]?.ownership }
        } catch (error) {
          if ((error as { code?: string }).code === 'P0002')
            return reply.code(404).send({ error: 'Link not found' })
          throw error
        }
      }),
  )

  // "Remarcar" on the confirmation screen: the record of that visit joins her account.
  app.post<{ Params: { token: string } }>(
    '/client/appointment-links/:token/claim',
    {
      bodyLimit: 64,
      schema: {
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['token'],
          properties: { token: { type: 'string', pattern: linkTokenPattern } },
        },
      },
    },
    async (request, reply) =>
      asClient(request, reply, null, async (connection) => {
        try {
          const claim = (
            await connection.query('SELECT luminix.client_claim_from_link($1) AS claim', [
              hashLinkToken(request.params.token),
            ])
          ).rows[0]?.claim as { slug?: string } | undefined
          if (claim?.slug) request.noticeSlug = claim.slug
          return claim
        } catch (error) {
          const code = (error as { code?: string }).code
          if (code === 'P0002') return reply.code(404).send({ error: 'Link not found' })
          if (code === '55000') return reply.code(409).send({ error: (error as Error).message })
          throw error
        }
      }),
  )

  // What the record screen must not ask again. The CPF itself never leaves the server.
  app.get<{ Querystring: { space?: string } }>(
    '/client/me/identity',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { space: { type: 'string', pattern: slug, maxLength: 80 } },
        },
      },
    },
    async (request, reply) =>
      asClient(request, reply, null, async (connection) => {
        const { cpf, ...known } = await knownIdentity(connection, request.query.space ?? null)
        return { ...known, cpf: Boolean(cpf) }
      }),
  )

  app.put<{ Body: { name: string; email?: string; phone?: string } }>(
    '/client/me',
    {
      bodyLimit: 4096,
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['name'],
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 160 },
            email: { anyOf: [{ const: '' }, { type: 'string', format: 'email', maxLength: 254 }] },
            phone: { type: 'string', maxLength: 30 },
          },
        },
      },
    },
    async (request, reply) => {
      const digits = (request.body.phone ?? '').replace(/\D/g, '')
      // Brazilian numbers typed without country code become E.164; "+" is another country.
      const abroad = request.body.phone?.trim().startsWith('+') && !digits.startsWith('55')
      const phone = !digits
        ? null
        : abroad && digits.length >= 8 && digits.length <= 15
          ? `+${digits}`
          : digits.length >= 12 && digits.startsWith('55')
            ? `+${digits}`
            : digits.length === 10 || digits.length === 11
              ? `+55${digits}`
              : null
      if (digits && !phone) return reply.code(400).send({ error: 'Invalid phone' })
      return asClient(request, reply, null, async (connection) => {
        await connection.query('SELECT luminix.client_save_profile($1, $2, $3)', [
          request.body.name.trim(),
          request.body.email?.trim().toLowerCase() || null,
          phone,
        ])
        return { ok: true }
      })
    },
  )

  // Account deletion (ADR-047): the preview says what happens to bookings and money first.
  app.get('/client/me/deletion', async (request, reply) =>
    asClient(
      request,
      reply,
      null,
      async (connection) =>
        (await connection.query('SELECT luminix.client_deletion_preview() AS preview')).rows[0]
          ?.preview,
    ),
  )

  app.delete<{ Body: { confirm: true } }>(
    '/client/me',
    {
      bodyLimit: 256,
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['confirm'],
          properties: { confirm: { type: 'boolean', const: true } },
        },
      },
    },
    async (request, reply) => {
      const identityId = await authenticate(request, reply)
      if (!identityId) return
      if (!dependencies.deleteSignInAccount)
        return reply.code(503).send({ error: 'Account deletion unavailable' })
      // A stolen or forgotten session is not enough: the person signed in a moment ago.
      const token = await dependencies.verifyToken(
        request.headers.authorization!.slice('Bearer '.length),
      )
      if (!token.auth_time || Date.now() / 1000 - token.auth_time > 600)
        return reply.code(403).send({ error: 'Recent sign-in required' })
      const result = (await asClient(
        request,
        reply,
        null,
        async (connection) =>
          (await connection.query('SELECT luminix.client_delete_account() AS result')).rows[0]
            ?.result,
      )) as
        | { clinics: string[]; customers: { account: string; customer: string }[]; staff: boolean }
        | undefined
      if (reply.sent || !result) return result
      const provider = payments()
      for (const clinicId of result.clinics)
        await refundDue(dependencies.database, provider, clinicId, request.log)
      for (const item of result.customers) {
        try {
          await provider?.deleteCustomer?.(item.account, item.customer)
        } catch {
          request.log.warn({ event: 'client_customer_delete_failed' })
        }
      }
      if (!result.staff) {
        try {
          await dependencies.deleteSignInAccount(token.uid)
        } catch {
          // The data is already gone; asking again removes what is left.
          request.log.warn({ event: 'client_sign_in_delete_failed' })
          return reply.code(503).send({ error: 'Account deletion incomplete' })
        }
      }
      return { ok: true, signInKept: result.staff }
    },
  )

  app.put<{ Body: AnamnesisBody }>(
    '/client/me/anamnesis',
    { bodyLimit: 1_100_000, schema: { body: anamnesisBody } },
    async (request, reply) =>
      asClient(request, reply, request.body.space ?? null, async (connection, scope) => {
        await keepIdentity(connection, request.body, request.body.space ?? null)
        if (!validRecord(request.body, scope?.hidden))
          return reply.code(400).send({ error: 'Invalid birth date' })
        if (await identityProblem(connection, request.body, scope?.clinicId ?? null))
          return reply.code(400).send({ error: 'Identification required' })
        await connection.query('SELECT luminix.client_save_anamnesis(NULL, $1::jsonb, $2)', [
          JSON.stringify(record(request.body)),
          request.body.photo,
        ])
        return { ok: true }
      }),
  )

  app.put<{ Params: { slug: string }; Body: AnamnesisBody }>(
    '/client/spaces/:slug/anamnesis',
    { bodyLimit: 1_100_000, schema: { params: slugParams, body: anamnesisBody } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        await keepIdentity(connection, request.body, request.params.slug)
        if (!validRecord(request.body, scope!.hidden))
          return reply.code(400).send({ error: 'Invalid birth date' })
        if (await identityProblem(connection, request.body, scope!.clinicId))
          return reply.code(400).send({ error: 'Identification required' })
        await connection.query('SELECT luminix.client_save_anamnesis($1, $2::jsonb, $3)', [
          request.params.slug,
          JSON.stringify(record(request.body)),
          request.body.photo,
        ])
        return { ok: true }
      }),
  )

  app.post<{ Body: { slug: string; shareAnamnesis: boolean; whatsappConsent?: boolean } }>(
    '/client/spaces',
    {
      bodyLimit: 1024,
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['slug', 'shareAnamnesis'],
          properties: {
            slug: { type: 'string', pattern: slug, maxLength: 80 },
            shareAnamnesis: { type: 'boolean' },
            whatsappConsent: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      const result = await asClient(request, reply, null, async (connection) => {
        const linked = async () =>
          (
            await connection.query('SELECT * FROM luminix.client_clinic_scope($1)', [
              request.body.slug,
            ])
          ).rows[0]
        // Welcome only for a new sign-up (or a return after leaving), never on a repeated call.
        const before = await linked()
        await connection.query('SELECT luminix.client_join_clinic($1, $2, $3)', [
          request.body.slug,
          request.body.shareAnamnesis,
          request.body.whatsappConsent === true,
        ])
        const joined = before || !dependencies.mailer ? undefined : await linked()
        if (!joined) return { email: null }
        await connection.query("SELECT set_config('luminix.clinic_id', $1, true)", [
          String(joined.clinic_id),
        ])
        const person = (
          await connection.query(
            `SELECT display_name, contact_email FROM luminix.clinic_clients
              WHERE clinic_id = $1 AND id = $2`,
            [joined.clinic_id, joined.clinic_client_id],
          )
        ).rows[0]
        return {
          email: person?.contact_email
            ? clientWelcomeEmail({
                ...(await loadClinicContact(connection, String(joined.clinic_id))),
                to: String(person.contact_email),
                clientName: String(person.display_name),
              })
            : null,
        }
      })
      if (!result || reply.sent) return result
      // After commit: the e-mail never holds or undoes the sign-up.
      sendLater({ mailer: dependencies.mailer }, result.email, request.log)
      return reply.code(201).send({ ok: true })
    },
  )

  app.delete<{ Params: { slug: string } }>(
    '/client/spaces/:slug',
    { schema: { params: slugParams } },
    async (request, reply) =>
      asClient(request, reply, null, async (connection) => {
        await connection.query('SELECT luminix.client_leave_clinic($1)', [request.params.slug])
        return { ok: true }
      }),
  )

  // Level and extra questions the space asks (the client app adds them as one more step).
  app.get<{ Params: { slug: string } }>(
    '/client/spaces/:slug/anamnesis-settings',
    { schema: { params: slugParams } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        const { rows } = await connection.query(
          'SELECT luminix.clinic_anamnesis_settings($1) AS settings',
          [scope!.clinicId],
        )
        const settings = rows[0]?.settings as {
          effectiveLevel?: number
          extra?: unknown[]
          hidden?: string[]
          validityMonths?: number
          askDiscovery?: boolean
        } | null
        return {
          level: settings?.effectiveLevel ?? 1,
          extra: settings?.extra ?? [],
          hidden: settings?.hidden ?? [],
          validityMonths: settings?.validityMonths ?? 6,
          askDiscovery: settings?.askDiscovery ?? true,
        }
      }),
  )

  app.post<{ Params: { slug: string }; Body: { source: string } }>(
    '/client/spaces/:slug/discovery',
    {
      bodyLimit: 256,
      schema: {
        params: slugParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['source'],
          properties: {
            source: {
              type: 'string',
              enum: [
                'instagram',
                'google',
                'facebook',
                'tiktok',
                'whatsapp',
                'friend',
                'street',
                'other',
              ],
            },
          },
        },
      },
    },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection) => {
        await connection.query('SELECT luminix.client_set_discovery($1, $2)', [
          request.params.slug,
          request.body.source,
        ])
        return { ok: true }
      }),
  )

  /** The space's ready Stripe account, or null when it does not take payments in the app. */
  async function readyAccount(request: FastifyRequest, reply: FastifyReply) {
    const connect = dependencies.connectProvider ?? createConnectProvider()
    const context = await connect.context()
    const { slug } = request.params as { slug: string }
    const found = (await asClient(request, reply, slug, async (connection, scope) => {
      const { rows } = await connection.query(
        'SELECT luminix.clinic_online_account($1, $2, $3) AS account',
        [scope!.clinicId, context.platformAccountId, context.livemode],
      )
      return { account: String(rows[0]?.account ?? '') }
    })) as { account?: string } | undefined
    if (reply.sent || !found?.account) return null
    return connectReady(await connect.status(found.account)) ? found.account : null
  }

  /** Her customer id on the space's account, created on first use. */
  async function customerFor(
    request: FastifyRequest,
    reply: FastifyReply,
    provider: OnlinePaymentsProvider,
    account: string,
    create = true,
  ): Promise<string | null> {
    const { slug } = request.params as { slug: string }
    const found = (await asClient(request, reply, slug, async (connection, scope) => {
      const ids = [scope!.clinicId, scope!.clientId, account]
      const existing = (
        await connection.query('SELECT luminix.client_stripe_customer($1, $2, $3) AS id', ids)
      ).rows[0]?.id
      const me = (await connection.query('SELECT luminix.client_me() AS me')).rows[0]?.me as {
        profile?: { name?: string | null; email?: string | null }
      } | null
      return { existing: existing ? String(existing) : null, profile: me?.profile }
    })) as
      | { existing: string | null; profile?: { name?: string | null; email?: string | null } }
      | undefined
    if (reply.sent || !found) return null
    if (found.existing || !create) return found.existing
    const created = await provider.createCustomer({
      account,
      name: found.profile?.name ?? '',
      email: found.profile?.email ?? null,
    })
    const saved = (await asClient(request, reply, slug, async (connection, scope) => ({
      id: (
        await connection.query('SELECT luminix.client_save_stripe_customer($1, $2, $3, $4) AS id', [
          scope!.clinicId,
          scope!.clientId,
          account,
          created,
        ])
      ).rows[0]?.id,
    }))) as { id?: string } | undefined
    return saved?.id ?? null
  }

  const unavailable = { available: false, cards: [] }

  // Saved cards of the client at this space (they live in the space's Stripe account).
  app.get<{ Params: { slug: string } }>(
    '/client/spaces/:slug/cards',
    { schema: { params: slugParams } },
    async (request, reply) => {
      const provider = payments()
      if (!provider) return unavailable
      try {
        const account = await readyAccount(request, reply)
        if (reply.sent) return
        if (!account) return unavailable
        const customer = await customerFor(request, reply, provider, account, false)
        if (reply.sent) return
        return {
          available: true,
          cards: customer ? await provider.listCards(account, customer) : [],
        }
      } catch {
        request.log.warn({ event: 'client_cards_failed' })
        return reply.code(503).send({ error: 'Payment unavailable' })
      }
    },
  )

  app.post<{ Params: { slug: string } }>(
    '/client/spaces/:slug/cards',
    { schema: { params: slugParams } },
    async (request, reply) => {
      const provider = payments()
      const site = paymentReturnUrl()
      if (!provider || !site) return reply.code(409).send({ error: 'Payment unavailable' })
      try {
        const account = await readyAccount(request, reply)
        if (reply.sent) return
        if (!account) return reply.code(409).send({ error: 'Payment unavailable' })
        const customer = await customerFor(request, reply, provider, account)
        if (reply.sent) return
        if (!customer) return reply.code(503).send({ error: 'Payment unavailable' })
        const returnUrl = new URL('/cliente/perfil/pagamentos', site).toString()
        return { url: await provider.setupUrl({ account, customer, returnUrl }) }
      } catch {
        request.log.warn({ event: 'client_card_setup_failed' })
        return reply.code(503).send({ error: 'Payment unavailable' })
      }
    },
  )

  app.delete<{ Params: { slug: string; card: string } }>(
    '/client/spaces/:slug/cards/:card',
    {
      schema: {
        params: {
          type: 'object',
          required: ['slug', 'card'],
          properties: {
            slug: slugParams.properties.slug,
            card: { type: 'string', pattern: '^pm_[A-Za-z0-9]{1,80}$' },
          },
        },
      },
    },
    async (request, reply) => {
      const provider = payments()
      if (!provider) return reply.code(409).send({ error: 'Payment unavailable' })
      try {
        const account = await readyAccount(request, reply)
        if (reply.sent) return
        const customer = account
          ? await customerFor(request, reply, provider, account, false)
          : null
        if (reply.sent) return
        if (
          !account ||
          !customer ||
          !(await provider.removeCard(account, customer, request.params.card))
        )
          return reply.code(404).send({ error: 'Card not found' })
        return { ok: true }
      } catch {
        request.log.warn({ event: 'client_card_remove_failed' })
        return reply.code(503).send({ error: 'Payment unavailable' })
      }
    },
  )

  app.get<{ Params: { slug: string } }>(
    '/client/spaces/:slug/appointments',
    { schema: { params: slugParams } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        await connection.query('SELECT luminix.expire_deposit_holds($1)', [scope!.clinicId])
        const pix = await spacePix(connection, scope!.clinicId)
        const { rows } = await connection.query(
          `SELECT a.id, a.starts_at, a.ends_at, a.status, a.booking_source, a.price_cents,
                  a.deposit_cents, a.deposit_status, a.deposit_due_at, a.deposit_disputed_at,
                  a.list_price_cents, a.previous_starts_at, a.rescheduled_at, a.updated_at,
                  a.created_at, a.client_payment_method, ${appointmentRentalDates} AS rental_dates,
                  a.cancellation_origin, a.canceled_at, a.online_payment_status, a.online_payment_due_at,
                  a.online_payment_kind, a.online_payment_cents,
                  (a.client_confirmed_at IS NOT NULL
                    OR (a.reconfirm_starts_at IS DISTINCT FROM a.starts_at AND a.booking_source = 'client')
                    OR EXISTS (
                    SELECT 1 FROM luminix.appointment_links l
                     WHERE l.clinic_id = a.clinic_id AND l.appointment_id = a.id
                       AND l.answer = 'confirmed')) AS presence_confirmed,
                  CASE WHEN a.cancellation_origin IS NOT NULL THEN a.status_note END AS cancel_reason,
                  s.id AS service_id, s.name AS service_name, s.category AS service_category,
                  s.price_type, a.price_agreed_at, a.at_home, a.home_address, a.home_fee_cents, a.proposed_starts_at,
                  p.id AS professional_id, p.display_name AS professional_name,
                  luminix.appointment_paid_cents(a.clinic_id, a.id) AS paid_cents,
                  coalesce(cp.name, sp.name) AS package_name,
                  coalesce(cp.kind, sp.kind) AS package_kind,
                  coalesce(cp.duration_minutes, sp.duration_minutes) AS package_minutes
             FROM luminix.appointments a
             JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
             LEFT JOIN luminix.professionals p ON p.clinic_id = a.clinic_id AND p.id = a.professional_id
             -- The package of the visit: the client's own, or the one asked for at booking.
             LEFT JOIN luminix.client_packages cp
               ON cp.clinic_id = a.clinic_id AND cp.id = a.client_package_id
             LEFT JOIN luminix.service_packages sp
               ON sp.clinic_id = a.clinic_id AND sp.id = a.requested_package_id
            WHERE a.clinic_id = $1 AND a.clinic_client_id = $2
            ORDER BY a.starts_at DESC LIMIT 200`,
          [scope!.clinicId, scope!.clientId],
        )
        const policy = (
          await connection.query(
            `SELECT allow_client_cancellation, cancellation_notice_minutes,
                    rescheduling_notice_minutes, client_instructions,
                    late_change_retention_percent, no_show_retention_percent
               FROM luminix.booking_policies WHERE clinic_id = $1`,
            [scope!.clinicId],
          )
        ).rows[0]
        // Services that ask for a deposit now (ADR-042): marked in the list and at booking.
        const { rows: depositServices } = await connection.query(
          `SELECT id, deposit_percent_override, deposit_fixed_cents FROM luminix.services
            WHERE clinic_id = $1 AND status = 'active' AND luminix.service_requires_deposit($1, id)`,
          [scope!.clinicId],
        )
        const depositPercent = (
          await connection.query(
            'SELECT deposit_percent FROM luminix.booking_policies WHERE clinic_id = $1',
            [scope!.clinicId],
          )
        ).rows[0]?.deposit_percent
        const { rows: vouchers } = await connection.query(
          `SELECT id, discount_type, discount_value, expires_on::text, created_at, service_name
             FROM luminix.client_voucher_notices($1, $2)`,
          [scope!.clinicId, scope!.clientId],
        )
        const { rows: usable } = await connection.query(
          `SELECT id, discount_type, discount_value, expires_on::text, service_id
             FROM luminix.client_vouchers_available($1, $2)`,
          [scope!.clinicId, scope!.clientId],
        )
        // Services this person cannot book (their audience is the other sex).
        const { rows: blocked } = await connection.query(
          `SELECT id FROM luminix.services
            WHERE clinic_id = $1 AND status = 'active' AND audience = $2`,
          [
            scope!.clinicId,
            scope!.sex === 'male' ? 'women' : scope!.sex === 'female' ? 'men' : null,
          ],
        )
        return {
          blockedServiceIds: blocked.map((row) => String(row.id)),
          vouchers: usable.map((row) => ({
            id: row.id,
            type: row.discount_type,
            value: Number(row.discount_value),
            expiresOn: row.expires_on,
            serviceId: row.service_id ?? null,
          })),
          voucherNotices: vouchers.map((row) => {
            const discount =
              row.discount_type === 'percent'
                ? `${row.discount_value}%`
                : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                    Number(row.discount_value) / 100,
                  )
            if (row.discount_type === 'service')
              return {
                id: `voucher-${row.id}`,
                title: 'Você ganhou um serviço grátis',
                body: `${String(row.service_name ?? 'Um serviço')} por conta do espaço, até ${String(row.expires_on).split('-').reverse().join('/')}. Use ao agendar um horário.`,
                at: row.created_at,
              }
            return {
              id: `voucher-${row.id}`,
              title: 'Você recebeu um voucher',
              body: `${discount} de desconto até ${String(row.expires_on).split('-').reverse().join('/')}. Use ao agendar um horário.`,
              at: row.created_at,
            }
          }),
          timezone,
          policy: {
            allowCancellation: policy?.allow_client_cancellation ?? true,
            cancellationNoticeMinutes: policy?.cancellation_notice_minutes ?? 0,
            reschedulingNoticeMinutes: policy?.rescheduling_notice_minutes ?? null,
            instructions: policy?.client_instructions ?? '',
            retention: {
              lateChangePercent: Number(policy?.late_change_retention_percent ?? 0),
              noShowPercent: Number(policy?.no_show_retention_percent ?? 0),
            },
            deposit: depositServices.length
              ? {
                  percent: Number(depositPercent ?? 0),
                  serviceIds: depositServices.map((row) => String(row.id)),
                  amounts: depositServices.map((row) => ({
                    id: String(row.id),
                    percent:
                      row.deposit_percent_override == null
                        ? null
                        : Number(row.deposit_percent_override),
                    cents: row.deposit_fixed_cents == null ? null : Number(row.deposit_fixed_cents),
                  })),
                }
              : null,
          },
          appointments: rows.map((row) => ({
            id: row.id,
            start: localDateTime(new Date(String(row.starts_at)), timezone),
            startsAt: row.starts_at,
            endsAt: row.ends_at,
            status: row.status,
            source: row.booking_source,
            priceCents: row.price_cents,
            // "A partir de" / "Sob consulta": the amount is not final until the space sets it.
            priceType: row.price_type,
            priceAgreed: row.price_agreed_at != null,
            atHome: row.at_home === true,
            homeAddress: row.home_address ?? null,
            // The space suggested another time for a home visit (0099): answer in the app.
            proposedStart: row.proposed_starts_at
              ? localDateTime(new Date(String(row.proposed_starts_at)), timezone)
              : null,
            homeFeeCents: Number(row.home_fee_cents ?? 0),
            listPriceCents: row.list_price_cents,
            previousStartsAt: row.previous_starts_at,
            rescheduledAt: row.rescheduled_at,
            updatedAt: row.updated_at,
            createdAt: row.created_at,
            paymentMethod: row.client_payment_method,
            paid: isPaid(row),
            // Paid in the app (ADR-040): awaiting until the due time, then paid or expired.
            paidCents: Number(row.paid_cents ?? 0),
            // Booked by the space and not confirmed by the client yet (ADR-043).
            presenceConfirmed: row.presence_confirmed === true,
            onlinePayment: row.online_payment_status
              ? {
                  status: row.online_payment_status,
                  dueAt: row.online_payment_due_at ?? null,
                  // Only the deposit, or the whole visit (ADR-042).
                  kind: row.online_payment_kind ?? 'full',
                  amountCents:
                    row.online_payment_cents == null ? null : Number(row.online_payment_cents),
                }
              : null,
            rentalDates: row.rental_dates,
            // The space canceled it because its agenda changed (ADR-035).
            // The space canceled it: its agenda changed or someone canceled it in the panel (0097).
            canceledBySpace:
              row.cancellation_origin === 'schedule_change' || row.cancellation_origin === 'clinic',
            deposit: depositView(row, pix),
            cancelReason: row.cancel_reason ?? null,
            canceledAt: row.canceled_at ?? null,
            service: { id: row.service_id, name: row.service_name, category: row.service_category },
            // A visit of a package: a combo shows its name; its work time may pause at lunch.
            package: row.package_name
              ? {
                  name: String(row.package_name),
                  kind: row.package_kind === 'combo' ? 'combo' : 'sessions',
                  workMinutes: row.package_minutes == null ? null : Number(row.package_minutes),
                }
              : null,
            professional: row.professional_id
              ? { id: row.professional_id, name: row.professional_name }
              : null,
          })),
        }
      }),
  )

  /** The space's Pix for deposits: key, holder (or the space's name) and city of the address. */
  async function spacePix(connection: SqlConnection, clinicId: string) {
    const row = (
      await connection.query(
        `SELECT b.pix_key, b.pix_key_type, coalesce(b.pix_holder_name, c.name) AS holder,
                coalesce(l.city, '') AS city
           FROM luminix.booking_policies b
           JOIN luminix.clinics c ON c.id = b.clinic_id
           LEFT JOIN luminix.locations l ON l.clinic_id = b.clinic_id AND l.is_primary
          WHERE b.clinic_id = $1`,
        [clinicId],
      )
    ).rows[0]
    if (!row?.pix_key) return null
    return {
      keyType: row.pix_key_type as PixKeyType,
      key: String(row.pix_key),
      holder: String(row.holder),
      city: String(row.city),
    }
  }

  /** Deposit of an appointment as the client sees it; the Pix code only while it is owed. */
  function depositView(row: Record<string, unknown>, pix: Awaited<ReturnType<typeof spacePix>>) {
    if (!row.deposit_status) return null
    const status = String(row.deposit_status)
    const cents = Number(row.deposit_cents)
    const owed = status === 'awaiting' || status === 'reported'
    return {
      cents,
      status,
      /** The space looked for the Pix and did not find it. */
      disputed: status === 'awaiting' && Boolean(row.deposit_disputed_at),
      dueAt: row.deposit_due_at,
      pix:
        owed && pix
          ? {
              code: pixCopyPaste({
                ...pix,
                amountCents: cents,
                reference: `LX${String(row.id).replace(/-/g, '').slice(0, 10)}`,
              }),
              key: pix.key,
              keyType: pix.keyType,
              holder: pix.holder,
            }
          : null,
    }
  }

  /** Professionals who can do the service for this person, with their photos. */
  async function professionalsFor(
    connection: SqlConnection,
    scope: Scope,
    serviceId: string,
    /** Home visit (0096): with more than one person attending, only who goes to the client. */
    atHome = false,
  ) {
    const { rows } = await connection.query(
      `SELECT p.id, p.display_name, p.role_name, p.gender, p.audience, ps.audience AS link_audience,
              p.home_visits,
              photo.large_object_key AS photo_key,
              EXISTS (SELECT 1 FROM luminix.professional_services x
                       WHERE x.clinic_id = $1 AND x.service_id = $2) AS service_has_links,
              ps.professional_id IS NOT NULL AS linked
         FROM luminix.professionals p
         LEFT JOIN luminix.professional_services ps
           ON ps.clinic_id = p.clinic_id AND ps.professional_id = p.id AND ps.service_id = $2
         LEFT JOIN luminix.media_assets photo
           ON photo.clinic_id = p.clinic_id AND photo.id = p.photo_asset_id AND photo.status = 'ready'
        WHERE p.clinic_id = $1 AND p.status = 'active' AND p.attends
        ORDER BY lower(p.display_name), p.id`,
      [scope.clinicId, serviceId],
    )
    const serves = (audience: string | null) =>
      !audience ||
      audience === 'all' ||
      !scope.sex ||
      (audience === 'women' ? scope.sex === 'female' : scope.sex === 'male')
    return rows
      .filter(
        (row) =>
          (!row.service_has_links || row.linked) &&
          (!atHome || rows.length <= 1 || row.home_visits === true) &&
          serves(row.audience as string | null) &&
          serves(row.link_audience as string | null),
      )
      .map((row) => {
        let photoUrl: string | null = null
        try {
          photoUrl = row.photo_key ? publicMediaUrl(String(row.photo_key)) : null
        } catch {
          photoUrl = null
        }
        return {
          id: String(row.id),
          name: String(row.display_name),
          role: row.role_name ? String(row.role_name) : null,
          gender: row.gender === 'male' || row.gender === 'female' ? row.gender : null,
          photoUrl,
        }
      })
  }

  /** The only person who attends: the space and she are one thing (same rule as the admin). */
  async function onlyAttendant(connection: SqlConnection, scope: Scope) {
    const rows = await connection.query(
      `SELECT count(*)::integer AS total FROM luminix.professionals
        WHERE clinic_id = $1 AND status = 'active' AND attends`,
      [scope.clinicId],
    )
    return Number(rows.rows[0]?.total) === 1
  }

  /** Free start times on one local day, per professional (key "" = the single clinic agenda). */
  async function freeSlots(
    connection: SqlConnection,
    scope: Scope,
    date: string,
    durationMinutes: number,
    professionalIds: string[],
    ignoreAppointmentId: string | null,
    serviceId: string,
    /** A combo visit may pause over the agenda's breaks (lunch) and go on after them. */
    span = false,
  ) {
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
    // Unpaid deposit holds whose time ran out free their slot first (ADR-037).
    await connection.query('SELECT luminix.expire_deposit_holds($1)', [scope.clinicId])
    const calendar = await connection.query(
      `SELECT luminix.minute_pairs(luminix.booking_rental_hours($1,$2,
          (SELECT client_package_id FROM luminix.appointments WHERE clinic_id=$1 AND id=$4 AND clinic_client_id=$5 AND service_id=$2),$3::date)) AS windows,
              luminix.exclusive_rental_blocks($1, $2, $3::date) AS reserved`,
      [scope.clinicId, serviceId, date, ignoreAppointmentId, scope.clientId],
    )
    const windows = calendar.rows[0]?.windows as [number, number][] | null
    const rentalPeriods = windows?.map(([start, end]) => ({ start: clock(start), end: clock(end) }))
    const deviceMissing = rentalPeriods?.length === 0
    // Dia exclusivo de locação (ADR-035): only the rented device's treatments are offered.
    const reservedForRental = calendar.rows[0]?.reserved === true
    const [override, weekly, professionalDays, policy, busy, closures, ownDates] =
      await Promise.all([
        connection.query(
          'SELECT is_available, periods FROM luminix.schedule_overrides WHERE clinic_id = $1 AND local_date = $2',
          [scope.clinicId, date],
        ),
        connection.query(
          'SELECT is_available, periods FROM luminix.weekly_availability WHERE clinic_id = $1 AND weekday = $2',
          [scope.clinicId, weekday],
        ),
        connection.query(
          `SELECT professional_id, is_available, periods FROM luminix.professional_weekly_availability
          WHERE clinic_id = $1 AND weekday = $2`,
          [scope.clinicId, weekday],
        ),
        connection.query(
          'SELECT booking_notice_minutes, booking_window_days FROM luminix.booking_policies WHERE clinic_id = $1',
          [scope.clinicId],
        ),
        connection.query(
          `SELECT professional_id, starts_at, ends_at FROM luminix.appointments
          WHERE clinic_id = $1 AND status = ANY($2::text[])
            AND starts_at < ($3::date + 2)::timestamptz AND ends_at > ($3::date - 1)::timestamptz
            AND ($4::uuid IS NULL OR id <> $4::uuid)`,
          [scope.clinicId, active, date, ignoreAppointmentId],
        ),
        // Space closures (férias coletivas, luto…) and each professional's leave.
        connection.query(
          `SELECT professional_id FROM luminix.schedule_closures
          WHERE clinic_id = $1 AND $2::date BETWEEN starts_on AND ends_on`,
          [scope.clinicId, date],
        ),
        // A professional's hours for this date only ("Planejar semanas"), over her week.
        connection.query(
          `SELECT professional_id, is_available, periods FROM luminix.professional_schedule_overrides
          WHERE clinic_id = $1 AND local_date = $2`,
          [scope.clinicId, date],
        ),
      ])
    // Machines already in use, whoever the professional is.
    const usage = (
      await connection.query(
        `SELECT resource_id, units, starts_at, ends_at FROM luminix.equipment_usage($1, $2,
           (SELECT client_package_id FROM luminix.appointments
             WHERE clinic_id = $1 AND id = $4 AND clinic_client_id = $5 AND service_id = $2),
           ($3::date - 1)::timestamptz, ($3::date + 2)::timestamptz, $4)`,
        [scope.clinicId, serviceId, date, ignoreAppointmentId, scope.clientId],
      )
    ).rows.map((row) => ({
      id: String(row.resource_id),
      units: Number(row.units),
      from: new Date(String(row.starts_at)).getTime(),
      to: new Date(String(row.ends_at)).getTime(),
    }))
    const machineFull = (from: number, to: number) =>
      usage.some((point) => {
        if (point.from >= to || point.to <= from) return false
        const at = Math.max(point.from, from)
        const inUse = usage.filter((use) => use.id === point.id && use.from <= at && use.to > at)
        return inUse.length >= point.units
      })
    const spaceClosed = closures.rows.some((row) => row.professional_id == null)
    const away = new Set(
      closures.rows
        .filter((row) => row.professional_id != null)
        .map((row) => String(row.professional_id)),
    )
    const soloAttendant = await onlyAttendant(connection, scope)
    const clinicDay = override.rows[0] ?? weekly.rows[0]
    const clinicPeriods = (clinicDay?.is_available ? clinicDay.periods : []) as Period[]
    const notice = Number(policy.rows[0]?.booking_notice_minutes ?? 0)
    const windowDays = Number(policy.rows[0]?.booking_window_days ?? 60)
    const earliest = Date.now() + notice * 60_000
    const today = localDateTime(new Date(), timezone).date
    const last = new Date(Date.parse(`${today}T12:00:00Z`) + windowDays * 86_400_000)
      .toISOString()
      .slice(0, 10)
    const result: Record<string, string[]> = {}
    // Spanned visits only: where each start ends ("HH:MM"), past the break.
    const ends: Record<string, Record<string, string>> = {}
    for (const professionalId of professionalIds) {
      result[professionalId] = []
      if (
        date < today ||
        date > last ||
        spaceClosed ||
        deviceMissing ||
        reservedForRental ||
        away.has(professionalId)
      )
        continue
      const ownDate = ownDates.rows.find((row) => String(row.professional_id) === professionalId)
      const own = professionalDays.rows.find(
        (row) => String(row.professional_id) === professionalId,
      )
      // The professional's week narrows the clinic day; a clinic closure (holiday) closes all.
      // A date of her own always stays inside the space's hours for that day.
      const periods = !professionalId
        ? clinicPeriods
        : ownDate
          ? intersect(clinicPeriods, (ownDate.is_available ? ownDate.periods : []) as Period[])
          : override.rows[0]
            ? onSpaceDay(clinicPeriods, own, weekly.rows[0], soloAttendant)
            : own
              ? own.is_available
                ? (own.periods as Period[])
                : []
              : clinicPeriods
      const taken = busy.rows.filter(
        (row) => !professionalId || String(row.professional_id) === professionalId,
      )
      const open = rentalPeriods ? intersect(periods, rentalPeriods) : periods
      // A combo may start at any time and pause over the break when it does not fit before it.
      const spanning = span
      const seen = new Set<number>()
      for (const period of open)
        for (
          let start = minutes(period.start);
          spanning ? start < minutes(period.end) : start + durationMinutes <= minutes(period.end);
          start += slotStepMinutes
        ) {
          if (seen.has(start)) continue
          seen.add(start)
          const finish = spanning
            ? spannedVisitEnd(open, start, durationMinutes)
            : start + durationMinutes
          if (finish === null) break
          const startsAt = zonedLocalToUtc(`${date}T${clock(start)}`, timezone)
          if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() < earliest) continue
          const endsAt = startsAt.getTime() + (finish - start) * 60_000
          const clash = taken.some(
            (row) =>
              new Date(String(row.starts_at)).getTime() < endsAt &&
              new Date(String(row.ends_at)).getTime() > startsAt.getTime(),
          )
          if (clash || machineFull(startsAt.getTime(), endsAt)) continue
          result[professionalId].push(clock(start))
          if (finish - start !== durationMinutes)
            (ends[professionalId] ??= {})[clock(start)] = clock(finish)
        }
      result[professionalId].sort()
    }
    return { slots: result, ends, lastDate: last, deviceMissing }
  }

  async function acceptsInApp(connection: SqlConnection, scope: Scope) {
    const row = (
      await connection.query(
        'SELECT accept_in_app FROM luminix.payment_preferences WHERE clinic_id = $1',
        [scope.clinicId],
      )
    ).rows[0]
    return row?.accept_in_app === true
  }

  /**
   * The deposit a booking of this service asks for right now (ADR-042): the share of the
   * current price (promotion included, same rule as the frozen price) and how it can be paid.
   */
  async function depositOffer(connection: SqlConnection, scope: Scope, serviceId: string) {
    const row = (
      await connection.query(
        `SELECT luminix.service_requires_deposit($1, $2) AS needed,
                luminix.clinic_online_ready($1) AS online,
                b.pix_key IS NOT NULL AS pix,
                coalesce(s.deposit_percent_override, b.deposit_percent) AS deposit_percent,
                s.deposit_fixed_cents
           FROM luminix.booking_policies b
           LEFT JOIN luminix.services s ON s.clinic_id = b.clinic_id AND s.id = $2
          WHERE b.clinic_id = $1`,
        [scope.clinicId, serviceId],
      )
    ).rows[0]
    if (row?.needed !== true) return null
    return {
      percent: row.deposit_fixed_cents == null ? Number(row.deposit_percent) : null,
      cents: row.deposit_fixed_cents == null ? null : Number(row.deposit_fixed_cents),
      online: row.online === true,
      pix: row.pix === true,
    }
  }

  /** Length of one visit of a combo package, when it has one (null: the service's own). */
  async function packageVisitMinutes(connection: SqlConnection, scope: Scope, packageId: string) {
    const row = (
      await connection.query(
        `SELECT duration_minutes FROM luminix.service_packages
          WHERE clinic_id = $1 AND id = $2 AND status = 'active' AND kind = 'combo'`,
        [scope.clinicId, packageId],
      )
    ).rows[0]
    return row?.duration_minutes == null ? null : Number(row.duration_minutes)
  }

  /** Length of one visit of a combo she already has (null: the service's own). */
  async function ownedVisitMinutes(connection: SqlConnection, scope: Scope, ownedId: string) {
    const row = (
      await connection.query(
        `SELECT duration_minutes FROM luminix.client_packages
          WHERE clinic_id = $1 AND id = $2 AND clinic_client_id = $3 AND kind = 'combo'`,
        [scope.clinicId, ownedId, scope.clientId],
      )
    ).rows[0]
    return row?.duration_minutes == null ? null : Number(row.duration_minutes)
  }

  /** Work minutes of a combo visit already booked (null: not a combo, its own length stays). */
  async function appointmentComboMinutes(
    connection: SqlConnection,
    scope: Scope,
    appointmentId: string,
  ) {
    const row = (
      await connection.query(
        `SELECT p.duration_minutes FROM luminix.appointments a
           JOIN luminix.service_packages p ON p.clinic_id = a.clinic_id AND p.id = coalesce(
             a.requested_package_id,
             (SELECT cp.package_id FROM luminix.client_packages cp
               WHERE cp.clinic_id = a.clinic_id AND cp.id = a.client_package_id))
          WHERE a.clinic_id = $1 AND a.id = $2 AND a.clinic_client_id = $3 AND p.kind = 'combo'`,
        [scope.clinicId, appointmentId, scope.clientId],
      )
    ).rows[0]
    return row?.duration_minutes == null ? null : Number(row.duration_minutes)
  }

  /** A rented device linked to the service (its rental days open the client agenda). */
  async function hasDevice(connection: SqlConnection, scope: Scope, serviceId: string) {
    const result = await connection.query(
      `SELECT 1 FROM luminix.service_resources sr
         JOIN luminix.resources r ON r.clinic_id = sr.clinic_id AND r.id = sr.resource_id
        WHERE sr.clinic_id = $1 AND sr.service_id = $2 AND r.type = 'equipment'
          AND r.status = 'active' LIMIT 1`,
      [scope.clinicId, serviceId],
    )
    return result.rows.length > 0
  }

  async function serviceFor(connection: SqlConnection, scope: Scope, serviceId: string) {
    return (
      await connection.query(
        `SELECT id, name, duration_minutes, booking_mode, price_type FROM luminix.services
          WHERE clinic_id = $1 AND id = $2 AND status = 'active'`,
        [scope.clinicId, serviceId],
      )
    ).rows[0]
  }

  // Packages the space sells (sessions of one service, or a combo), shown in "Serviços". The
  // team sells them at the space; the client sees what exists and asks for it.
  app.get<{ Params: { slug: string } }>(
    '/client/spaces/:slug/packages',
    { schema: { params: slugParams } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        const [packages, items] = await Promise.all([
          connection.query(
            `SELECT p.id, p.name, p.kind, p.sessions, p.price_cents, p.validity_days, p.duration_minutes
               FROM luminix.service_packages p
              WHERE p.clinic_id = $1 AND p.status = 'active'
                AND NOT EXISTS (
                  SELECT 1 FROM luminix.service_package_items i
                    JOIN luminix.services s ON s.clinic_id = i.clinic_id AND s.id = i.service_id
                   WHERE i.clinic_id = p.clinic_id AND i.package_id = p.id AND s.status <> 'active')
              ORDER BY p.price_cents, lower(p.name), p.id LIMIT 60`,
            [scope!.clinicId],
          ),
          connection.query(
            `SELECT i.package_id, i.service_id, i.sessions, s.name, s.price_cents, s.price_type
               FROM luminix.service_package_items i
               JOIN luminix.services s ON s.clinic_id = i.clinic_id AND s.id = i.service_id
              WHERE i.clinic_id = $1 ORDER BY i.package_id, i.position, i.service_id`,
            [scope!.clinicId],
          ),
        ])
        // Packages only women (or men) can use, told before she gives one.
        const audiences = await connection.query(
          `SELECT id, luminix.gift_audience(clinic_id, id, NULL) AS audience
             FROM luminix.service_packages WHERE clinic_id = $1 AND status = 'active'`,
          [scope!.clinicId],
        )
        const options = (
          await connection.query('SELECT * FROM luminix.package_payment_options($1)', [
            scope!.clinicId,
          ])
        ).rows[0]
        return {
          // Where a package can be paid now (ADR-044): at the space and/or in the app.
          payment: {
            clinic: options?.clinic === true,
            app: options?.app === true,
            // The space may have turned gifts off.
            gifts:
              (await connection.query('SELECT luminix.gifts_enabled($1) AS ok', [scope!.clinicId]))
                .rows[0]?.ok === true,
            // Gifts paid to the space's own Pix, when payments in the app are off.
            giftPix:
              (await connection.query('SELECT luminix.gift_pix_ready($1) AS ok', [scope!.clinicId]))
                .rows[0]?.ok === true,
          },
          packages: packages.rows.map((row) => {
            const audience = audiences.rows.find((item) => String(item.id) === String(row.id))
            const own = items.rows.filter((item) => String(item.package_id) === String(row.id))
            // What the same sessions cost one by one, when every service has a fixed price.
            const single = own.every((item) => item.price_type === 'fixed')
              ? own.reduce((sum, item) => sum + Number(item.price_cents) * Number(item.sessions), 0)
              : null
            return {
              id: String(row.id),
              name: String(row.name),
              kind: row.kind === 'combo' ? 'combo' : 'sessions',
              sessions: Number(row.sessions),
              priceCents: Number(row.price_cents),
              validityDays: row.validity_days == null ? null : Number(row.validity_days),
              // One visit of a combo (all its services together); null: each service's own.
              durationMinutes:
                row.kind === 'combo' && row.duration_minutes != null
                  ? Number(row.duration_minutes)
                  : null,
              singleCents: single && single > Number(row.price_cents) ? single : null,
              audience: audience?.audience ? String(audience.audience) : null,
              items: own.map((item) => ({
                serviceId: String(item.service_id),
                name: String(item.name),
                sessions: Number(item.sessions),
              })),
            }
          }),
        }
      }),
  )

  // Days the agenda opens inside the space's booking window (7 to 365 days ahead), for the
  // client's calendar. Same day rules as `freeSlots`, without the per-slot work: a listed day
  // may still be full; an unlisted one never has a time.
  async function openDays(
    connection: SqlConnection,
    scope: Scope,
    query: { serviceId: string; home?: '1' },
    reply: FastifyReply,
  ) {
    const service = await serviceFor(connection, scope, query.serviceId)
    if (!service) return reply.code(404).send({ error: 'Service unavailable' })
    const team = await professionalsFor(connection, scope, String(service.id), query.home === '1')
    const professionals = team.map((item) => item.id)
    const today = localDateTime(new Date(), timezone).date
    const policy = await connection.query(
      'SELECT booking_window_days FROM luminix.booking_policies WHERE clinic_id = $1',
      [scope.clinicId],
    )
    const windowDays = Number(policy.rows[0]?.booking_window_days ?? 60)
    const last = new Date(Date.parse(`${today}T12:00:00Z`) + windowDays * 86_400_000)
      .toISOString()
      .slice(0, 10)
    const [overrides, weekly, professionalWeeks, closures, professionalDates] = await Promise.all([
      connection.query(
        `SELECT to_char(local_date, 'YYYY-MM-DD') AS day, is_available, periods
                 FROM luminix.schedule_overrides
                WHERE clinic_id = $1 AND local_date BETWEEN $2::date AND $3::date`,
        [scope.clinicId, today, last],
      ),
      connection.query(
        'SELECT weekday, is_available, periods FROM luminix.weekly_availability WHERE clinic_id = $1',
        [scope.clinicId],
      ),
      connection.query(
        `SELECT professional_id, weekday, is_available, periods
                 FROM luminix.professional_weekly_availability WHERE clinic_id = $1`,
        [scope.clinicId],
      ),
      connection.query(
        `SELECT professional_id, to_char(starts_on, 'YYYY-MM-DD') AS starts_on,
                      to_char(ends_on, 'YYYY-MM-DD') AS ends_on
                 FROM luminix.schedule_closures
                WHERE clinic_id = $1 AND ends_on >= $2::date AND starts_on <= $3::date`,
        [scope.clinicId, today, last],
      ),
      connection.query(
        `SELECT professional_id, to_char(local_date, 'YYYY-MM-DD') AS day, is_available, periods
                 FROM luminix.professional_schedule_overrides
                WHERE clinic_id = $1 AND local_date BETWEEN $2::date AND $3::date`,
        [scope.clinicId, today, last],
      ),
    ])
    const soloAttendant = await onlyAttendant(connection, scope)
    const open = (row: { is_available?: unknown; periods?: unknown } | undefined) =>
      (row?.is_available ? row.periods : []) as Period[]
    const days: string[] = []
    for (let cursor = Date.parse(`${today}T12:00:00Z`); ; cursor += 86_400_000) {
      const day = new Date(cursor).toISOString().slice(0, 10)
      if (day > last) break
      const weekday = new Date(cursor).getUTCDay()
      const closed = closures.rows.filter(
        (row) => String(row.starts_on) <= day && String(row.ends_on) >= day,
      )
      if (closed.some((row) => row.professional_id == null)) continue
      const override = overrides.rows.find((row) => row.day === day)
      const clinicPeriods = open(
        override ?? weekly.rows.find((row) => Number(row.weekday) === weekday),
      )
      const works = (professionalId: string) => {
        if (closed.some((row) => String(row.professional_id) === professionalId)) return false
        const ownDate = professionalDates.rows.find(
          (row) => row.day === day && String(row.professional_id) === professionalId,
        )
        const own = professionalWeeks.rows.find(
          (row) =>
            Number(row.weekday) === weekday && String(row.professional_id) === professionalId,
        )
        const periods = ownDate
          ? intersect(clinicPeriods, open(ownDate))
          : override
            ? onSpaceDay(
                clinicPeriods,
                own,
                weekly.rows.find((row) => Number(row.weekday) === weekday),
                soloAttendant,
              )
            : own
              ? open(own)
              : clinicPeriods
        return periods.length > 0
      }
      if (professionals.length ? professionals.some(works) : clinicPeriods.length > 0)
        days.push(day)
    }
    return { today, lastDate: last, days, professionals: team }
  }

  const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()

  /** Home visit of a service (0095), or null; `booked`: the visit being moved is at home. */
  async function homeOffer(
    connection: SqlConnection,
    scope: Scope,
    serviceId: string,
    appointmentId: string | null,
  ) {
    const row = (
      await connection.query(
        `SELECT p.home_fee_cents, p.home_days,
                EXISTS (SELECT 1 FROM luminix.appointments a WHERE a.clinic_id = p.clinic_id
                  AND a.id = $3::uuid AND a.clinic_client_id = $4 AND a.at_home) AS booked
           FROM luminix.clinic_profiles p
           JOIN luminix.services s ON s.clinic_id = p.clinic_id AND s.id = $2
          WHERE p.clinic_id = $1 AND p.home_service AND s.home_available`,
        [scope.clinicId, serviceId, appointmentId, scope.clientId],
      )
    ).rows[0]
    if (!row) return null
    return {
      feeCents: Number(row.home_fee_cents),
      days: ((row.home_days ?? []) as unknown[]).map(Number),
      booked: row.booked === true,
    }
  }

  async function availability(
    connection: SqlConnection,
    scope: Scope,
    query: { serviceId: string; date: string; ignore?: string; packageId?: string; home?: '1' },
    reply: FastifyReply,
  ) {
    const service = await serviceFor(connection, scope, query.serviceId)
    if (
      !service ||
      (service.booking_mode === 'manual_release' &&
        !(await hasDevice(connection, scope, String(service.id))))
    )
      return reply.code(404).send({ error: 'Service unavailable' })
    const moving = query.ignore
      ? (
          await connection.query(
            `SELECT extract(epoch FROM (ends_at - starts_at))/60 AS duration FROM luminix.appointments
            WHERE clinic_id=$1 AND clinic_client_id=$2 AND service_id=$3 AND id=$4`,
            [scope.clinicId, scope.clientId, service.id, query.ignore],
          )
        ).rows[0]
      : null
    if (query.ignore && !moving) return reply.code(404).send({ error: 'Appointment not found' })
    // A combo visit lasts what the package says (all its services in one visit, ADR-044).
    const comboMinutes = query.ignore
      ? await appointmentComboMinutes(connection, scope, query.ignore)
      : query.packageId
        ? await packageVisitMinutes(connection, scope, query.packageId)
        : null
    const durationMinutes = Number(comboMinutes ?? moving?.duration ?? service.duration_minutes)
    const home = await homeOffer(connection, scope, String(service.id), query.ignore ?? null)
    // A home visit only on the days the space goes out (also when moving one).
    const atHome = query.home === '1' || home?.booked === true
    const professionals = await professionalsFor(connection, scope, String(service.id), atHome)
    const homeClosed = atHome && !home?.days.includes(weekdayOf(query.date))
    const { slots, ends, lastDate } = await freeSlots(
      connection,
      scope,
      query.date,
      durationMinutes,
      professionals.length ? professionals.map((item) => item.id) : [''],
      query.ignore ?? null,
      String(service.id),
      comboMinutes !== null,
    )
    // Pix/card only when the space turned on payments in the app.
    // Switch on AND account approved (ADR-041), so the client never picks a dead option.
    const inAppPayments =
      (await connection.query('SELECT luminix.clinic_online_ready($1) AS ready', [scope.clinicId]))
        .rows[0]?.ready === true
    return {
      date: query.date,
      lastDate,
      durationMinutes,
      // At home the space always approves first (0096).
      bookingMode: atHome ? 'request' : service.booking_mode,
      // 0 or 1 professional: the agenda is chosen for the client, no picker.
      choose: professionals.length > 1,
      // At home nothing is charged before the space approves (0099).
      inAppPayments: inAppPayments && !atHome,
      // Service with a deposit (ADR-042): paid in the app or by the space's own Pix.
      deposit: moving || atHome ? null : await depositOffer(connection, scope, String(service.id)),
      professionals,
      // How long before the visit she can still cancel with no cost (this service's rule).
      cancelNoticeMinutes: Number(
        (
          await connection.query(
            'SELECT coalesce(luminix.client_change_deadline_minutes($1, $2), 0) AS minutes',
            [scope.clinicId, service.id],
          )
        ).rows[0]?.minutes ?? 0,
      ),
      slots: homeClosed
        ? Object.fromEntries(Object.keys(slots).map((key) => [key, [] as string[]]))
        : slots,
      // Service also done at the client's home: fee and weekdays.
      home,
      // Combo times that pause over the break: when each one ends.
      ends,
    }
  }

  // Site booking (0083): a visitor browses days and times before signing in. Only published,
  // active spaces; nothing about any client is read (a nil client id matches no record).
  const visitorReads = new Map<string, { count: number; until: number }>()
  async function asVisitor<T>(
    request: FastifyRequest,
    reply: FastifyReply,
    clinicSlug: string,
    work: (connection: SqlConnection, scope: Scope) => Promise<T>,
  ) {
    const now = Date.now()
    for (const [key, value] of visitorReads) if (value.until <= now) visitorReads.delete(key)
    const current = visitorReads.get(request.ip)
    if ((current?.count ?? 0) >= 90 || (!current && visitorReads.size >= 10_000))
      return reply.code(429).header('Retry-After', '60').send({ error: 'Too many requests' })
    visitorReads.set(request.ip, {
      count: (current?.count ?? 0) + 1,
      until: current?.until ?? now + 60_000,
    })
    if (!pool) return reply.code(503).send({ error: 'Client area unavailable' })
    const connection = await pool.connect()
    let discard = false
    try {
      await connection.query('BEGIN')
      const found = (
        await connection.query('SELECT luminix.public_booking_clinic($1) AS id', [clinicSlug])
      ).rows[0]?.id
      if (!found) {
        await connection.query('ROLLBACK')
        return reply.code(404).send({ error: 'Space unavailable' })
      }
      const scope: Scope = {
        clinicId: String(found),
        clientId: '00000000-0000-0000-0000-000000000000',
        sex: null,
        recordProblem: null,
        hidden: [],
      }
      await connection.query("SELECT set_config('luminix.clinic_id', $1, true)", [scope.clinicId])
      const result = await work(connection, scope)
      await connection.query('COMMIT')
      return result
    } catch (error) {
      try {
        await connection.query('ROLLBACK')
      } catch {
        discard = true
      }
      const failure = sqlFailure(error)
      if (failure) return reply.code(failure.status).send({ error: failure.error })
      request.log.warn({ event: 'visitor_booking_read_failed' }, 'Visitor booking read failed')
      return reply.code(503).send({ error: 'Client area unavailable' })
    } finally {
      connection.release(discard)
    }
  }
  app.get<{ Params: { slug: string }; Querystring: { serviceId: string } }>(
    '/client/public/:slug/open-days',
    {
      schema: {
        params: slugParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['serviceId'],
          properties: { serviceId: { type: 'string', pattern: uuid } },
        },
      },
    },
    async (request, reply) =>
      asVisitor(request, reply, request.params.slug, (connection, scope) =>
        openDays(connection, scope, request.query, reply),
      ),
  )
  app.get<{
    Params: { slug: string }
    Querystring: { serviceId: string; date: string; home?: '1' }
  }>(
    '/client/public/:slug/availability',
    {
      schema: {
        params: slugParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['serviceId', 'date'],
          properties: {
            serviceId: { type: 'string', pattern: uuid },
            date: { type: 'string', pattern: ymd },
            home: { type: 'string', enum: ['1'] },
          },
        },
      },
    },
    async (request, reply) =>
      asVisitor(request, reply, request.params.slug, (connection, scope) =>
        availability(connection, scope, request.query, reply),
      ),
  )

  app.get<{ Params: { slug: string }; Querystring: { serviceId: string; home?: '1' } }>(
    '/client/spaces/:slug/open-days',
    {
      schema: {
        params: slugParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['serviceId'],
          properties: {
            serviceId: { type: 'string', pattern: uuid },
            home: { type: 'string', enum: ['1'] },
          },
        },
      },
    },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, (connection, scope) =>
        openDays(connection, scope!, request.query, reply),
      ),
  )

  app.get<{
    Params: { slug: string }
    Querystring: {
      serviceId: string
      date: string
      ignore?: string
      packageId?: string
      home?: '1'
    }
  }>(
    '/client/spaces/:slug/availability',
    {
      schema: {
        params: slugParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['serviceId', 'date'],
          properties: {
            serviceId: { type: 'string', pattern: uuid },
            date: { type: 'string', pattern: ymd },
            ignore: { type: 'string', pattern: uuid },
            packageId: { type: 'string', pattern: uuid },
            home: { type: 'string', enum: ['1'] },
          },
        },
      },
    },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, (connection, scope) =>
        availability(connection, scope!, request.query, reply),
      ),
  )

  app.post<{
    Params: { slug: string }
    Body: {
      serviceId: string
      professionalId?: string
      localStartsAt: string
      paymentMethod: 'local' | 'pix' | 'card'
      /** The app shows the space's Pix code for the deposit (ADR-037). */
      deposit?: 'pix'
      /** In the app (Pix/card): the whole visit, or only the deposit of a service with one. */
      payAmount?: 'full' | 'deposit'
      /** First session of this package (ADR-044); paid in the app or at the space. */
      packageId?: string
      /** A package she already has (0106): uses one session, nothing charged. */
      ownedPackageId?: string
      /** The phone app: Stripe sends her back into the app, not to the site. */
      returnTo?: 'app'
      /** Her voucher, discounted from this booking. */
      voucherId?: string
      homeAddress?: string
      /** The point picked in the address search (0098). */
      homeLat?: number
      homeLng?: number
    }
  }>(
    '/client/spaces/:slug/appointments',
    {
      bodyLimit: 2048,
      schema: {
        params: slugParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['serviceId', 'localStartsAt', 'paymentMethod'],
          properties: {
            serviceId: { type: 'string', pattern: uuid },
            professionalId: { type: 'string', pattern: uuid },
            localStartsAt: { type: 'string', pattern: localStart },
            paymentMethod: { type: 'string', enum: ['local', 'pix', 'card'] },
            deposit: { type: 'string', enum: ['pix'] },
            payAmount: { type: 'string', enum: ['full', 'deposit'] },
            packageId: { type: 'string', pattern: uuid },
            // A package she already has (0106): the visit uses one of its sessions, no charge.
            ownedPackageId: { type: 'string', pattern: uuid },
            returnTo: { type: 'string', enum: ['app'] },
            voucherId: { type: 'string', pattern: uuid },
            // Home visit (0095): the address makes it one.
            homeAddress: { type: 'string', minLength: 8, maxLength: 240 },
            homeLat: { type: 'number', minimum: -90, maximum: 90 },
            homeLng: { type: 'number', minimum: -180, maximum: 180 },
          },
          dependencies: { homeLat: ['homeAddress', 'homeLng'], homeLng: ['homeLat'] },
        },
      },
    },
    async (request, reply) => {
      const online = request.body.paymentMethod !== 'local'
      // At home nothing is charged before the space approves (0099): paid at the visit.
      if (online && request.body.homeAddress !== undefined)
        return reply.code(409).send({ error: 'Pay after approval' })
      const packageId = request.body.packageId ?? null
      const ownedPackageId = request.body.ownedPackageId ?? null
      // An own package is already paid: booked at the space's agenda, nothing charged now.
      if (
        ownedPackageId &&
        (online || packageId || request.body.homeAddress !== undefined || request.body.payAmount)
      )
        return reply.code(400).send({ error: 'Invalid request' })
      const voucherId = request.body.voucherId ?? null
      if (voucherId && (packageId || ownedPackageId))
        return reply.code(400).send({ error: 'Invalid request' })
      const onlineDeposit = online && request.body.payAmount === 'deposit'
      if ((!online || packageId) && request.body.payAmount === 'deposit')
        return reply.code(400).send({ error: 'Payment unavailable' })
      let account: string | null = null
      const provider = online ? payments() : null
      if (online) {
        // 1) Before holding a slot: the space must have a ready Stripe account (outside SQL).
        if (!provider) return reply.code(503).send({ error: 'Payment unavailable' })
        let connect
        let context
        try {
          connect = dependencies.connectProvider ?? createConnectProvider()
          context = await connect.context()
        } catch {
          return reply.code(503).send({ error: 'Payment unavailable' })
        }
        const found = (await asClient(
          request,
          reply,
          request.params.slug,
          async (connection, scope) =>
            (
              await connection.query(
                'SELECT luminix.clinic_online_account($1, $2, $3) AS account',
                [scope!.clinicId, context.platformAccountId, context.livemode],
              )
            ).rows[0]?.account ?? null,
        )) as string | null
        if (reply.sent) return found
        if (!found) return reply.code(409).send({ error: 'Payment unavailable' })
        account = found
        try {
          if (!connectReady(await connect.status(account)))
            return reply.code(409).send({ error: 'Payment unavailable' })
        } catch {
          return reply.code(503).send({ error: 'Payment unavailable' })
        }
      }
      // 2) Book (and hold, when paying in the app) in one short transaction.
      const booked = (await asClient(
        request,
        reply,
        request.params.slug,
        async (connection, scope) => {
          // Space without a valid plan (ADR-039): its page stays up, new bookings pause.
          const access = await connection.query(
            "SELECT luminix.clinic_access_state($1::uuid)->>'state' AS state",
            [scope!.clinicId],
          )
          if (access.rows[0]?.state === 'read_only')
            return reply.code(409).send({ error: 'Booking paused' })
          if (scope!.recordProblem) return reply.code(409).send({ error: scope!.recordProblem })
          if (request.body.paymentMethod !== 'local' && !(await acceptsInApp(connection, scope!)))
            return reply.code(400).send({ error: 'Payment unavailable' })
          const service = await serviceFor(connection, scope!, request.body.serviceId)
          if (!service) return reply.code(400).send({ error: 'Service unavailable' })
          // A package is paid as a whole (at the space or in the app): no deposit for it.
          const needsDeposit =
            !packageId &&
            !ownedPackageId &&
            request.body.homeAddress === undefined &&
            (
              await connection.query('SELECT luminix.service_requires_deposit($1, $2) AS needed', [
                scope!.clinicId,
                service.id,
              ])
            ).rows[0]?.needed === true
          if (packageId) {
            const options = (
              await connection.query('SELECT * FROM luminix.package_payment_options($1)', [
                scope!.clinicId,
              ])
            ).rows[0]
            if (online ? options?.app !== true : options?.clinic !== true)
              return reply.code(409).send({ error: 'Package payment unavailable' })
          }
          // An app that cannot show the Pix code must not hold a slot the client cannot pay.
          // Paying in the app (the deposit or the full price) covers it (ADR-042); the space's
          // own Pix only works when it has a key.
          const pix = needsDeposit && !online ? await spacePix(connection, scope!.clinicId) : null
          // With a voucher the visit may end up free: checked again after the discount.
          const missingPix = needsDeposit && !online && (request.body.deposit !== 'pix' || !pix)
          if (missingPix && !voucherId) return reply.code(409).send({ error: 'Deposit required' })
          if (onlineDeposit && !needsDeposit)
            return reply.code(400).send({ error: 'Payment unavailable' })
          // "A combinar" and "a partir de": the clinic sets the amount at the visit, so these are
          // paid only at the clinic (no in-app charge of an amount that is not known yet).
          // "A partir de" is the exception for its deposit: it is a share of the starting price.
          if (
            request.body.paymentMethod !== 'local' &&
            service.price_type !== 'fixed' &&
            !(service.price_type === 'from' && onlineDeposit)
          )
            return reply.code(400).send({ error: 'Pay at the clinic' })
          const homeAddress = request.body.homeAddress?.trim()
          // No studio (0186): a single visit only happens at the client's home.
          if (homeAddress === undefined && !packageId && !ownedPackageId) {
            const studioless = await connection.query(
              'SELECT 1 FROM luminix.clinic_profiles WHERE clinic_id = $1 AND home_service AND home_only',
              [scope!.clinicId],
            )
            if (studioless.rows.length) return reply.code(409).send({ error: 'Home only' })
          }
          if (homeAddress !== undefined) {
            // Packages are sold and done at the space.
            const home = packageId
              ? null
              : await homeOffer(connection, scope!, String(service.id), null)
            if (!home?.days.includes(weekdayOf(request.body.localStartsAt.slice(0, 10))))
              return reply.code(409).send({ error: 'Home service unavailable' })
          }
          const comboMinutes = packageId
            ? await packageVisitMinutes(connection, scope!, packageId)
            : ownedPackageId
              ? await ownedVisitMinutes(connection, scope!, ownedPackageId)
              : null
          const visitMinutes = Number(comboMinutes ?? service.duration_minutes)
          const professionals = await professionalsFor(
            connection,
            scope!,
            String(service.id),
            homeAddress !== undefined,
          )
          if (homeAddress !== undefined && !professionals.length)
            return reply.code(409).send({ error: 'Home service unavailable' })
          const date = request.body.localStartsAt.slice(0, 10)
          const time = request.body.localStartsAt.slice(11)
          // Without a choice (or with one professional) the first free agenda takes the booking.
          const candidates = !professionals.length
            ? ['']
            : request.body.professionalId
              ? professionals.some((item) => item.id === request.body.professionalId)
                ? [request.body.professionalId]
                : []
              : professionals.map((item) => item.id)
          if (!candidates.length) return reply.code(400).send({ error: 'Professional unavailable' })
          const { slots, ends, deviceMissing } = await freeSlots(
            connection,
            scope!,
            date,
            visitMinutes,
            candidates,
            null,
            String(service.id),
            comboMinutes !== null,
          )
          if (deviceMissing) return reply.code(409).send({ error: 'Service unavailable' })
          const professionalId = candidates.find((id) => slots[id]?.includes(time))
          if (professionalId === undefined) return reply.code(409).send({ error: 'Slot taken' })
          const startsAt = zonedLocalToUtc(request.body.localStartsAt, timezone)
          // A combo that pauses over the break ends after it (the break stays in the visit).
          const pausedEnd = ends[professionalId]?.[time]
          const endsAt = pausedEnd
            ? zonedLocalToUtc(`${date}T${pausedEnd}`, timezone)
            : new Date(startsAt.getTime() + visitMinutes * 60_000)
          const id = (
            await connection.query(
              'SELECT luminix.client_book_appointment($1, $2, $3, $4, $5, $6, $7) AS id',
              [
                scope!.clinicId,
                scope!.clientId,
                service.id,
                professionalId || null,
                startsAt.toISOString(),
                endsAt.toISOString(),
                request.body.paymentMethod,
              ],
            )
          ).rows[0]?.id
          // Before any hold: the travel fee is part of what is charged.
          if (homeAddress !== undefined)
            await connection.query('SELECT luminix.client_set_home_visit($1, $2, $3, $4)', [
              scope!.clinicId,
              scope!.clientId,
              id,
              homeAddress,
            ])
          if (homeAddress !== undefined && request.body.homeLat !== undefined)
            await connection.query('SELECT luminix.client_set_home_point($1, $2, $3, $4, $5)', [
              scope!.clinicId,
              scope!.clientId,
              id,
              request.body.homeLat,
              request.body.homeLng,
            ])
          if (packageId)
            await connection.query('SELECT luminix.client_request_package($1, $2, $3, $4)', [
              scope!.clinicId,
              scope!.clientId,
              id,
              packageId,
            ])
          if (ownedPackageId)
            await connection.query('SELECT luminix.client_use_own_package($1, $2, $3, $4)', [
              scope!.clinicId,
              scope!.clientId,
              id,
              ownedPackageId,
            ])
          // Before any hold: deposit and payment are charged on the discounted price.
          if (voucherId) {
            const left = Number(
              (
                await connection.query(
                  'SELECT luminix.client_redeem_voucher($1, $2, $3, $4) AS left_cents',
                  [scope!.clinicId, scope!.clientId, id, voucherId],
                )
              ).rows[0]?.left_cents,
            )
            // Thrown, not replied: the booking is rolled back with it.
            if (online && left < 50) throw new Error('Voucher covers the visit')
            if (left > 0 && missingPix) throw new Error('Voucher deposit required')
          }
          if (online) {
            const hold = (
              packageId
                ? await connection.query(
                    'SELECT * FROM luminix.client_hold_for_package_payment($1, $2, $3, 35)',
                    [scope!.clinicId, scope!.clientId, id],
                  )
                : await connection.query(
                    'SELECT * FROM luminix.client_hold_for_online_payment($1, $2, $3, 35, $4)',
                    [scope!.clinicId, scope!.clientId, id, onlineDeposit],
                  )
            ).rows[0]
            const packageName = packageId
              ? String(
                  (
                    await connection.query(
                      'SELECT name FROM luminix.service_packages WHERE clinic_id = $1 AND id = $2',
                      [scope!.clinicId, packageId],
                    )
                  ).rows[0]?.name ?? '',
                )
              : null
            return {
              online: {
                id: String(id),
                kind: packageId
                  ? ('package' as const)
                  : onlineDeposit
                    ? ('deposit' as const)
                    : ('full' as const),
                packageName,
                clinicId: scope!.clinicId,
                clientId: scope!.clientId,
                amount: Number(hold.amount_cents),
                dueAt: new Date(String(hold.due_at)),
                service: String(service.name),
                clinicName: String(
                  (
                    await connection.query('SELECT name FROM luminix.clinics WHERE id = $1', [
                      scope!.clinicId,
                    ])
                  ).rows[0]?.name ?? '',
                ),
              },
            }
          }
          if (needsDeposit) {
            const hold = (
              await connection.query('SELECT * FROM luminix.client_hold_for_deposit($1, $2, $3)', [
                scope!.clinicId,
                scope!.clientId,
                id,
              ])
            ).rows[0]
            if (hold) {
              return reply.code(201).send({
                id,
                status: 'scheduled',
                deposit: depositView(
                  {
                    id,
                    deposit_cents: hold.deposit_cents,
                    deposit_status: 'awaiting',
                    deposit_due_at: hold.deposit_due_at,
                  },
                  pix,
                ),
              })
            }
          }
          return reply.code(201).send({
            id,
            status:
              service.booking_mode !== 'request' && homeAddress === undefined
                ? 'confirmed'
                : 'scheduled',
            deposit: null,
          })
        },
      )) as
        | {
            online?: {
              id: string
              kind: 'full' | 'deposit' | 'package'
              packageName: string | null
              clinicId: string
              clientId: string
              amount: number
              dueAt: Date
              service: string
              clinicName: string
            }
          }
        | undefined
      if (reply.sent || !booked?.online || !provider || !account) return booked
      const hold = booked.online
      const release = () =>
        asClient(request, reply, request.params.slug, async (connection, scope) => {
          await connection.query('SELECT luminix.client_release_online_hold($1, $2, $3)', [
            scope!.clinicId,
            scope!.clientId,
            hold.id,
          ])
          return true
        })
      const siteReturn = paymentReturnUrl()
      const returnUrl =
        siteReturn && request.body.returnTo === 'app'
          ? new URL('/app-retorno/agenda', siteReturn).toString()
          : siteReturn
      // Stripe needs at least 30 minutes to pay; a visit sooner than that is paid at the space.
      if (!returnUrl || hold.dueAt.getTime() - Date.now() < 31 * 60_000) {
        await release()
        if (reply.sent) return
        return reply
          .code(409)
          .send({ error: returnUrl ? 'Pay at the clinic' : 'Payment unavailable' })
      }
      // 3) Stripe outside any transaction, on the clinic's own account.
      // Card payments offer her saved cards; without a customer the payment still goes through.
      const customer =
        request.body.paymentMethod === 'card'
          ? await customerFor(request, reply, provider, account).catch(() => null)
          : null
      if (reply.sent) return
      let checkout
      try {
        checkout = await provider.createCheckout({
          account,
          appointmentId: hold.id,
          clinicId: hold.clinicId,
          method: request.body.paymentMethod as 'pix' | 'card',
          amountCents: hold.amount,
          description:
            hold.kind === 'package'
              ? `Pacote · ${hold.packageName || hold.service}`
              : hold.kind === 'deposit'
                ? `Sinal · ${hold.service}`
                : hold.service,
          businessName: hold.clinicName,
          email: null,
          customer,
          expiresAt: hold.dueAt,
          returnUrl,
        })
      } catch (error) {
        await release()
        if (reply.sent) return
        if (error instanceof PixUnavailableError)
          return reply.code(409).send({ error: 'Pix unavailable' })
        request.log.warn({ event: 'online_payment_checkout_failed' })
        return reply.code(503).send({ error: 'Payment unavailable' })
      }
      // 4) Record the session; the webhook confirms the payment later.
      const saved = await asClient(
        request,
        reply,
        request.params.slug,
        async (connection, scope) => {
          await connection.query(
            'SELECT luminix.client_open_online_payment($1, $2, $3, $4, $5, $6, $7)',
            [
              scope!.clinicId,
              scope!.clientId,
              hold.id,
              account,
              checkout.id,
              request.body.paymentMethod,
              hold.amount,
            ],
          )
          return true
        },
      )
      if (reply.sent) return saved
      return reply.code(201).send({
        id: hold.id,
        status: 'scheduled',
        deposit: null,
        payment: {
          method: request.body.paymentMethod,
          kind: hold.kind,
          amountCents: hold.amount,
          dueAt: hold.dueAt.toISOString(),
          url: checkout.url,
        },
      })
    },
  )

  // Back to an unfinished payment (the client closed the Stripe page): the open session URL.
  app.post<{ Params: { slug: string; appointmentId: string } }>(
    '/client/spaces/:slug/appointments/:appointmentId/payment',
    { schema: { params: appointmentParams } },
    async (request, reply) => {
      const provider = payments()
      if (!provider) return reply.code(503).send({ error: 'Payment unavailable' })
      const open = (await asClient(
        request,
        reply,
        request.params.slug,
        async (connection, scope) => {
          await connection.query('SELECT luminix.expire_deposit_holds($1)', [scope!.clinicId])
          return (
            (
              await connection.query(
                `SELECT p.account_id, p.session_id
               FROM luminix.online_payments p
               JOIN luminix.appointments a ON a.clinic_id = p.clinic_id AND a.id = p.appointment_id
              WHERE p.clinic_id = $1 AND p.appointment_id = $2 AND a.clinic_client_id = $3
                AND p.status = 'open' AND a.online_payment_status = 'awaiting'
              ORDER BY p.created_at DESC LIMIT 1`,
                [scope!.clinicId, request.params.appointmentId, scope!.clientId],
              )
            ).rows[0] ?? null
          )
        },
      )) as { account_id: string; session_id: string } | null
      if (reply.sent) return open
      if (!open) return reply.code(409).send({ error: 'Payment closed' })
      try {
        const url = await provider.openUrl(String(open.account_id), String(open.session_id))
        if (!url) return reply.code(409).send({ error: 'Payment closed' })
        return { url }
      } catch {
        return reply.code(503).send({ error: 'Payment unavailable' })
      }
    },
  )

  // Stripe's receipt of a payment made in the app (payment history). Only the client's own visit.
  app.get<{ Params: { slug: string; appointmentId: string } }>(
    '/client/spaces/:slug/appointments/:appointmentId/receipt',
    { schema: { params: appointmentParams } },
    async (request, reply) => {
      const provider = payments()
      if (!provider) return reply.code(503).send({ error: 'Payment unavailable' })
      const paid = (await asClient(
        request,
        reply,
        request.params.slug,
        async (connection, scope) =>
          (
            await connection.query(
              `SELECT p.account_id, p.session_id, p.payment_intent_id
                 FROM luminix.online_payments p
                 JOIN luminix.appointments a ON a.clinic_id = p.clinic_id AND a.id = p.appointment_id
                WHERE p.clinic_id = $1 AND p.appointment_id = $2 AND a.clinic_client_id = $3
                  AND p.status IN ('paid', 'paid_late')
                ORDER BY p.paid_at DESC NULLS LAST LIMIT 1`,
              [scope!.clinicId, request.params.appointmentId, scope!.clientId],
            )
          ).rows[0] ?? null,
      )) as { account_id: string; session_id: string; payment_intent_id: string | null } | null
      if (reply.sent) return paid
      if (!paid) return reply.code(404).send({ error: 'Receipt unavailable' })
      try {
        const url = await provider.receiptUrl({
          account: String(paid.account_id),
          session: String(paid.session_id),
          intent: paid.payment_intent_id ? String(paid.payment_intent_id) : null,
        })
        if (!url) return reply.code(404).send({ error: 'Receipt unavailable' })
        return { url }
      } catch {
        return reply.code(503).send({ error: 'Payment unavailable' })
      }
    },
  )

  // "Já paguei": the hold stops expiring and the space confirms after checking the bank.
  app.post<{ Params: { slug: string; appointmentId: string } }>(
    '/client/spaces/:slug/appointments/:appointmentId/deposit-paid',
    { schema: { params: appointmentParams } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        await connection.query('SELECT luminix.client_report_deposit($1, $2, $3)', [
          scope!.clinicId,
          scope!.clientId,
          request.params.appointmentId,
        ])
        return { ok: true }
      }),
  )

  // "Vou, sim": the client confirms a visit the space booked for her (ADR-043).
  app.post<{ Params: { slug: string; appointmentId: string } }>(
    '/client/spaces/:slug/appointments/:appointmentId/confirm',
    { schema: { params: appointmentParams } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        await connection.query('SELECT luminix.client_confirm_presence($1, $2, $3)', [
          scope!.clinicId,
          scope!.clientId,
          request.params.appointmentId,
        ])
        return { ok: true }
      }),
  )

  // Home visit (0099): the client accepts the time the space suggested (it becomes the visit,
  // approved) or declines it (the request waits for the space at the original time).
  app.post<{ Params: { slug: string; appointmentId: string }; Body: { accept: boolean } }>(
    '/client/spaces/:slug/appointments/:appointmentId/home-proposal',
    {
      schema: {
        params: appointmentParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['accept'],
          properties: { accept: { type: 'boolean' } },
        },
      },
    },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        await connection.query('SELECT luminix.client_answer_home_proposal($1, $2, $3, $4)', [
          scope!.clinicId,
          scope!.clientId,
          request.params.appointmentId,
          request.body.accept,
        ])
        return { ok: true }
      }),
  )

  // What canceling now would return, told before she decides. Same math as claim_due_refunds.
  app.get<{ Params: { slug: string; appointmentId: string } }>(
    '/client/spaces/:slug/appointments/:appointmentId/cancel',
    { schema: { params: appointmentParams } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        const row = (
          await connection.query(
            `SELECT a.client_package_id IS NOT NULL AS package, op.amount_cents,
                    now() > a.starts_at - make_interval(mins => coalesce(
                      luminix.client_change_deadline_minutes(a.clinic_id, a.service_id), 0)) AS late,
                    -- Pix to the space: paid and checked, told by her, or still to be paid.
                    CASE WHEN a.deposit_status IN ('confirmed', 'reported', 'awaiting')
                           AND a.online_payment_status IS NULL AND a.deposit_cents > 0
                      THEN a.deposit_cents END AS pix_cents,
                    a.deposit_status AS pix_state,
                    -- The last moment to cancel with no cost (the service's own deadline, or the space's).
                    a.starts_at - make_interval(mins => coalesce(
                      luminix.client_change_deadline_minutes(a.clinic_id, a.service_id), 0)) AS deadline_at,
                    coalesce(luminix.client_change_deadline_minutes(a.clinic_id, a.service_id), 0)
                      AS notice_minutes,
                    CASE WHEN now() > a.starts_at - make_interval(
                           mins => luminix.client_change_deadline_minutes(a.clinic_id, a.service_id))
                      THEN coalesce(sv.late_change_retention_percent,
                                    b.late_change_retention_percent, 0)
                      ELSE 0 END AS pix_kept_percent,
                    -- Same condition that makes client_cancel_appointment refuse.
                    a.deposit_status IS DISTINCT FROM 'awaiting' AND b.clinic_id IS NOT NULL
                      AND NOT b.allow_client_cancellation AS closed,
                    CASE WHEN now() <= a.starts_at - make_interval(
                           mins => luminix.client_change_deadline_minutes(a.clinic_id, a.service_id))
                      THEN op.amount_cents
                      ELSE op.amount_cents - least(op.deposit_cap_cents,
                        round(op.amount_cents * op.late_retention_percent / 100.0)::integer)
                    END AS refund_cents
               FROM luminix.appointments a
               LEFT JOIN luminix.booking_policies b ON b.clinic_id = a.clinic_id
               LEFT JOIN luminix.services sv ON sv.clinic_id = a.clinic_id AND sv.id = a.service_id
               LEFT JOIN LATERAL (
                 SELECT o.amount_cents, o.deposit_cap_cents, o.late_retention_percent
                   FROM luminix.online_payments o
                  WHERE o.clinic_id = a.clinic_id AND o.appointment_id = a.id
                    AND o.status = 'paid' AND o.kind <> 'package' AND o.refund_status IS NULL
                  ORDER BY o.created_at DESC LIMIT 1) op ON true
              WHERE a.clinic_id = $1 AND a.id = $2 AND a.clinic_client_id = $3`,
            [scope!.clinicId, request.params.appointmentId, scope!.clientId],
          )
        ).rows[0]
        if (!row) return reply.code(404).send({ error: 'Appointment not found' })
        const paid = row.amount_cents == null ? null : Number(row.amount_cents)
        return {
          late: Boolean(row.late),
          deadlineAt: new Date(String(row.deadline_at)).toISOString(),
          noticeMinutes: Number(row.notice_minutes),
          paidCents: paid,
          refundCents: paid == null ? null : Number(row.refund_cents),
          // Pix paid to the space: it is the space that sends it back.
          ...(row.pix_cents == null
            ? {}
            : {
                pixDepositCents: Number(row.pix_cents),
                pixState: String(row.pix_state),
                pixReturnCents:
                  Number(row.pix_cents) -
                  Math.round((Number(row.pix_cents) * Number(row.pix_kept_percent)) / 100),
              }),
          package: Boolean(row.package),
          closed: Boolean(row.closed),
        }
      }),
  )

  app.post<{ Params: { slug: string; appointmentId: string } }>(
    '/client/spaces/:slug/appointments/:appointmentId/cancel',
    { schema: { params: appointmentParams } },
    async (request, reply) => {
      const canceled = (await asClient(
        request,
        reply,
        request.params.slug,
        async (connection, scope) => {
          await connection.query('SELECT luminix.client_cancel_appointment($1, $2, $3)', [
            scope!.clinicId,
            scope!.clientId,
            request.params.appointmentId,
          ])
          return { clinicId: scope!.clinicId }
        },
      )) as { clinicId: string } | undefined
      if (reply.sent || !canceled) return canceled
      // Paid in the app: within the deadline the whole amount comes back. After it, the
      // retention frozen on the payment decides how much of the deposit the space keeps.
      const refunded = await refundDue(
        dependencies.database,
        payments(),
        canceled.clinicId,
        request.log,
      )
      return { ok: true, refunded: refunded > 0 }
    },
  )

  app.post<{ Params: { slug: string; appointmentId: string }; Body: { localStartsAt: string } }>(
    '/client/spaces/:slug/appointments/:appointmentId/reschedule',
    {
      bodyLimit: 1024,
      schema: {
        params: appointmentParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['localStartsAt'],
          properties: { localStartsAt: { type: 'string', pattern: localStart } },
        },
      },
    },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        const current = (
          await connection.query(
            `SELECT a.professional_id, a.service_id, extract(epoch FROM (a.ends_at - a.starts_at))/60 AS duration_minutes FROM luminix.appointments a
              WHERE a.clinic_id = $1 AND a.id = $2 AND a.clinic_client_id = $3`,
            [scope!.clinicId, request.params.appointmentId, scope!.clientId],
          )
        ).rows[0]
        if (!current) return reply.code(404).send({ error: 'Appointment not found' })
        const date = request.body.localStartsAt.slice(0, 10)
        const home = await homeOffer(
          connection,
          scope!,
          String(current.service_id),
          request.params.appointmentId,
        )
        if (home?.booked && !home.days.includes(weekdayOf(date)))
          return reply.code(409).send({ error: 'Slot taken' })
        const agenda = current.professional_id ? String(current.professional_id) : ''
        // A combo keeps its work time and may pause over the break again (not the old length).
        const comboMinutes = await appointmentComboMinutes(
          connection,
          scope!,
          request.params.appointmentId,
        )
        const visitMinutes = comboMinutes ?? Number(current.duration_minutes)
        const time = request.body.localStartsAt.slice(11)
        const { slots, ends, deviceMissing } = await freeSlots(
          connection,
          scope!,
          date,
          visitMinutes,
          [agenda],
          request.params.appointmentId,
          String(current.service_id),
          comboMinutes !== null,
        )
        if (deviceMissing) return reply.code(409).send({ error: 'Service unavailable' })
        if (!slots[agenda]?.includes(time)) return reply.code(409).send({ error: 'Slot taken' })
        const startsAt = zonedLocalToUtc(request.body.localStartsAt, timezone)
        const pausedEnd = ends[agenda]?.[time]
        const endsAt = pausedEnd
          ? zonedLocalToUtc(`${date}T${pausedEnd}`, timezone)
          : new Date(startsAt.getTime() + visitMinutes * 60_000)
        await connection.query('SELECT luminix.client_reschedule_appointment($1, $2, $3, $4, $5)', [
          scope!.clinicId,
          scope!.clientId,
          request.params.appointmentId,
          startsAt.toISOString(),
          endsAt.toISOString(),
        ])
        return { ok: true }
      }),
  )

  // Convite da ficha (ADR-050): she takes the record the space created for her.
  await inviteRoutes(app, { database: dependencies.database, asClient: asClient as never })

  // Presente (ADR-049): buy a package for someone, send the link, she takes it.
  await giftRoutes(app, {
    database: dependencies.database,
    asClient: asClient as never,
    spacePix,
    payments,
    readyAccount,
    customerFor: (request, reply, provider, account) =>
      customerFor(request, reply, provider, account),
    siteOrigin: () => {
      const url = paymentReturnUrl()
      return url ? new URL(url).origin : null
    },
  })
}

import { randomBytes } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import { pixCopyPaste, type PixKeyType } from '../../shared/pix.js'
import { publicMediaUrl } from '../clinics/media-storage.js'
import { PixUnavailableError, type OnlinePaymentsProvider } from '../payments/online-checkout.js'

// Presente (ADR-049). The buyer pays a package in the app and sends a link; whoever opens it
// signs in and takes the package. The link is 32 random bytes (base64url, 43 chars).

export const giftTokenPattern = '^[A-Za-z0-9_-]{43}$'
const uuid = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
const slug = '^[a-z0-9]+(-[a-z0-9]+)*$'

export const newGiftToken = () => randomBytes(32).toString('base64url')

/** Public page of a gift on the site; localhost only outside production. */
export function giftLinkUrl(token: string) {
  const fallback = process.env.NODE_ENV !== 'production' ? 'http://localhost:3001' : undefined
  const raw = process.env.PUBLIC_CLINIC_WEB_ORIGIN || fallback
  if (!raw) return null
  try {
    const url = new URL(raw)
    const local = url.hostname === 'localhost' && process.env.NODE_ENV !== 'production'
    if (url.protocol !== 'https:' && !local) return null
    return `${url.origin}/presente/${token}`
  } catch {
    return null
  }
}

function logoUrl(key: unknown) {
  if (!key) return null
  try {
    return publicMediaUrl(String(key))
  } catch {
    return null
  }
}

type Scope = { clinicId: string; clientId: string }
type AsClient = <T>(
  request: FastifyRequest,
  reply: FastifyReply,
  clinicSlug: string | null,
  work: (connection: SqlConnection, scope: Scope | null) => Promise<T>,
) => Promise<T | FastifyReply | undefined>

export type GiftTools = {
  database: SqlConnection
  asClient: AsClient
  payments: () => OnlinePaymentsProvider | null
  /** The space's ready Stripe account, or null. */
  readyAccount: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>
  customerFor: (
    request: FastifyRequest,
    reply: FastifyReply,
    provider: OnlinePaymentsProvider,
    account: string,
  ) => Promise<string | null>
  /** Site origin where Stripe sends the buyer back, or null. */
  siteOrigin: () => string | null
  /** The space's own Pix key, or null. */
  spacePix: (
    connection: SqlConnection,
    clinicId: string,
  ) => Promise<{ keyType: PixKeyType; key: string; holder: string; city: string } | null>
}

const slugParams = {
  type: 'object',
  additionalProperties: false,
  required: ['slug'],
  properties: { slug: { type: 'string', pattern: slug, maxLength: 80 } },
} as const
const giftParams = {
  type: 'object',
  additionalProperties: false,
  required: ['slug', 'giftId'],
  properties: {
    slug: { type: 'string', pattern: slug, maxLength: 80 },
    giftId: { type: 'string', pattern: uuid },
  },
} as const
const tokenParams = {
  type: 'object',
  additionalProperties: false,
  required: ['token'],
  properties: { token: { type: 'string', pattern: giftTokenPattern } },
} as const

const iso = (value: unknown) => (value ? new Date(String(value)).toISOString() : null)
const day = (value: unknown) =>
  value instanceof Date
    ? value.toISOString().slice(0, 10)
    : value
      ? String(value).slice(0, 10)
      : null

export async function giftRoutes(app: FastifyInstance, tools: GiftTools) {
  const { asClient } = tools

  // The buyer's gifts at this space, with the link to send while it can be claimed.
  app.get<{ Params: { slug: string } }>(
    '/client/spaces/:slug/gifts',
    { schema: { params: slugParams } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        const { rows } = await connection.query('SELECT * FROM luminix.client_gifts($1, $2)', [
          scope!.clinicId,
          scope!.clientId,
        ])
        // A Pix paid straight to the space: the code while it is still owed.
        const owed = rows.filter((row) => row.direct_pix && row.status === 'awaiting')
        const pix = owed.length ? await tools.spacePix(connection, scope!.clinicId) : null
        const contact = owed.length
          ? (
              await connection.query(
                `SELECT coalesce(whatsapp_phone, contact_phone) AS phone
                   FROM luminix.clinic_profiles WHERE clinic_id = $1`,
                [scope!.clinicId],
              )
            ).rows[0]?.phone
          : null
        reply.header('Cache-Control', 'no-store')
        return {
          gifts: rows.map((row) => ({
            id: String(row.id),
            status: String(row.status),
            recipientName: String(row.recipient_name),
            message: row.message ? String(row.message) : null,
            amountCents: Number(row.amount_cents),
            packageName: String(row.package_name),
            url: row.link_token ? giftLinkUrl(String(row.link_token)) : null,
            claimUntil: day(row.claim_until),
            openedAt: iso(row.opened_at),
            claimedAt: iso(row.claimed_at),
            createdAt: iso(row.created_at),
            directPix:
              row.direct_pix && row.status === 'awaiting'
                ? {
                    reported: Boolean(row.reported_at),
                    disputed: Boolean(row.disputed_at),
                    contactPhone: contact ? String(contact) : null,
                    pix: pix
                      ? {
                          code: pixCopyPaste({
                            ...pix,
                            amountCents: Number(row.amount_cents),
                            reference: `LX${String(row.id).replace(/-/g, '').slice(0, 10)}`,
                          }),
                          key: pix.key,
                          holder: pix.holder,
                        }
                      : null,
                  }
                : null,
            // Once taken: how much of it was booked and used (the buyer follows it).
            usage:
              row.sessions_total == null
                ? null
                : {
                    sessionsTotal: Number(row.sessions_total),
                    sessionsBooked: Number(row.sessions_booked ?? 0),
                    sessionsDone: Number(row.sessions_done ?? 0),
                    nextVisit: iso(row.next_visit),
                    expiresOn: day(row.expires_on),
                  },
          })),
        }
      }),
  )

  // Buy a package as a gift: the gift is created, then paid in Stripe's page.
  app.post<{
    Params: { slug: string }
    Body: {
      /** A package, or a single service (exactly one of them). */
      packageId?: string
      serviceId?: string
      recipientName: string
      message?: string
      /** 'pix_direct': to the space's own key, confirmed by the team (no Stripe). */
      paymentMethod: 'pix' | 'card' | 'pix_direct'
      /** The phone app: Stripe sends her back into the app, not to the site. */
      returnTo?: 'app'
    }
  }>(
    '/client/spaces/:slug/gifts',
    {
      bodyLimit: 2048,
      schema: {
        params: slugParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['recipientName', 'paymentMethod'],
          properties: {
            packageId: { type: 'string', pattern: uuid },
            serviceId: { type: 'string', pattern: uuid },
            recipientName: { type: 'string', minLength: 1, maxLength: 60 },
            message: { type: 'string', maxLength: 280 },
            paymentMethod: { type: 'string', enum: ['pix', 'card', 'pix_direct'] },
            returnTo: { type: 'string', enum: ['app'] },
          },
        },
      },
    },
    async (request, reply) => {
      if (!request.body.packageId === !request.body.serviceId)
        return reply.code(400).send({ error: 'Invalid request' })
      const method = request.body.paymentMethod
      if (method === 'pix_direct') {
        const created = (await asClient(
          request,
          reply,
          request.params.slug,
          async (connection, scope) => {
            const row = (
              await connection.query(
                'SELECT * FROM luminix.client_start_pix_gift($1, $2, $3, $4, $5, $6, $7)',
                [
                  scope!.clinicId,
                  scope!.clientId,
                  request.body.packageId ?? null,
                  request.body.serviceId ?? null,
                  request.body.recipientName,
                  request.body.message ?? null,
                  newGiftToken(),
                ],
              )
            ).rows[0]
            return { id: String(row.id), amountCents: Number(row.amount_cents) }
          },
        )) as { id: string; amountCents: number } | undefined
        if (reply.sent || !created) return
        return reply.code(201).send({ ...created, paymentUrl: null })
      }
      const provider = tools.payments()
      const site = tools.siteOrigin()
      if (!provider || !site) return reply.code(409).send({ error: 'Payment unavailable' })
      let account: string | null
      try {
        account = await tools.readyAccount(request, reply)
      } catch {
        return reply.code(503).send({ error: 'Payment unavailable' })
      }
      if (reply.sent) return
      if (!account) return reply.code(409).send({ error: 'Payment unavailable' })
      const stripeMethod = method as 'pix' | 'card'
      const started = (await asClient(
        request,
        reply,
        request.params.slug,
        async (connection, scope) => {
          const enabled = (
            await connection.query('SELECT luminix.gifts_enabled($1) AS ok', [scope!.clinicId])
          ).rows[0]?.ok
          if (enabled !== true) return { off: true as const }
          const row = (
            await connection.query(
              request.body.serviceId
                ? 'SELECT * FROM luminix.client_start_service_gift($1, $2, $3, $4, $5, $6, $7, 60)'
                : 'SELECT * FROM luminix.client_start_gift($1, $2, $3, $4, $5, $6, $7, 60)',
              [
                scope!.clinicId,
                scope!.clientId,
                request.body.serviceId ?? request.body.packageId,
                request.body.recipientName,
                request.body.message ?? null,
                request.body.paymentMethod,
                newGiftToken(),
              ],
            )
          ).rows[0]
          return {
            id: String(row.id),
            clinicId: scope!.clinicId,
            clientId: scope!.clientId,
            amount: Number(row.amount_cents),
            dueAt: new Date(String(row.due_at)),
            packageName: String(row.package_name),
            clinicName: String(row.clinic_name ?? ''),
          }
        },
      )) as
        | { off: true }
        | {
            off?: undefined
            id: string
            clinicId: string
            clientId: string
            amount: number
            dueAt: Date
            packageName: string
            clinicName: string
          }
        | undefined
      if (reply.sent || !started) return
      if (started.off) return reply.code(409).send({ error: 'Gift unavailable' })
      const release = () =>
        asClient(request, reply, request.params.slug, async (connection, scope) => {
          await connection.query('SELECT luminix.client_release_gift($1, $2, $3)', [
            scope!.clinicId,
            scope!.clientId,
            started.id,
          ])
          return true
        })
      const customer =
        stripeMethod === 'card'
          ? await tools.customerFor(request, reply, provider, account).catch(() => null)
          : null
      if (reply.sent) return
      let checkout
      try {
        checkout = await provider.createCheckout({
          account,
          giftId: started.id,
          clinicId: started.clinicId,
          method: stripeMethod,
          amountCents: started.amount,
          description: `Presente · ${started.packageName}`,
          businessName: started.clinicName,
          email: null,
          customer,
          expiresAt: started.dueAt,
          returnUrl: new URL(
            request.body.returnTo === 'app' ? '/app-retorno/presentes' : '/cliente/presentes',
            site,
          ).toString(),
        })
      } catch (error) {
        await release()
        if (reply.sent) return
        if (error instanceof PixUnavailableError)
          return reply.code(409).send({ error: 'Pix unavailable' })
        request.log.warn({ event: 'gift_checkout_failed' })
        return reply.code(503).send({ error: 'Payment unavailable' })
      }
      const saved = await asClient(
        request,
        reply,
        request.params.slug,
        async (connection, scope) => {
          await connection.query('SELECT luminix.client_open_gift_payment($1, $2, $3, $4, $5)', [
            scope!.clinicId,
            scope!.clientId,
            started.id,
            account,
            checkout.id,
          ])
          return true
        },
      )
      if (reply.sent) return saved
      return reply.code(201).send({
        id: started.id,
        amountCents: started.amount,
        paymentUrl: checkout.url,
      })
    },
  )

  // Back to an unfinished payment (the buyer closed Stripe's page).
  app.post<{ Params: { slug: string; giftId: string } }>(
    '/client/spaces/:slug/gifts/:giftId/payment',
    { schema: { params: giftParams } },
    async (request, reply) => {
      const provider = tools.payments()
      if (!provider) return reply.code(409).send({ error: 'Payment unavailable' })
      const found = (await asClient(
        request,
        reply,
        request.params.slug,
        async (connection, scope) => {
          const row = (
            await connection.query('SELECT * FROM luminix.client_gift_checkout($1, $2, $3)', [
              scope!.clinicId,
              scope!.clientId,
              request.params.giftId,
            ])
          ).rows[0]
          return row?.session_id
            ? { account: String(row.account_id), session: String(row.session_id) }
            : null
        },
      )) as { account: string; session: string } | null | undefined
      if (reply.sent) return
      if (!found) return reply.code(409).send({ error: 'Payment closed' })
      try {
        const url = await provider.openUrl(found.account, found.session)
        if (!url) return reply.code(409).send({ error: 'Payment closed' })
        return { url }
      } catch {
        return reply.code(503).send({ error: 'Payment unavailable' })
      }
    },
  )

  // "Já paguei" of a Pix sent to the space: the team is warned and confirms.
  app.post<{ Params: { slug: string; giftId: string } }>(
    '/client/spaces/:slug/gifts/:giftId/report',
    { schema: { params: giftParams } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        await connection.query('SELECT luminix.client_report_gift_pix($1, $2, $3)', [
          scope!.clinicId,
          scope!.clientId,
          request.params.giftId,
        ])
        return { ok: true }
      }),
  )

  // A fresh link (the previous one stops working).
  app.post<{ Params: { slug: string; giftId: string } }>(
    '/client/spaces/:slug/gifts/:giftId/link',
    { schema: { params: giftParams } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        const token = newGiftToken()
        await connection.query('SELECT luminix.client_renew_gift_link($1, $2, $3, $4)', [
          scope!.clinicId,
          scope!.clientId,
          request.params.giftId,
          token,
        ])
        return { url: giftLinkUrl(token) }
      }),
  )

  // The buyer keeps the package (nobody claimed it yet).
  app.post<{ Params: { slug: string; giftId: string } }>(
    '/client/spaces/:slug/gifts/:giftId/keep',
    { schema: { params: giftParams } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        const id = (
          await connection.query('SELECT luminix.client_keep_gift($1, $2, $3) AS id', [
            scope!.clinicId,
            scope!.clientId,
            request.params.giftId,
          ])
        ).rows[0]?.id
        return { ok: true, clientPackageId: String(id) }
      }),
  )

  // Packages she already has at this space, with what is left (to book from them).
  app.get<{ Params: { slug: string } }>(
    '/client/spaces/:slug/my-packages',
    { schema: { params: slugParams } },
    async (request, reply) =>
      asClient(request, reply, request.params.slug, async (connection, scope) => {
        const { rows } = await connection.query(
          'SELECT * FROM luminix.client_own_packages($1, $2)',
          [scope!.clinicId, scope!.clientId],
        )
        reply.header('Cache-Control', 'no-store')
        return {
          packages: rows
            .map((row) => {
              const items =
                (row.items as {
                  serviceId: string
                  name: string
                  sessions: number
                  used: number
                }[]) ?? []
              const combo = row.kind === 'combo'
              const total = Number(row.sessions_total)
              const used = Number(row.used)
              return {
                id: String(row.id),
                catalogId: row.package_id ? String(row.package_id) : null,
                name: String(row.name),
                kind: combo ? ('combo' as const) : ('sessions' as const),
                sessionsLeft: combo
                  ? Math.max(0, total - used)
                  : items.reduce((sum, item) => sum + Math.max(0, item.sessions - item.used), 0),
                sessionsTotal: combo ? total : items.reduce((sum, item) => sum + item.sessions, 0),
                expiresOn: day(row.expires_on),
                giftFrom: row.gift_from ? String(row.gift_from) : null,
                items: items.map((item) => ({
                  serviceId: String(item.serviceId),
                  name: String(item.name),
                  // In a combo every visit uses one session of the whole package.
                  left: combo ? Math.max(0, total - used) : Math.max(0, item.sessions - item.used),
                })),
              }
            })
            .filter((item) => item.sessionsLeft > 0),
        }
      }),
  )

  // Public view of a gift link: no login, the link is the credential. Own budget per IP.
  const attempts = new Map<string, { count: number; until: number }>()
  const limited = (ip: string) => {
    const now = Date.now()
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key)
    const current = attempts.get(ip)
    if ((current?.count ?? 0) >= 40 || (!current && attempts.size >= 10_000)) return true
    attempts.set(ip, { count: (current?.count ?? 0) + 1, until: current?.until ?? now + 60_000 })
    return false
  }

  app.get<{ Params: { token: string }; Querystring: { open?: string } }>(
    '/client/gift-links/:token',
    {
      schema: {
        params: tokenParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { open: { type: 'string', enum: ['1'] } },
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store').header('Referrer-Policy', 'no-referrer')
      if (limited(request.ip))
        return reply.code(429).header('Retry-After', '60').send({ error: 'Too many requests' })
      try {
        const gift = (
          await tools.database.query('SELECT luminix.read_package_gift($1, $2) AS gift', [
            request.params.token,
            request.query.open === '1',
          ])
        ).rows[0]?.gift as
          | (Record<string, unknown> & { clinic: Record<string, unknown> & { logoKey?: unknown } })
          | null
        if (!gift) return reply.code(404).send({ error: 'Gift not found' })
        const audience = (
          await tools.database.query('SELECT luminix.gift_link_audience($1) AS audience', [
            request.params.token,
          ])
        ).rows[0]?.audience
        const { logoKey, ...clinic } = gift.clinic
        return {
          ...gift,
          audience: audience ?? null,
          clinic: { ...clinic, logoUrl: logoUrl(logoKey) },
        }
      } catch {
        request.log.warn({ event: 'gift_link_read_failed' })
        return reply.code(503).send({ error: 'Gift unavailable' })
      }
    },
  )

  // Take the gift: signed in, she joins the space and the package is hers.
  app.post<{ Params: { token: string }; Body: { shareAnamnesis: boolean } }>(
    '/client/gift-links/:token/claim',
    {
      bodyLimit: 256,
      schema: {
        params: tokenParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['shareAnamnesis'],
          properties: { shareAnamnesis: { type: 'boolean' } },
        },
      },
    },
    async (request, reply) =>
      asClient(request, reply, null, async (connection) => {
        const result = (
          await connection.query('SELECT luminix.client_claim_gift($1, $2) AS result', [
            request.params.token,
            request.body.shareAnamnesis,
          ])
        ).rows[0]?.result as { slug: string; clientPackageId: string }
        return { ok: true, slug: result.slug, clientPackageId: result.clientPackageId }
      }),
  )
}

import type { FastifyInstance } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import { publicMediaUrl } from '../clinics/media-storage.js'
import { giftTokenPattern, type GiftTools } from './gifts.js'

// Convite da ficha para o app (ADR-050): the space sends a link; whoever opens it and signs in
// takes the record the space created, instead of starting another one.

/** Public page of an invite on the site; localhost only outside production. */
export function inviteLinkUrl(token: string) {
  const fallback = process.env.NODE_ENV !== 'production' ? 'http://localhost:3001' : undefined
  const raw = process.env.PUBLIC_CLINIC_WEB_ORIGIN || fallback
  if (!raw) return null
  try {
    const url = new URL(raw)
    const local = url.hostname === 'localhost' && process.env.NODE_ENV !== 'production'
    if (url.protocol !== 'https:' && !local) return null
    return `${url.origin}/convite/${token}`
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

const tokenParams = {
  type: 'object',
  additionalProperties: false,
  required: ['token'],
  properties: { token: { type: 'string', pattern: giftTokenPattern } },
} as const

export async function inviteRoutes(
  app: FastifyInstance,
  tools: { database: SqlConnection; asClient: GiftTools['asClient'] },
) {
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
    '/client/invites/:token',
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
        const invite = (
          await tools.database.query('SELECT luminix.read_client_invite($1, $2) AS invite', [
            request.params.token,
            request.query.open === '1',
          ])
        ).rows[0]?.invite as
          | (Record<string, unknown> & { clinic: Record<string, unknown> & { logoKey?: unknown } })
          | null
        if (!invite) return reply.code(404).send({ error: 'Invite not found' })
        const { logoKey, ...clinic } = invite.clinic
        return { ...invite, clinic: { ...clinic, logoUrl: logoUrl(logoKey) } }
      } catch {
        request.log.warn({ event: 'invite_read_failed' })
        return reply.code(503).send({ error: 'Invite unavailable' })
      }
    },
  )

  app.post<{ Params: { token: string }; Body: { shareAnamnesis: boolean } }>(
    '/client/invites/:token/accept',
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
      tools.asClient(request, reply, null, async (connection) => {
        const slug = (
          await connection.query('SELECT luminix.client_accept_invite($1, $2) AS slug', [
            request.params.token,
            request.body.shareAnamnesis,
          ])
        ).rows[0]?.slug
        if (slug) request.noticeSlug = String(slug)
        return { ok: true, slug: String(slug) }
      }),
  )
}

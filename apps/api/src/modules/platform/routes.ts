import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

import type { SqlConnection } from '../../shared/database/migrations.js'

type Authenticate = (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>

const uuid = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

/** Kommite panel origins (the owner's internal admin). Bearer tokens only, no cookies. */
function platformOrigins() {
  const listed = (
    process.env.PLATFORM_ADMIN_ORIGINS ??
    'https://kommite.com,https://www.kommite.com,https://kommite.vercel.app'
  )
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  return new Set(listed)
}

/**
 * Internal panel of Kommite, the company behind Luminix (cross-space funnel, complimentary access,
 * home announcements, health). Every database function checks the platform admin again.
 */
export async function platformRoutes(
  app: FastifyInstance,
  authenticate: Authenticate,
  database: SqlConnection,
) {
  const origins = platformOrigins()
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/platform/')) return
    const origin = request.headers.origin
    const localDev =
      process.env.NODE_ENV !== 'production' && /^http:\/\/localhost:\d{2,5}$/.test(origin ?? '')
    if (
      origin &&
      (origins.has(origin) ||
        /^https:\/\/kommite-[a-z0-9]+-marcos-vinicius-projects-e3ba4548\.vercel\.app$/.test(
          origin,
        ) ||
        localDev)
    ) {
      reply.header('Access-Control-Allow-Origin', origin)
      reply.header('Vary', 'Origin')
      reply.header('Access-Control-Allow-Headers', 'authorization, content-type')
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE')
      reply.header('Access-Control-Max-Age', '600')
    }
    if (request.method === 'OPTIONS') return reply.code(204).send()
  })
  app.options('/platform/*', async (_request, reply) => reply.code(204).send())

  /** The admin identity, or null after answering 401/403. */
  async function admin(request: FastifyRequest, reply: FastifyReply) {
    const identity = await authenticate(request, reply)
    if (!identity) return null
    const result = await database.query('SELECT luminix.platform_is_admin($1::uuid) AS ok', [
      identity,
    ])
    if (result.rows[0]?.ok !== true) {
      request.log.info({ event: 'platform_denied', identityId: identity })
      reply.code(403).send({ error: 'Platform admin required' })
      return null
    }
    return identity
  }

  app.get('/platform/me', async (request, reply) => {
    const identity = await admin(request, reply)
    if (!identity) return reply
    return { identityId: identity, admin: true }
  })

  app.get('/platform/overview', async (request, reply) => {
    const identity = await admin(request, reply)
    if (!identity) return reply
    const result = await database.query('SELECT luminix.platform_overview($1::uuid) AS v', [
      identity,
    ])
    return result.rows[0]?.v
  })

  app.get('/platform/clinics', async (request, reply) => {
    const identity = await admin(request, reply)
    if (!identity) return reply
    const result = await database.query('SELECT luminix.platform_clinics($1::uuid) AS v', [
      identity,
    ])
    return { clinics: result.rows[0]?.v ?? [] }
  })

  app.put<{ Params: { clinicId: string }; Body: { until: string | null } }>(
    '/platform/clinics/:clinicId/complimentary',
    {
      schema: {
        params: {
          type: 'object',
          required: ['clinicId'],
          properties: { clinicId: { type: 'string', pattern: uuid } },
        },
        body: {
          type: 'object',
          required: ['until'],
          additionalProperties: false,
          properties: { until: { type: ['string', 'null'], format: 'date-time', maxLength: 40 } },
        },
      },
    },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      const until = request.body.until
      if (until !== null && Number.isNaN(Date.parse(until)))
        return reply.code(400).send({ error: 'Invalid date' })
      try {
        const result = await database.query(
          'SELECT luminix.platform_set_complimentary($1::uuid, $2::uuid, $3::timestamptz) AS v',
          [identity, request.params.clinicId, until],
        )
        request.log.info({
          event: 'platform_complimentary_set',
          clinicId: request.params.clinicId,
          until,
        })
        return { access: result.rows[0]?.v }
      } catch (error) {
        if ((error as { code?: string }).code === 'P0002')
          return reply.code(404).send({ error: 'Clinic not found' })
        throw error
      }
    },
  )

  app.get('/platform/announcements', async (request, reply) => {
    const identity = await admin(request, reply)
    if (!identity) return reply
    const result = await database.query(
      'SELECT luminix.platform_announcements_list($1::uuid) AS v',
      [identity],
    )
    return { announcements: result.rows[0]?.v ?? [] }
  })

  const announcementBody = {
    type: 'object',
    required: ['title', 'body', 'tone', 'active'],
    additionalProperties: false,
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 120 },
      body: { type: 'string', minLength: 1, maxLength: 2000 },
      tone: { type: 'string', enum: ['info', 'success', 'warning'] },
      clinicId: { type: ['string', 'null'], pattern: uuid },
      startsAt: { type: ['string', 'null'], format: 'date-time' },
      endsAt: { type: ['string', 'null'], format: 'date-time' },
      active: { type: 'boolean' },
    },
  } as const
  type AnnouncementBody = {
    title: string
    body: string
    tone: string
    clinicId?: string | null
    startsAt?: string | null
    endsAt?: string | null
    active: boolean
  }

  async function saveAnnouncement(identity: string, id: string | null, body: AnnouncementBody) {
    const result = await database.query(
      `SELECT luminix.platform_announcement_save($1::uuid, $2::uuid, $3, $4, $5, $6::uuid,
         $7::timestamptz, $8::timestamptz, $9) AS id`,
      [
        identity,
        id,
        body.title.trim(),
        body.body,
        body.tone,
        body.clinicId ?? null,
        body.startsAt ?? null,
        body.endsAt ?? null,
        body.active,
      ],
    )
    return { id: result.rows[0]?.id }
  }

  app.post<{ Body: AnnouncementBody }>(
    '/platform/announcements',
    { schema: { body: announcementBody } },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      return saveAnnouncement(identity, null, request.body)
    },
  )

  app.put<{ Params: { id: string }; Body: AnnouncementBody }>(
    '/platform/announcements/:id',
    {
      schema: {
        params: { type: 'object', properties: { id: { type: 'string', pattern: uuid } } },
        body: announcementBody,
      },
    },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      try {
        return await saveAnnouncement(identity, request.params.id, request.body)
      } catch (error) {
        if ((error as { code?: string }).code === 'P0002')
          return reply.code(404).send({ error: 'Not found' })
        throw error
      }
    },
  )

  app.delete<{ Params: { id: string } }>(
    '/platform/announcements/:id',
    {
      schema: { params: { type: 'object', properties: { id: { type: 'string', pattern: uuid } } } },
    },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      await database.query('SELECT luminix.platform_announcement_delete($1::uuid, $2::uuid)', [
        identity,
        request.params.id,
      ])
      return { ok: true }
    },
  )
}

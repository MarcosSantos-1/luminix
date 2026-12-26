import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

import type { SqlConnection } from '../../shared/database/migrations.js'
import type { Mailer } from '../../shared/integrations/email/mailer.js'
import { platformAlertEmail } from './alert-email.js'
import { emailSamples, previewHtml } from './email-samples.js'
import { installRequestMetrics } from './request-metrics.js'
import { growthRoutes } from './growth-routes.js'
import { memberAccessRoutes, type MemberAccessDependencies } from './member-access.js'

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
  mailer?: Mailer,
  access: MemberAccessDependencies = {},
) {
  installRequestMetrics(app, database)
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

  memberAccessRoutes(app, admin, database, mailer, access)
  growthRoutes(app, admin, database)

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
      kind: { type: 'string', enum: ['info', 'novidade', 'manutencao', 'dica'] },
      ctaLabel: { type: ['string', 'null'], maxLength: 40 },
      ctaUrl: { type: ['string', 'null'], maxLength: 500, pattern: '^(https://|/)' },
    },
  } as const
  type AnnouncementBody = {
    kind?: string
    ctaLabel?: string | null
    ctaUrl?: string | null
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
         $7::timestamptz, $8::timestamptz, $9, $10, $11, $12) AS id`,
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
        body.kind ?? 'info',
        body.ctaLabel?.trim() || null,
        body.ctaUrl?.trim() || null,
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

  const r2Base = process.env.R2_PUBLIC_BASE_URL ?? null
  app.get('/platform/config', async (request, reply) => {
    const identity = await admin(request, reply)
    if (!identity) return reply
    const { marketingConfig } = await import('../marketing/engine/config.js')
    const config = marketingConfig()
    return {
      mediaBaseUrl: r2Base,
      ai: {
        dailyUsd: config.globalDailyUsd,
        monthlyUsd: config.globalMonthlyUsd,
        clinicMonthlyUsd: config.clinicMonthlyUsd,
      },
      whatsappBrazilBlocked: true,
    }
  })

  app.get('/platform/emails', async (request, reply) => {
    const identity = await admin(request, reply)
    if (!identity) return reply
    return {
      emails: emailSamples().map(({ email, ...sample }) => ({
        ...sample,
        subject: email.subject,
        fromName: email.fromName ?? null,
        html: previewHtml(email),
      })),
    }
  })

  app.put<{ Body: { email: string } }>(
    '/platform/settings/alert-email',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email'],
          additionalProperties: false,
          properties: { email: { type: 'string', minLength: 3, maxLength: 320 } },
        },
      },
    },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      try {
        await database.query('SELECT luminix.platform_set_alert_email($1::uuid, $2)', [
          identity,
          request.body.email.trim(),
        ])
      } catch (error) {
        if ((error as { code?: string }).code === '22023')
          return reply.code(400).send({ error: 'E-mail inválido' })
        throw error
      }
      return { ok: true }
    },
  )

  app.get('/platform/goals', async (request, reply) => {
    const identity = await admin(request, reply)
    if (!identity) return reply
    const result = await database.query('SELECT luminix.platform_goals_list($1::uuid) AS v', [
      identity,
    ])
    return { goals: result.rows[0]?.v ?? [] }
  })
  const goalBody = {
    type: 'object',
    required: ['metric', 'target', 'label', 'active'],
    additionalProperties: false,
    properties: {
      metric: {
        type: 'string',
        enum: ['active_non_exempt', 'paying', 'spaces', 'clients', 'appointments_month'],
      },
      target: { type: 'integer', minimum: 1, maximum: 10_000_000 },
      label: { type: 'string', minLength: 1, maxLength: 120 },
      active: { type: 'boolean' },
    },
  } as const
  type GoalBody = { metric: string; target: number; label: string; active: boolean }
  const saveGoal = async (identity: string, id: string | null, b: GoalBody) =>
    (
      await database.query(
        'SELECT luminix.platform_goal_save($1::uuid, $2::uuid, $3, $4, $5, $6) AS id',
        [identity, id, b.metric, b.target, b.label.trim(), b.active],
      )
    ).rows[0]
  app.post<{ Body: GoalBody }>(
    '/platform/goals',
    { schema: { body: goalBody } },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      try {
        return await saveGoal(identity, null, request.body)
      } catch (error) {
        if ((error as { code?: string }).code === '23505')
          return reply.code(409).send({ error: 'Já existe essa meta' })
        throw error
      }
    },
  )
  app.put<{ Params: { id: string }; Body: GoalBody }>(
    '/platform/goals/:id',
    {
      schema: {
        params: { type: 'object', properties: { id: { type: 'string', pattern: uuid } } },
        body: goalBody,
      },
    },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      return saveGoal(identity, request.params.id, request.body)
    },
  )
  app.delete<{ Params: { id: string } }>(
    '/platform/goals/:id',
    {
      schema: { params: { type: 'object', properties: { id: { type: 'string', pattern: uuid } } } },
    },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      await database.query('SELECT luminix.platform_goal_delete($1::uuid, $2::uuid)', [
        identity,
        request.params.id,
      ])
      return { ok: true }
    },
  )

  app.get('/platform/feedback', async (request, reply) => {
    const identity = await admin(request, reply)
    if (!identity) return reply
    const result = await database.query('SELECT luminix.platform_feedback_list($1::uuid) AS v', [
      identity,
    ])
    return { items: result.rows[0]?.v ?? [] }
  })
  const feedbackBody = {
    type: 'object',
    required: ['kind', 'title', 'source', 'status', 'priority'],
    additionalProperties: false,
    properties: {
      kind: { type: 'string', enum: ['suggestion', 'feedback', 'bug', 'improvement', 'todo'] },
      title: { type: 'string', minLength: 1, maxLength: 160 },
      body: { type: ['string', 'null'], maxLength: 4000 },
      source: { type: 'string', enum: ['panel', 'support', 'app', 'whatsapp'] },
      clinicId: { type: ['string', 'null'], pattern: uuid },
      status: { type: 'string', enum: ['open', 'doing', 'done', 'dismissed'] },
      priority: { type: 'string', enum: ['low', 'medium', 'high'] },
    },
  } as const
  type FeedbackBody = {
    kind: string
    title: string
    body?: string | null
    source: string
    clinicId?: string | null
    status: string
    priority: string
  }
  const saveFeedback = async (identity: string, id: string | null, b: FeedbackBody) =>
    (
      await database.query(
        `SELECT luminix.platform_feedback_save($1::uuid, $2::uuid, $3, $4, $5, $6, $7::uuid, $8, $9) AS id`,
        [
          identity,
          id,
          b.kind,
          b.title.trim(),
          b.body ?? null,
          b.source,
          b.clinicId ?? null,
          b.status,
          b.priority,
        ],
      )
    ).rows[0]
  app.post<{ Body: FeedbackBody }>(
    '/platform/feedback',
    { schema: { body: feedbackBody } },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      return saveFeedback(identity, null, request.body)
    },
  )
  app.put<{ Params: { id: string }; Body: FeedbackBody }>(
    '/platform/feedback/:id',
    {
      schema: {
        params: { type: 'object', properties: { id: { type: 'string', pattern: uuid } } },
        body: feedbackBody,
      },
    },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      return saveFeedback(identity, request.params.id, request.body)
    },
  )
  app.delete<{ Params: { id: string } }>(
    '/platform/feedback/:id',
    {
      schema: { params: { type: 'object', properties: { id: { type: 'string', pattern: uuid } } } },
    },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      await database.query('SELECT luminix.platform_feedback_delete($1::uuid, $2::uuid)', [
        identity,
        request.params.id,
      ])
      return { ok: true }
    },
  )

  app.post('/platform/alerts/test', async (request, reply) => {
    const identity = await admin(request, reply)
    if (!identity) return reply
    const result = await database.query('SELECT luminix.platform_overview($1::uuid) AS v', [
      identity,
    ])
    const to = (result.rows[0]?.v as { alertEmail?: string | null })?.alertEmail
    if (!to) return reply.code(400).send({ error: 'Defina o e-mail de alertas primeiro' })
    if (!mailer) return reply.code(503).send({ error: 'E-mail indisponível neste servidor' })
    await mailer.send(
      platformAlertEmail({
        to,
        kind: 'opened',
        title: 'Teste de alerta do painel',
        detail:
          'Se você recebeu este e-mail, os alertas de saúde e as metas da Kommite chegam aqui. Nada está fora do ar.',
      }),
    )
    request.log.info({ event: 'platform_alert_test_sent' })
    return { ok: true, to }
  })

  app.get('/platform/observability', async (request, reply) => {
    const identity = await admin(request, reply)
    if (!identity) return reply
    const result = await database.query('SELECT luminix.platform_observability($1::uuid) AS v', [
      identity,
    ])
    return {
      ...(result.rows[0]?.v as object),
      sentry: Boolean(process.env.SENTRY_DSN),
    }
  })

  app.get('/platform/referrals', async (request, reply) => {
    const identity = await admin(request, reply)
    if (!identity) return reply
    const result = await database.query('SELECT luminix.platform_referrals_data($1::uuid) AS v', [
      identity,
    ])
    return result.rows[0]?.v
  })
  const affiliateBody = {
    type: 'object',
    required: ['name', 'kind', 'rewardCents'],
    additionalProperties: false,
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 120 },
      kind: { type: 'string', enum: ['friend', 'acquaintance', 'partner'] },
      // Absent: the database makes one from the name.
      code: { type: ['string', 'null'], pattern: '^[A-Za-z0-9]{3,20}$' },
      email: { type: ['string', 'null'], maxLength: 320 },
      phone: { type: ['string', 'null'], maxLength: 30 },
      pixKey: { type: ['string', 'null'], maxLength: 140 },
      rewardCents: { type: 'integer', minimum: 0, maximum: 1000000 },
      active: { type: 'boolean' },
      notes: { type: ['string', 'null'], maxLength: 2000 },
    },
  } as const
  const referralBody = {
    type: 'object',
    required: ['affiliateId', 'status'],
    additionalProperties: false,
    properties: {
      affiliateId: { type: 'string', pattern: uuid },
      clinicId: { type: ['string', 'null'], pattern: uuid },
      leadName: { type: ['string', 'null'], maxLength: 160 },
      status: { type: 'string', enum: ['pending', 'qualified', 'paid', 'canceled'] },
      rewardCents: { type: ['integer', 'null'], minimum: 0, maximum: 1000000 },
      paymentNote: { type: ['string', 'null'], maxLength: 300 },
    },
  } as const
  const idParams = {
    type: 'object',
    properties: { id: { type: 'string', pattern: uuid } },
  } as const
  for (const [path, fn, body] of [
    ['affiliates', 'platform_affiliate_save', affiliateBody],
    ['referrals', 'platform_referral_save', referralBody],
  ] as const) {
    const save = async (request: FastifyRequest, reply: FastifyReply, id: string | null) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      try {
        const result = await database.query(
          `SELECT luminix.${fn}($1::uuid, $2::uuid, $3::jsonb) AS id`,
          [identity, id, JSON.stringify(request.body)],
        )
        return { id: result.rows[0]?.id }
      } catch (error) {
        const code = (error as { code?: string }).code
        if (code === '23505')
          return reply.code(409).send({ error: 'Já existe (código ou espaço repetido)' })
        if (code === 'P0002') return reply.code(404).send({ error: 'Não encontrado' })
        throw error
      }
    }
    app.post(`/platform/${path}`, { schema: { body } }, (request, reply) =>
      save(request, reply, null),
    )
    app.put<{ Params: { id: string } }>(
      `/platform/${path}/:id`,
      { schema: { params: idParams, body } },
      (request, reply) => save(request, reply, request.params.id),
    )
  }
  app.delete<{ Params: { id: string } }>(
    '/platform/referrals/:id',
    { schema: { params: idParams } },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      await database.query('SELECT luminix.platform_referral_delete($1::uuid, $2::uuid)', [
        identity,
        request.params.id,
      ])
      return { ok: true }
    },
  )

  // Live Stripe Connect status of one space, read on demand (never stored by the panel).
  app.get<{ Params: { clinicId: string } }>(
    '/platform/clinics/:clinicId/stripe',
    {
      schema: {
        params: { type: 'object', properties: { clinicId: { type: 'string', pattern: uuid } } },
      },
    },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      const account = await database.query(
        `SELECT luminix.platform_stripe_account($1::uuid, $2::uuid) AS id`,
        [identity, request.params.clinicId],
      )
      const accountId = account.rows[0]?.id as string | null
      if (!accountId) return { status: null }
      try {
        const { createConnectProvider } = await import('../payments/stripe-connect.js')
        return { status: await createConnectProvider().status(accountId) }
      } catch (error) {
        request.log.warn({ event: 'platform_stripe_status_failed', err: (error as Error).message })
        return reply.code(502).send({ error: 'Stripe indisponível' })
      }
    },
  )
}

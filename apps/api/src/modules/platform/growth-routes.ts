import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

import type { SqlConnection } from '../../shared/database/migrations.js'
import { pushReady, sendPlatformPush, type PushDevice } from './notifier.js'

type Admin = (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>

const uuid = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', pattern: uuid } },
} as const
const text = (maxLength: number) => ({ type: ['string', 'null'], maxLength })
const nullableId = { type: ['string', 'null'], pattern: uuid }
const nullableDate = { type: ['string', 'null'], format: 'date-time', maxLength: 40 }

const leadBody = {
  type: 'object',
  required: ['spaceName', 'status', 'channel'],
  additionalProperties: false,
  properties: {
    spaceName: { type: 'string', minLength: 1, maxLength: 160, pattern: '\\S' },
    contactName: text(120),
    assignee: text(120),
    status: { enum: ['new', 'contacted', 'replied', 'demo', 'registered', 'lost'] },
    channel: {
      enum: ['direct', 'whatsapp', 'call', 'visit', 'ad', 'group', 'referral', 'site', 'other'],
    },
    segment: text(80),
    priority: { enum: ['low', 'medium', 'high'] },
    address: text(240),
    district: text(120),
    city: text(120),
    state: text(2),
    instagram: text(80),
    whatsapp: text(30),
    phone: text(30),
    email: text(320),
    website: text(300),
    notes: text(8000),
    nextContactAt: nullableDate,
    doNotContact: { type: 'boolean' },
    affiliateId: nullableId,
    clinicId: nullableId,
  },
} as const

/** Statuses each kind of internal item accepts. */
const itemStatuses: Record<string, string[]> = {
  event: ['open', 'done'],
  launch: ['todo', 'doing', 'done'],
  campaign: ['idea', 'scheduled', 'live', 'ended'],
  post: ['idea', 'draft', 'ready', 'published'],
  invoice: ['to_issue', 'issued', 'canceled'],
  app: ['idea', 'building', 'live'],
}
const itemBody = {
  type: 'object',
  required: ['kind', 'title', 'status'],
  additionalProperties: false,
  properties: {
    kind: { enum: Object.keys(itemStatuses) },
    title: { type: 'string', minLength: 1, maxLength: 200, pattern: '\\S' },
    status: { type: 'string', maxLength: 30 },
    data: {
      type: 'object',
      maxProperties: 20,
      additionalProperties: { type: ['string', 'number', 'boolean', 'null'], maxLength: 4000 },
    },
    startsAt: nullableDate,
    endsAt: nullableDate,
    clinicId: nullableId,
    leadId: nullableId,
  },
} as const
const notificationKinds = ['space', 'alert', 'goal', 'referral', 'lead', 'event']

/**
 * Kommite panel: the owner's account, leads, internal items (calendar, launch, campaigns, posts,
 * invoices), the closing of referrals and the panel's web notifications.
 */
export function growthRoutes(app: FastifyInstance, admin: Admin, database: SqlConnection) {
  /** Runs a database function as the admin and turns its known errors into answers. */
  async function run(
    request: FastifyRequest,
    reply: FastifyReply,
    call: string,
    values: unknown[] = [],
  ): Promise<{ v: unknown } | null> {
    const identity = await admin(request, reply)
    if (!identity) return null
    try {
      const result = await database.query(`SELECT luminix.${call} AS v`, [identity, ...values])
      return { v: result.rows[0]?.v }
    } catch (error) {
      const code = (error as { code?: string }).code
      if (code === 'P0002') reply.code(404).send({ error: 'Não encontrado' })
      else if (code === '23505')
        reply.code(409).send({ error: 'Este espaço já está ligado a outro' })
      else if (code === '23503')
        reply.code(400).send({ error: 'Ligação com algo que não existe mais' })
      else if (code === '23514' || code === '22008')
        reply.code(400).send({ error: 'Confira os campos e as datas' })
      else throw error
      return null
    }
  }

  // ---------------------------------------------------------------- Account
  app.get('/platform/account', async (request, reply) => {
    const done = await run(request, reply, 'platform_account($1::uuid)')
    return done ? { spaces: done.v ?? [] } : reply
  })
  app.post<{ Body: { clinicId: string } }>(
    '/platform/account/detach',
    {
      schema: {
        body: {
          type: 'object',
          required: ['clinicId'],
          additionalProperties: false,
          properties: { clinicId: { type: 'string', pattern: uuid } },
        },
      },
    },
    async (request, reply) => {
      const done = await run(request, reply, 'platform_detach_own_space($1::uuid, $2::uuid)', [
        request.body.clinicId,
      ])
      if (!done) return reply
      request.log.info({ event: 'platform_account_detached', clinicId: request.body.clinicId })
      return { ok: true, changed: done.v }
    },
  )

  // Which outside services this server has keys for. Names only, never values.
  app.get('/platform/integrations', async (request, reply) => {
    if (!(await admin(request, reply))) return reply
    const has = (...names: string[]) => names.every((name) => Boolean(process.env[name]))
    return {
      integrations: {
        stripe: has('STRIPE_SECRET_KEY', 'STRIPE_BILLING_PRICE_MONTHLY'),
        stripeLive: (process.env.STRIPE_SECRET_KEY ?? '').startsWith('sk_live_'),
        resend: has('RESEND_API_KEY'),
        whatsapp: has('WHATSAPP_CLOUD_TOKEN', 'WHATSAPP_CLOUD_PHONE_ID'),
        openai: has('OPENAI_API_KEY'),
        sentry: has('SENTRY_DSN'),
        maps: has('GOOGLE_MAPS_API_KEY'),
        r2: has('R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'),
        push: pushReady(),
      },
    }
  })

  // ---------------------------------------------------------------- Leads
  app.get('/platform/leads', async (request, reply) => {
    const done = await run(request, reply, 'platform_leads_list($1::uuid)')
    return done ? { leads: done.v ?? [] } : reply
  })
  const saveLead = async (request: FastifyRequest, reply: FastifyReply, id: string | null) => {
    const done = await run(request, reply, 'platform_lead_save($1::uuid, $2::uuid, $3::jsonb)', [
      id,
      JSON.stringify(request.body),
    ])
    return done ? { id: done.v } : reply
  }
  app.post('/platform/leads', { schema: { body: leadBody } }, (request, reply) =>
    saveLead(request, reply, null),
  )
  app.put<{ Params: { id: string } }>(
    '/platform/leads/:id',
    { schema: { params: idParams, body: leadBody } },
    (request, reply) => saveLead(request, reply, request.params.id),
  )
  app.delete<{ Params: { id: string } }>(
    '/platform/leads/:id',
    { schema: { params: idParams } },
    async (request, reply) => {
      const done = await run(request, reply, 'platform_lead_delete($1::uuid, $2::uuid)', [
        request.params.id,
      ])
      return done ? { ok: true } : reply
    },
  )
  app.get<{ Params: { id: string } }>(
    '/platform/leads/:id/events',
    { schema: { params: idParams } },
    async (request, reply) => {
      const done = await run(request, reply, 'platform_lead_events_list($1::uuid, $2::uuid)', [
        request.params.id,
      ])
      return done ? { events: done.v ?? [] } : reply
    },
  )
  app.post<{ Params: { id: string }; Body: { kind: string; body?: string | null } }>(
    '/platform/leads/:id/events',
    {
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['kind'],
          additionalProperties: false,
          properties: {
            kind: { enum: ['note', 'whatsapp', 'instagram', 'call', 'email', 'visit'] },
            body: text(2000),
          },
        },
      },
    },
    async (request, reply) => {
      const done = await run(
        request,
        reply,
        'platform_lead_event_add($1::uuid, $2::uuid, $3, $4)',
        [request.params.id, request.body.kind, request.body.body ?? null],
      )
      return done ? { id: done.v } : reply
    },
  )

  // ---------------------------------------------------------------- Items
  app.get('/platform/items', async (request, reply) => {
    const done = await run(request, reply, 'platform_items_list($1::uuid)')
    return done ? { items: done.v ?? [] } : reply
  })
  const saveItem = async (request: FastifyRequest, reply: FastifyReply, id: string | null) => {
    const body = request.body as { kind: string; status: string }
    if (!itemStatuses[body.kind]?.includes(body.status))
      return reply.code(400).send({ error: 'Status inválido para este item' })
    const done = await run(request, reply, 'platform_item_save($1::uuid, $2::uuid, $3::jsonb)', [
      id,
      JSON.stringify(request.body),
    ])
    return done ? { id: done.v } : reply
  }
  app.post('/platform/items', { schema: { body: itemBody } }, (request, reply) =>
    saveItem(request, reply, null),
  )
  app.put<{ Params: { id: string } }>(
    '/platform/items/:id',
    { schema: { params: idParams, body: itemBody } },
    (request, reply) => saveItem(request, reply, request.params.id),
  )
  app.delete<{ Params: { id: string } }>(
    '/platform/items/:id',
    { schema: { params: idParams } },
    async (request, reply) => {
      const done = await run(request, reply, 'platform_item_delete($1::uuid, $2::uuid)', [
        request.params.id,
      ])
      return done ? { ok: true } : reply
    },
  )

  // ---------------------------------------------------------------- Referral closing
  app.post<{ Params: { id: string }; Body: { referralIds: string[]; note?: string | null } }>(
    '/platform/affiliates/:id/pay',
    {
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['referralIds'],
          additionalProperties: false,
          properties: {
            referralIds: {
              type: 'array',
              minItems: 1,
              maxItems: 500,
              items: { type: 'string', pattern: uuid },
            },
            note: text(300),
          },
        },
      },
    },
    async (request, reply) => {
      const done = await run(
        request,
        reply,
        'platform_affiliate_pay($1::uuid, $2::uuid, $3::uuid[], $4)',
        [request.params.id, request.body.referralIds, request.body.note ?? null],
      )
      if (!done) return reply
      request.log.info({ event: 'platform_affiliate_paid', affiliateId: request.params.id })
      return done.v
    },
  )

  // ---------------------------------------------------------------- Notifications
  app.get('/platform/notifications', async (request, reply) => {
    const done = await run(request, reply, 'platform_notifications_list($1::uuid)')
    if (!done) return reply
    return {
      ...(done.v as object),
      publicKey: pushReady() ? process.env.VAPID_PUBLIC_KEY : null,
    }
  })
  app.post<{ Body: { id?: string | null } }>(
    '/platform/notifications/read',
    {
      schema: {
        body: { type: 'object', additionalProperties: false, properties: { id: nullableId } },
      },
    },
    async (request, reply) => {
      const done = await run(request, reply, 'platform_notifications_read($1::uuid, $2::uuid)', [
        request.body.id ?? null,
      ])
      return done ? { ok: true } : reply
    },
  )
  app.put<{ Body: { muted: string[] } }>(
    '/platform/notifications/preferences',
    {
      schema: {
        body: {
          type: 'object',
          required: ['muted'],
          additionalProperties: false,
          properties: {
            muted: {
              type: 'array',
              maxItems: 6,
              uniqueItems: true,
              items: { enum: notificationKinds },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const done = await run(request, reply, 'platform_notifications_mute($1::uuid, $2::text[])', [
        request.body.muted,
      ])
      return done ? { ok: true } : reply
    },
  )
  app.put<{ Body: { endpoint: string; keys: { p256dh: string; auth: string } } }>(
    '/platform/push/subscription',
    {
      bodyLimit: 4096,
      schema: {
        body: {
          type: 'object',
          required: ['endpoint', 'keys'],
          additionalProperties: false,
          properties: {
            endpoint: { type: 'string', pattern: '^https://', maxLength: 2048 },
            keys: {
              type: 'object',
              required: ['p256dh', 'auth'],
              additionalProperties: false,
              properties: {
                p256dh: { type: 'string', minLength: 1, maxLength: 200 },
                auth: { type: 'string', minLength: 1, maxLength: 100 },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const { endpoint, keys } = request.body
      const done = await run(request, reply, 'platform_push_save($1::uuid, $2, $3, $4)', [
        endpoint,
        keys.p256dh,
        keys.auth,
      ])
      return done ? { ok: true } : reply
    },
  )
  app.post<{ Body: { endpoint: string } }>(
    '/platform/push/unsubscribe',
    {
      schema: {
        body: {
          type: 'object',
          required: ['endpoint'],
          additionalProperties: false,
          properties: { endpoint: { type: 'string', maxLength: 2048 } },
        },
      },
    },
    async (request, reply) => {
      const done = await run(request, reply, 'platform_push_remove($1::uuid, $2)', [
        request.body.endpoint,
      ])
      return done ? { ok: true } : reply
    },
  )
  app.post('/platform/push/test', async (request, reply) => {
    const done = await run(request, reply, 'platform_push_devices($1::uuid)')
    if (!done) return reply
    if (!pushReady())
      return reply.code(503).send({ error: 'Notificações indisponíveis neste servidor' })
    const sent = await Promise.all(
      (done.v as PushDevice[]).map((device) =>
        sendPlatformPush(
          database,
          device,
          {
            title: 'Notificações ligadas',
            body: 'É assim que os avisos da Kommite chegam aqui.',
            url: '/painel',
            tag: 'teste',
          },
          request.log,
        ),
      ),
    )
    return { sent: sent.filter(Boolean).length }
  })
}

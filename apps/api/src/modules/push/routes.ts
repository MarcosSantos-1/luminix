import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Authenticate } from '../../shared/tenant/authorized-route.js'
import type { SqlConnection } from '../../shared/database/migrations.js'
import type { TenantPool } from '../../shared/tenant/clinic-transaction.js'

const uuid = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
const categories = ['bookings', 'cancellations', 'presence', 'deposits'] as const

type SubscriptionBody = {
  kind: 'web' | 'expo'
  endpoint: string
  keys?: { p256dh: string; auth: string }
  muted?: (typeof categories)[number][]
}

const subscriptionBody = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'endpoint'],
  properties: {
    kind: { type: 'string', enum: ['web', 'expo'] },
    endpoint: { type: 'string', minLength: 10, maxLength: 2048 },
    keys: {
      type: 'object',
      additionalProperties: false,
      required: ['p256dh', 'auth'],
      properties: {
        p256dh: { type: 'string', maxLength: 200 },
        auth: { type: 'string', maxLength: 100 },
      },
    },
    muted: { type: 'array', maxItems: 4, uniqueItems: true, items: { enum: categories } },
  },
} as const

/** Devices that receive push notifications (ADR-041): staff per clinic, clients per account. */
export async function pushRoutes(
  app: FastifyInstance,
  authenticate: Authenticate,
  pool: TenantPool | undefined,
) {
  async function asIdentity(
    request: FastifyRequest,
    reply: FastifyReply,
    work: (connection: SqlConnection) => Promise<unknown>,
  ) {
    const identityId = await authenticate(request, reply)
    if (!identityId) return
    if (!pool) return reply.code(503).send({ error: 'Push unavailable' })
    const connection = await pool.connect()
    try {
      await connection.query('BEGIN')
      await connection.query("SELECT set_config('luminix.identity_id', $1, true)", [identityId])
      const result = await work(connection)
      await connection.query('COMMIT')
      return result ?? { ok: true }
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined)
      if ((error as { code?: string }).code === '42501')
        return reply.code(403).send({ error: 'Clinic access denied' })
      request.log.warn({ event: 'push_subscription_failed' }, 'Push subscription failed')
      return reply.code(503).send({ error: 'Push unavailable' })
    } finally {
      connection.release()
    }
  }

  const config = async () => ({ publicKey: process.env.VAPID_PUBLIC_KEY ?? null })
  app.get('/client/push/config', config)
  app.get('/clinics/:clinicId/push/config', config)

  const save =
    (audience: 'staff' | 'client') =>
    async (
      request: FastifyRequest<{ Params: { clinicId?: string }; Body: SubscriptionBody }>,
      reply: FastifyReply,
    ) => {
      const body = request.body
      if (body.kind === 'web' && !body.keys)
        return reply.code(400).send({ error: 'Web push needs keys' })
      return asIdentity(request, reply, (connection) =>
        connection.query('SELECT luminix.save_push_subscription($1,$2,$3,$4,$5,$6,$7)', [
          audience,
          audience === 'staff' ? request.params.clinicId : null,
          body.kind,
          body.endpoint,
          body.keys?.p256dh ?? null,
          body.keys?.auth ?? null,
          body.muted ?? [],
        ]),
      )
    }
  const remove = async (
    request: FastifyRequest<{ Body: { endpoint: string } }>,
    reply: FastifyReply,
  ) =>
    asIdentity(request, reply, (connection) =>
      connection.query('SELECT luminix.remove_push_subscription($1)', [request.body.endpoint]),
    )
  const removeBody = {
    type: 'object',
    additionalProperties: false,
    required: ['endpoint'],
    properties: { endpoint: { type: 'string', minLength: 10, maxLength: 2048 } },
  } as const
  const clinicParams = {
    type: 'object',
    required: ['clinicId'],
    properties: { clinicId: { type: 'string', pattern: uuid } },
  } as const

  app.put('/client/push/subscription', { schema: { body: subscriptionBody } }, save('client'))
  app.post('/client/push/unsubscribe', { schema: { body: removeBody } }, remove)
  app.put(
    '/clinics/:clinicId/push/subscription',
    { schema: { params: clinicParams, body: subscriptionBody } },
    save('staff'),
  )
  app.post(
    '/clinics/:clinicId/push/unsubscribe',
    { schema: { params: clinicParams, body: removeBody } },
    remove,
  )
}

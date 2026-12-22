import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { createStaffAuthenticator } from '../../shared/auth/staff-session.js'
import { withClinicTransaction, type TenantPool } from '../../shared/tenant/clinic-transaction.js'
import type { SqlConnection } from '../../shared/database/migrations.js'
import type { ClinicMail } from '../notifications/clinic-mail.js'
import { connectSubmitted, syncConnectStatus } from './connect-status.js'
import {
  connectReady,
  createConnectProvider,
  type ConnectProvider,
  type ConnectPurpose,
  type ConnectStatus,
} from './stripe-connect.js'

type Request = FastifyRequest<{ Params: { clinicId: string }; Body?: { purpose: ConnectPurpose } }>
type Binding = {
  account_id: string | null
  creation_key: string
  creation_started_at: Date | string
}

export async function paymentRoutes(
  app: FastifyInstance,
  authenticate: ReturnType<typeof createStaffAuthenticator>,
  pool: TenantPool | undefined,
  suppliedProvider?: ConnectProvider,
  /** Saves the status and e-mails the owner when Stripe answers (ADR-041). */
  notify?: { database: SqlConnection; mail?: ClinicMail },
) {
  let provider = suppliedProvider
  const attempts = new Map<string, { count: number; until: number }>()
  const params = {
    type: 'object',
    additionalProperties: false,
    required: ['clinicId'],
    properties: {
      clinicId: {
        type: 'string',
        pattern:
          '^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|[A-Za-z]{2}-[0-9]{4})$',
      },
    },
  }
  async function handle(request: Request, reply: FastifyReply, write: boolean) {
    reply.header('Cache-Control', 'no-store')
    const identityId = await authenticate(request, reply)
    if (!identityId) return
    if (!pool) return reply.code(503).send({ error: 'Recebimentos indisponíveis.' })
    try {
      const transaction = <T>(work: Parameters<typeof withClinicTransaction<T>>[4]) =>
        withClinicTransaction(pool, identityId, request.params.clinicId, 'settings:manage', work)
      // Check tenant and current grant BEFORE touching Stripe or its configuration.
      const clinicId = await transaction(async (_connection, tenant) => tenant.clinicId)
      const now = Date.now()
      for (const [key, attempt] of attempts) if (attempt.until <= now) attempts.delete(key)
      const key = `${identityId}:${clinicId}`
      const attempt = attempts.get(key)
      if ((attempt?.count ?? 0) >= 15 || (!attempt && attempts.size >= 10_000))
        return reply
          .code(429)
          .header('Retry-After', '60')
          .send({ error: 'Aguarde um minuto para tentar novamente.' })
      attempts.set(key, { count: (attempt?.count ?? 0) + 1, until: attempt?.until ?? now + 60_000 })
      provider ??= createConnectProvider()
      const context = await provider.context()
      const binding = await transaction(async (connection, tenant) => {
        const result = await connection.query(
          write && request.body?.purpose === 'onboarding'
            ? 'SELECT * FROM luminix.reserve_stripe_connect($1, $2, $3)'
            : 'SELECT account_id, creation_key, creation_started_at FROM luminix.stripe_connect_accounts WHERE clinic_id = $1 AND platform_account_id = $2 AND livemode = $3',
          [tenant.clinicId, context.platformAccountId, context.livemode],
        )
        return result.rows[0] as Binding | undefined
      })
      if (!write) {
        const status: ConnectStatus = binding?.account_id
          ? await provider.status(binding.account_id)
          : {
              state: binding ? 'pending' : 'not_started',
              chargesEnabled: false,
              payoutsEnabled: false,
              requirementsDue: 0,
              testMode: !context.livemode,
            }
        const notice =
          binding?.account_id && notify
            ? await syncConnectStatus(
                notify.database,
                notify.mail,
                binding.account_id,
                status,
                request.log,
              )
            : null
        const inApp = await transaction(async (connection, tenant) => {
          const row = (
            await connection.query(
              'SELECT accept_in_app, guide_done_at, package_payment_mode FROM luminix.payment_preferences WHERE clinic_id = $1',
              [tenant.clinicId],
            )
          ).rows[0]
          return {
            enabled: row?.accept_in_app === true,
            guideDone: Boolean(row?.guide_done_at),
            packageMode: (row?.package_payment_mode ?? 'clinic_only') as string,
          }
        })
        return {
          status,
          ready: connectReady(status),
          // Sent with nothing left to fill: the setup goes on while Stripe reviews.
          submitted: connectSubmitted(status),
          notice,
          inApp,
        }
      }
      const purpose = request.body!.purpose
      if (!binding) return reply.code(409).send({ error: 'Configure os recebimentos primeiro.' })
      let accountId = binding.account_id
      if (!accountId) {
        if (purpose !== 'onboarding')
          return reply.code(409).send({ error: 'Conclua o cadastro Stripe primeiro.' })
        // Stripe may prune idempotency keys after 24h. Never silently create a second account.
        if (now - new Date(binding.creation_started_at).getTime() >= 23 * 60 * 60 * 1000)
          return reply.code(409).send({
            error:
              'Precisamos verificar uma tentativa anterior de conexão. Entre em contato com o suporte antes de continuar.',
          })
        accountId = await provider.create(clinicId, binding.creation_key)
        const createdAccountId = accountId
        await transaction(async (connection, tenant) => {
          await connection.query('SELECT luminix.bind_stripe_connect($1, $2, $3, $4, $5)', [
            tenant.clinicId,
            context.platformAccountId,
            context.livemode,
            binding.creation_key,
            createdAccountId,
          ])
        })
      }
      // External calls never hold a DB transaction or authorization locks open.
      await transaction(async () => undefined)
      const clientSecret = await provider.session(accountId, purpose)
      await transaction(async () => undefined)
      request.log.info({ event: 'stripe_connect_session_created', clinicId, identityId, purpose })
      return { clientSecret, publishableKey: context.publishableKey, testMode: !context.livemode }
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode === 403)
        return reply
          .code(403)
          .send({ error: 'Você não tem permissão para configurar os recebimentos desta clínica.' })
      // The cause goes to the log only: Stripe's codes and message carry no keys or client data.
      const cause = error as { type?: string; code?: string; requestId?: string; message?: string }
      request.log.warn({
        event: 'stripe_connect_unavailable',
        type: cause.type,
        code: cause.code,
        stripeRequestId: cause.requestId,
        reason: cause.message?.slice(0, 300),
      })
      return reply.code(503).send({
        error:
          'Não foi possível acessar a Stripe. Tente novamente em instantes; seu cadastro salvo será retomado.',
      })
    }
  }
  app.get('/clinics/:clinicId/payments/connect', { schema: { params } }, (request, reply) =>
    handle(request as Request, reply, false),
  )
  app.post(
    '/clinics/:clinicId/payments/connect/session',
    {
      bodyLimit: 1024,
      schema: {
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['purpose'],
          properties: {
            purpose: { type: 'string', enum: ['onboarding', 'management', 'payments', 'payouts'] },
          },
        },
      },
    },
    (request, reply) => handle(request as Request, reply, true),
  )

  // "Clientes pagam pelo app" on/off (ADR-041). On needs an account already sent to Stripe;
  // clients only see Pix/card once Stripe approves it.
  app.put<{ Params: { clinicId: string }; Body: { enabled: boolean } }>(
    '/clinics/:clinicId/payments/in-app',
    {
      bodyLimit: 256,
      schema: {
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enabled'],
          properties: { enabled: { type: 'boolean' } },
        },
      },
    },
    async (request, reply) => {
      const identityId = await authenticate(request, reply)
      if (!identityId) return
      if (!pool) return reply.code(503).send({ error: 'Recebimentos indisponíveis.' })
      try {
        await withClinicTransaction(
          pool,
          identityId,
          request.params.clinicId,
          'settings:manage',
          async (connection, tenant) => {
            await connection.query('SELECT luminix.set_in_app_payments($1::uuid, $2)', [
              tenant.clinicId,
              request.body.enabled,
            ])
          },
          { guardWrites: true },
        )
        return { enabled: request.body.enabled }
      } catch (error) {
        const code = error as { code?: string; statusCode?: number }
        if (code.statusCode === 402) return reply.code(402).send({ error: 'Subscription required' })
        if (code.statusCode === 403) return reply.code(403).send({ error: 'Clinic access denied' })
        if (code.code === '55000')
          return reply.code(409).send({ error: 'Connect account not submitted' })
        return reply.code(503).send({ error: 'Recebimentos indisponíveis.' })
      }
    },
  )

  // How packages are paid (ADR-044): at the space, in the app (cash) or the client chooses.
  app.put<{ Params: { clinicId: string }; Body: { mode: 'clinic_only' | 'in_app' | 'both' } }>(
    '/clinics/:clinicId/payments/package-mode',
    {
      bodyLimit: 256,
      schema: {
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['mode'],
          properties: { mode: { type: 'string', enum: ['clinic_only', 'in_app', 'both'] } },
        },
      },
    },
    async (request, reply) => {
      const identityId = await authenticate(request, reply)
      if (!identityId) return
      if (!pool) return reply.code(503).send({ error: 'Recebimentos indisponíveis.' })
      try {
        await withClinicTransaction(
          pool,
          identityId,
          request.params.clinicId,
          'settings:manage',
          async (connection, tenant) => {
            await connection.query('SELECT luminix.set_package_payment_mode($1::uuid, $2)', [
              tenant.clinicId,
              request.body.mode,
            ])
          },
          { guardWrites: true },
        )
        return { mode: request.body.mode }
      } catch (error) {
        const code = error as { code?: string; statusCode?: number }
        if (code.statusCode === 402) return reply.code(402).send({ error: 'Subscription required' })
        if (code.statusCode === 403) return reply.code(403).send({ error: 'Clinic access denied' })
        if (code.code === '55000') return reply.code(409).send({ error: 'In-app payments off' })
        return reply.code(503).send({ error: 'Recebimentos indisponíveis.' })
      }
    },
  )

  app.post<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/payments/guide-done',
    { bodyLimit: 64, schema: { params } },
    async (request, reply) => {
      const identityId = await authenticate(request, reply)
      if (!identityId) return
      if (!pool) return reply.code(503).send({ error: 'Recebimentos indisponíveis.' })
      try {
        await withClinicTransaction(
          pool,
          identityId,
          request.params.clinicId,
          'settings:manage',
          async (connection, tenant) => {
            await connection.query('SELECT luminix.finish_payments_guide($1::uuid)', [
              tenant.clinicId,
            ])
          },
          { guardWrites: true },
        )
        return { done: true }
      } catch (error) {
        if ((error as { statusCode?: number }).statusCode === 402)
          return reply.code(402).send({ error: 'Subscription required' })
        if ((error as { statusCode?: number }).statusCode === 403)
          return reply.code(403).send({ error: 'Clinic access denied' })
        return reply.code(503).send({ error: 'Recebimentos indisponíveis.' })
      }
    },
  )
}

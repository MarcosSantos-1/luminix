import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import {
  createAuthorizedRoute,
  clinicRefParams,
  type Authenticate,
} from '../../shared/tenant/authorized-route.js'
import type { TenantPool } from '../../shared/tenant/clinic-transaction.js'
import type { TenantContext } from '../../shared/tenant/tenant-context.js'
import { uuidSchema } from '../../shared/tenant/route-helpers.js'
import { r2MarketingStorage, type MarketingStorage } from './engine/storage.js'
import { instagramConfig, InstagramError, type Instagram, type Target } from './instagram.js'

const STATE_MS = 15 * 60_000
const REFRESH_BEFORE_MS = 15 * 86_400_000

const messages: Record<InstagramError['reason'], string> = {
  account: 'Instagram account is not professional',
  expired: 'Instagram connection expired',
  rejected: 'Instagram refused the request',
  unavailable: 'Instagram unavailable',
  unknown: 'Instagram did not confirm',
}

type Request = FastifyRequest<{ Params: { clinicId: string } }>

const body = (properties: Record<string, object>, required = Object.keys(properties)) => ({
  type: 'object',
  additionalProperties: false,
  required,
  properties,
})

/** Publishing a ready piece on the space's own Instagram (ADR-053). Always an explicit tap. */
export async function instagramRoutes(
  app: FastifyInstance,
  authenticate: Authenticate,
  pool: TenantPool | undefined,
  deps: { instagram?: Instagram; storage?: MarketingStorage } = {},
) {
  const authorized = createAuthorizedRoute(authenticate, pool)
  const instagram = deps.instagram ?? instagramConfig()
  const storage = deps.storage ?? r2MarketingStorage
  const base = '/clinics/:clinicId/marketing/ai/instagram'

  async function inTenant<T>(
    request: Request,
    reply: FastifyReply,
    work: (connection: SqlConnection, tenant: TenantContext) => Promise<T>,
  ): Promise<{ value: T } | null> {
    let done: { value: T } | null = null
    await authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
      done = { value: await work(connection, tenant) }
    })
    return reply.sent ? null : done
  }

  const failed = (request: Request, reply: FastifyReply, error: unknown) => {
    const reason = error instanceof InstagramError ? error.reason : 'unavailable'
    // The message is Instagram's own error text; it carries no token.
    request.log.warn({ event: 'instagram_failed', reason, error: (error as Error).message })
    return reply.code(reason === 'unavailable' ? 503 : 409).send({ error: messages[reason] })
  }

  const stateFor = (tenant: TenantContext, expires: number) =>
    `${tenant.clinicId}.${expires}.${instagram!.sign(`${tenant.clinicId}.${tenant.membershipId}.${expires}`)}`

  app.get<{ Params: { clinicId: string } }>(
    base,
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        const account = (
          await connection.query(
            `SELECT username, expires_at <= now() AS expired
               FROM luminix.instagram_connections WHERE clinic_id = $1`,
            [tenant.clinicId],
          )
        ).rows[0]
        const published = (
          await connection.query(
            `SELECT generation_id, target FROM luminix.instagram_publications
              WHERE clinic_id = $1 AND status = 'published' ORDER BY created_at DESC LIMIT 200`,
            [tenant.clinicId],
          )
        ).rows
        return {
          available: Boolean(instagram),
          username: account ? String(account.username) : null,
          expired: Boolean(account?.expired),
          published: published.map((row) => ({
            generationId: String(row.generation_id),
            target: String(row.target),
          })),
        }
      }),
  )

  app.post<{ Params: { clinicId: string } }>(
    `${base}/connect`,
    { schema: { params: clinicRefParams } },
    async (request, reply) => {
      if (!instagram) return reply.code(503).send({ error: 'Instagram not configured' })
      return authorized(request, reply, 'marketing:manage', async (_connection, tenant) => ({
        url: instagram.authorizeUrl(stateFor(tenant, Date.now() + STATE_MS)),
      }))
    },
  )

  app.post<{ Params: { clinicId: string }; Body: { code: string; state: string } }>(
    `${base}/complete`,
    {
      // The one-time code is a credential: keep this route's body out of any log.
      schema: {
        params: clinicRefParams,
        body: body({
          code: { type: 'string', minLength: 1, maxLength: 1024 },
          state: { type: 'string', minLength: 1, maxLength: 200 },
        }),
      },
    },
    async (request, reply) => {
      if (!instagram) return reply.code(503).send({ error: 'Instagram not configured' })
      const { code, state } = request.body
      const allowed = await inTenant(request, reply, async (_connection, tenant) => {
        const expires = Number(state.split('.')[1])
        // Signed for this space and this person: a link made by someone else does not count.
        if (!(expires > Date.now()) || state !== stateFor(tenant, expires))
          throw Object.assign(new Error('Invalid Instagram return'), { statusCode: 400 })
      })
      if (!allowed) return reply
      let account
      try {
        account = await instagram.connect(code.replace(/#_$/, ''))
      } catch (error) {
        return failed(request, reply, error)
      }
      return authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query('SELECT luminix.save_instagram_connection($1, $2, $3, $4, $5)', [
          tenant.clinicId,
          account.userId,
          account.username,
          instagram.seal(account.token),
          account.expiresAt.toISOString(),
        ])
        return { username: account.username }
      })
    },
  )

  app.post<{ Params: { clinicId: string } }>(
    `${base}/disconnect`,
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query('SELECT luminix.delete_instagram_connection($1)', [tenant.clinicId])
        return { disconnected: true }
      }),
  )

  app.post<{
    Params: { clinicId: string }
    Body: { generationId: string; target: Target; caption?: string; requestKey: string }
  }>(
    `${base}/publish`,
    {
      bodyLimit: 16384,
      schema: {
        params: clinicRefParams,
        body: body(
          {
            generationId: uuidSchema,
            target: { type: 'string', enum: ['feed', 'story'] },
            caption: { type: 'string', maxLength: 2200 },
            requestKey: uuidSchema,
          },
          ['generationId', 'target', 'requestKey'],
        ),
      },
    },
    async (request, reply) => {
      if (!instagram) return reply.code(503).send({ error: 'Instagram not configured' })
      const { generationId, target, caption, requestKey } = request.body
      const loaded = await inTenant(request, reply, async (connection, tenant) => {
        const account = (
          await connection.query(
            `SELECT ig_user_id, username, token_cipher, expires_at
               FROM luminix.instagram_connections WHERE clinic_id = $1 AND expires_at > now()`,
            [tenant.clinicId],
          )
        ).rows[0]
        if (!account) throw Object.assign(new Error(messages.expired), { statusCode: 409 })
        const piece = (
          await connection.query(
            `SELECT final_key, format FROM luminix.marketing_generations
              WHERE clinic_id = $1 AND id = $2 AND status IN ('ready', 'attention')`,
            [tenant.clinicId, generationId],
          )
        ).rows[0]
        const key = String(piece?.final_key ?? '')
        if (!key.startsWith(`${tenant.clinicId}/marketing/`))
          throw Object.assign(new Error('Not found'), { code: 'P0002' })
        // The feed only takes pictures from 4:5 to 1.91:1; a banner is for the app.
        if (piece!.format === 'banner' || (target === 'feed' && piece!.format === 'story'))
          throw Object.assign(new Error('Format not accepted there'), { statusCode: 400 })
        const claimed = (
          await connection.query(
            'SELECT luminix.claim_instagram_publication($1, $2, $3, $4) AS claimed',
            [tenant.clinicId, requestKey, generationId, target],
          )
        ).rows[0]?.claimed
        if (!claimed)
          throw Object.assign(new Error('Publication already sent'), { statusCode: 409 })
        return { account, key }
      })
      if (!loaded) return reply
      const { account, key } = loaded.value

      let token = ''
      let renewed: { token: string; expiresAt: Date } | null = null
      let mediaId: string | null = null
      let failure: unknown
      try {
        token = instagram.open(String(account.token_cipher))
        const expiresAt = new Date(String(account.expires_at)).getTime()
        if (expiresAt - Date.now() < REFRESH_BEFORE_MS) {
          // Best effort: the current token still works if the renewal does not.
          renewed = await instagram.refresh(token).catch(() => null)
          if (renewed) token = renewed.token
        }
        mediaId = await instagram.publish({
          userId: String(account.ig_user_id),
          token,
          imageUrl: await storage.url(key),
          target,
          caption,
        })
      } catch (error) {
        failure = error
      }
      const unknown = failure instanceof InstagramError && failure.reason === 'unknown'
      const saved = await inTenant(request, reply, async (connection, tenant) => {
        if (renewed)
          await connection.query('SELECT luminix.save_instagram_connection($1, $2, $3, $4, $5)', [
            tenant.clinicId,
            account.ig_user_id,
            account.username,
            instagram.seal(renewed.token),
            renewed.expiresAt.toISOString(),
          ])
        // Without an answer it stays "sending": never offered again as if it had failed.
        if (!unknown)
          await connection.query('SELECT luminix.finish_instagram_publication($1, $2, $3, $4)', [
            tenant.clinicId,
            requestKey,
            mediaId ? 'published' : 'failed',
            mediaId,
          ])
      })
      if (!saved) return reply
      if (failure) return failed(request, reply, failure)
      return { published: true }
    },
  )
}

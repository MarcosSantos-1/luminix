import type { FastifyInstance } from 'fastify'

import { createStaffAuthenticator, type AuthDependencies } from '../../shared/auth/staff-session.js'
import { passwordResetEmail } from '../../shared/integrations/email/access-email.js'
import { createAuthorizedRoute, clinicRefParams } from '../../shared/tenant/authorized-route.js'
import { uuidSchema } from '../../shared/tenant/route-helpers.js'
import { passwordResetUrl } from './password-reset.js'

/** "marcos@icloud.com" → "ma••••@icloud.com": enough to recognise, not to copy. */
export function maskEmail(email: string) {
  const [name = '', domain = ''] = email.split('@')
  return `${name.slice(0, 2)}••••@${domain}`
}

/**
 * Account recovery asked by the space for a client who cannot sign in. The link goes only to the
 * address of the sign-in account, never to the e-mail typed on the record: changing the record
 * must not be a way to take over the account (and her health data).
 */
export async function accountRecoveryRoutes(app: FastifyInstance, dependencies: AuthDependencies) {
  const authorized = createAuthorizedRoute(
    createStaffAuthenticator(dependencies, 30, 120),
    dependencies.tenantPool,
  )
  const sends = new Map<string, { count: number; until: number }>()
  const limited = (key: string) => {
    const now = Date.now()
    for (const [entry, value] of sends) if (value.until <= now) sends.delete(entry)
    const current = sends.get(key)
    if ((current?.count ?? 0) >= 3) return true
    sends.set(key, { count: (current?.count ?? 0) + 1, until: current?.until ?? now + 3_600_000 })
    return false
  }
  const params = {
    type: 'object',
    additionalProperties: false,
    required: ['clinicId', 'clientId'],
    properties: { ...clinicRefParams.properties, clientId: uuidSchema },
  } as const
  const url = '/clinics/:clinicId/clients/:clientId/account-recovery'

  /** The sign-in e-mail behind the record; null when she has no account. */
  async function accountEmail(clinicId: string, clientId: string, connection: Query) {
    const uid = (
      await connection.query('SELECT luminix.staff_client_account_uid($1, $2) AS uid', [
        clinicId,
        clientId,
      ])
    ).rows[0]?.uid
    if (!uid || !dependencies.staffDirectory) return null
    const found = (await dependencies.staffDirectory.describe([String(uid)])).get(String(uid))
    return found && !found.disabled && found.email ? found.email : null
  }

  app.get<{ Params: { clinicId: string; clientId: string } }>(
    url,
    { schema: { params } },
    async (request, reply) =>
      authorized(request, reply, 'client:manage', async (connection, tenant) => {
        const email = await accountEmail(tenant.clinicId, request.params.clientId, connection)
        return { email: email ? maskEmail(email) : null }
      }),
  )

  app.post<{ Params: { clinicId: string; clientId: string } }>(
    url,
    { bodyLimit: 64, schema: { params } },
    async (request, reply) => {
      let email: string | null = null
      const result = await authorized(
        request,
        reply,
        'client:manage',
        async (connection, tenant) => {
          email = await accountEmail(tenant.clinicId, request.params.clientId, connection)
          return null
        },
      )
      if (reply.sent) return result
      const to = email as string | null
      if (!to) return reply.code(404).send({ error: 'No account' })
      const { mailer, staffDirectory } = dependencies
      if (!mailer || !staffDirectory?.passwordReset)
        return reply.code(503).send({ error: 'E-mail unavailable' })
      if (limited(request.params.clientId))
        return reply.code(429).send({ error: 'Too many requests' })
      try {
        const reset = await staffDirectory.passwordReset(to)
        const link = reset && passwordResetUrl('cliente', reset.code, dependencies.adminOrigin)
        if (!reset || !link) throw new Error('Recovery link unavailable')
        await mailer.send(passwordResetEmail({ to, name: reset.name, link, area: 'cliente' }))
      } catch {
        request.log.warn({ event: 'account_recovery_failed' })
        return reply.code(503).send({ error: 'E-mail unavailable' })
      }
      request.log.info({ event: 'account_recovery_sent' })
      return { email: maskEmail(to) }
    },
  )
}

type Query = {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>
}

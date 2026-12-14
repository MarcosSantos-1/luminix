import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

import type { SqlConnection } from '../../shared/database/migrations.js'
import { accessRecoveryEmail } from '../../shared/integrations/email/access-email.js'
import type { Mailer } from '../../shared/integrations/email/mailer.js'
import type {
  StaffAccountInfo,
  StaffDirectory,
} from '../../shared/integrations/firebase/staff-directory.js'
import { maskEmail } from '../auth/account-recovery.js'

type Admin = (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>

export type MemberAccessDependencies = {
  staffDirectory?: StaffDirectory
  adminOrigin?: string
}

const uuid = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Admin origin for the sign-in link (HTTPS, or localhost outside production). */
function adminBase(raw: string | undefined) {
  const dev = process.env.NODE_ENV !== 'production'
  try {
    const url = new URL(raw || (dev ? 'http://localhost:3000' : ''))
    return url.protocol === 'https:' || (dev && url.hostname === 'localhost') ? url.origin : null
  } catch {
    return null
  }
}

/**
 * Kommite panel: who signs in to a space (owner and team) and how, and the recovery of a lost
 * access. Recovery keeps the account (same UID, so every space and its data stay), puts the new
 * e-mail on it, drops the password and the Google/Apple links, signs it out everywhere and mails
 * a one-time sign-in link to the new address, which opens the first access to create a password.
 */
export function memberAccessRoutes(
  app: FastifyInstance,
  admin: Admin,
  database: SqlConnection,
  mailer: Mailer | undefined,
  dependencies: MemberAccessDependencies,
) {
  const { staffDirectory } = dependencies
  const resets = new Map<string, number[]>()
  const params = {
    type: 'object',
    properties: { clinicId: { type: 'string', pattern: uuid } },
  } as const

  app.get<{ Params: { clinicId: string } }>(
    '/platform/clinics/:clinicId/members',
    { schema: { params } },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      const result = await database.query(
        'SELECT luminix.platform_clinic_members($1::uuid, $2::uuid) AS v',
        [identity, request.params.clinicId],
      )
      const rows = (result.rows[0]?.v ?? []) as Record<string, unknown>[]
      let accounts = new Map<string, StaffAccountInfo>()
      try {
        accounts =
          (await staffDirectory?.describe(
            rows.map((row) => String(row.uid ?? '')).filter(Boolean),
          )) ?? accounts
      } catch {
        request.log.warn({ event: 'platform_members_directory_unavailable' })
      }
      return {
        members: rows.map((row) => {
          const account = accounts.get(String(row.uid ?? ''))
          return {
            id: String(row.id),
            name: (row.name ? String(row.name) : '') || account?.name || '',
            email: account?.email ?? (row.contactEmail ? String(row.contactEmail) : null),
            role: String(row.role),
            spaces: Number(row.spaces ?? 1),
            disabled: account?.disabled ?? row.identityStatus !== 'active',
            providers: account?.providers ?? [],
            lastSignInAt: account?.lastSignInAt ?? null,
            lastSeenAt: row.lastSeenAt ?? null,
          }
        }),
      }
    },
  )

  app.post<{ Params: { clinicId: string; memberId: string }; Body: { email: string } }>(
    '/platform/clinics/:clinicId/members/:memberId/reset-access',
    {
      bodyLimit: 1024,
      schema: {
        params: {
          type: 'object',
          properties: {
            clinicId: { type: 'string', pattern: uuid },
            memberId: { type: 'string', pattern: uuid },
          },
        },
        body: {
          type: 'object',
          required: ['email'],
          additionalProperties: false,
          properties: { email: { type: 'string', minLength: 5, maxLength: 254 } },
        },
      },
    },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      const email = request.body.email.trim().toLowerCase()
      if (!emailPattern.test(email)) return reply.code(400).send({ error: 'E-mail inválido' })
      const base = adminBase(dependencies.adminOrigin)
      if (!mailer || !staffDirectory?.resetAccess || !base)
        return reply.code(503).send({ error: 'Recuperação indisponível neste servidor' })
      // A few per hour: a mistake can be redone, a stolen panel session cannot sweep accounts.
      const now = Date.now()
      const recent = (resets.get(identity) ?? []).filter((at) => at > now - 3_600_000)
      if (recent.length >= 10)
        return reply.code(429).send({ error: 'Muitas recuperações seguidas. Aguarde um pouco.' })
      resets.set(identity, [...recent, now])

      const found = await database.query(
        'SELECT * FROM luminix.platform_member_account($1::uuid, $2::uuid, $3::uuid)',
        [identity, request.params.clinicId, request.params.memberId],
      )
      const member = found.rows[0]
      if (!member?.firebase_uid) return reply.code(404).send({ error: 'Acesso não encontrado' })
      const uid = String(member.firebase_uid)
      try {
        await staffDirectory.resetAccess(uid, email)
      } catch (error) {
        const code = (error as { code?: string }).code ?? ''
        if (code === 'auth/email-already-exists')
          return reply
            .code(409)
            .send({ error: 'Este e-mail já é de outro acesso no Luminix. Use outro endereço.' })
        if (code === 'auth/invalid-email') return reply.code(400).send({ error: 'E-mail inválido' })
        request.log.warn({ event: 'platform_access_reset_failed', code })
        return reply.code(502).send({ error: 'O Firebase não aceitou a troca. Tente de novo.' })
      }
      await database.query(
        'SELECT luminix.platform_member_email_changed($1::uuid, $2::uuid, $3::uuid, $4)',
        [identity, request.params.clinicId, request.params.memberId, email],
      )
      request.log.info({
        event: 'platform_access_reset',
        adminId: identity,
        memberId: request.params.memberId,
        to: maskEmail(email),
      })
      try {
        const continueUrl = `${base}/login?acesso=link&c=${encodeURIComponent(request.params.clinicId)}`
        const link = await staffDirectory.signInLink(email, continueUrl)
        if (!link) throw new Error('Link unavailable')
        await mailer.send(
          accessRecoveryEmail({
            to: email,
            name: String(member.display_name ?? ''),
            clinicName: String(member.clinic_name ?? ''),
            link,
          }),
        )
      } catch {
        request.log.warn({ event: 'platform_access_reset_mail_failed' })
        // The account already changed: say so, so the panel can send the link again.
        return reply.code(502).send({
          error: 'O acesso foi redefinido, mas o e-mail não saiu. Clique em reenviar.',
          reset: true,
        })
      }
      return { ok: true, email }
    },
  )

  // Sends the sign-in link again to the current address (expired, lost or failed e-mail).
  app.post<{ Params: { clinicId: string; memberId: string } }>(
    '/platform/clinics/:clinicId/members/:memberId/access-link',
    {
      schema: {
        params: {
          type: 'object',
          properties: {
            clinicId: { type: 'string', pattern: uuid },
            memberId: { type: 'string', pattern: uuid },
          },
        },
      },
    },
    async (request, reply) => {
      const identity = await admin(request, reply)
      if (!identity) return reply
      const base = adminBase(dependencies.adminOrigin)
      if (!mailer || !staffDirectory || !base)
        return reply.code(503).send({ error: 'E-mail indisponível neste servidor' })
      const found = await database.query(
        'SELECT * FROM luminix.platform_member_account($1::uuid, $2::uuid, $3::uuid)',
        [identity, request.params.clinicId, request.params.memberId],
      )
      const member = found.rows[0]
      if (!member?.firebase_uid) return reply.code(404).send({ error: 'Acesso não encontrado' })
      const account = (await staffDirectory.describe([String(member.firebase_uid)])).get(
        String(member.firebase_uid),
      )
      if (!account?.email || account.disabled)
        return reply.code(404).send({ error: 'Este acesso não tem e-mail para receber o link' })
      try {
        const continueUrl = `${base}/login?acesso=link&c=${encodeURIComponent(request.params.clinicId)}`
        const link = await staffDirectory.signInLink(account.email, continueUrl)
        if (!link) throw new Error('Link unavailable')
        await mailer.send(
          accessRecoveryEmail({
            to: account.email,
            name: String(member.display_name ?? account.name ?? ''),
            clinicName: String(member.clinic_name ?? ''),
            link,
          }),
        )
      } catch {
        request.log.warn({ event: 'platform_access_link_failed' })
        return reply.code(502).send({ error: 'O e-mail não saiu. Tente de novo.' })
      }
      request.log.info({ event: 'platform_access_link_sent', memberId: request.params.memberId })
      return { ok: true, email: account.email }
    },
  )
}

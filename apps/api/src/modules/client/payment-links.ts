import type { FastifyInstance } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import { pixCopyPaste, type PixKeyType } from '../../shared/pix.js'
import { publicMediaUrl } from '../clinics/media-storage.js'
import {
  createOnlinePaymentsProvider,
  type OnlinePaymentsProvider,
} from '../payments/online-checkout.js'
import { hashLinkToken, linkTokenPattern } from './appointment-links.js'

// Link de pagamento do sinal (ADR-052 §6). No login: the link itself is the credential. Same
// token shape and storage as the confirmation link (ADR-038): only its SHA-256 is kept.

/** Public page of the link on the site; localhost only outside production. */
export function paymentLinkUrl(token: string) {
  const fallback = process.env.NODE_ENV !== 'production' ? 'http://localhost:3001' : undefined
  const raw = process.env.PUBLIC_CLINIC_WEB_ORIGIN || fallback
  if (!raw) return null
  try {
    const url = new URL(raw)
    const local = url.hostname === 'localhost' && process.env.NODE_ENV !== 'production'
    if (url.protocol !== 'https:' && !local) return null
    return `${url.origin}/pagar/${token}`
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

type Link = {
  clinic: {
    name: string
    slug: string | null
    theme: string | null
    logoKey: string | null
    whatsapp: string | null
  }
  open: boolean
  appointment: { id: string; firstName: string; service: string; startsAt: string }
  deposit: { cents: number; status: string } | null
  online: { status: string; cents: number | null } | null
  pix: { keyType: PixKeyType; key: string; holder: string; city: string } | null
}

/** What the page shows. The Pix code only while the deposit is still owed. */
export function paymentLinkView(link: Link) {
  const { logoKey, ...clinic } = link.clinic
  const owed = link.open && link.deposit?.status === 'awaiting'
  return {
    clinic: { ...clinic, logoUrl: logoUrl(logoKey) },
    open: link.open,
    appointment: link.appointment,
    deposit: link.deposit,
    online: link.online,
    pix:
      owed && link.pix && link.deposit
        ? {
            code: pixCopyPaste({
              ...link.pix,
              amountCents: link.deposit.cents,
              reference: `LX${link.appointment.id.replace(/-/g, '').slice(0, 10)}`,
            }),
            key: link.pix.key,
            keyType: link.pix.keyType,
            holder: link.pix.holder,
          }
        : null,
  }
}

/** Under /client/ for the client-area CORS; own budget per IP, like the confirmation link. */
export async function paymentLinkRoutes(
  app: FastifyInstance,
  database: SqlConnection,
  onlinePayments?: OnlinePaymentsProvider | null,
) {
  let provider = onlinePayments
  const payments = () => {
    if (provider === undefined) provider = createOnlinePaymentsProvider()
    return provider
  }
  const attempts = new Map<string, { count: number; until: number }>()
  const limited = (ip: string) => {
    const now = Date.now()
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key)
    const current = attempts.get(ip)
    if ((current?.count ?? 0) >= 30 || (!current && attempts.size >= 10_000)) return true
    attempts.set(ip, { count: (current?.count ?? 0) + 1, until: current?.until ?? now + 60_000 })
    return false
  }
  const params = {
    type: 'object',
    additionalProperties: false,
    required: ['token'],
    properties: { token: { type: 'string', pattern: linkTokenPattern } },
  } as const

  app.get<{ Params: { token: string } }>(
    '/client/payment-links/:token',
    { schema: { params } },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store').header('Referrer-Policy', 'no-referrer')
      if (limited(request.ip))
        return reply.code(429).header('Retry-After', '60').send({ error: 'Too many requests' })
      try {
        const result = await database.query('SELECT luminix.read_payment_link($1) AS link', [
          hashLinkToken(request.params.token),
        ])
        const link = (result.rows[0]?.link ?? null) as Link | null
        if (!link) return reply.code(404).send({ error: 'Link not found' })
        return paymentLinkView(link)
      } catch {
        request.log.warn({ event: 'payment_link_unavailable' })
        return reply.code(503).send({ error: 'Link unavailable' })
      }
    },
  )

  // "Já paguei" (Pix do espaço): the space checks the bank and confirms.
  app.post<{ Params: { token: string } }>(
    '/client/payment-links/:token/paid',
    { bodyLimit: 512, schema: { params } },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store')
      if (limited(request.ip))
        return reply.code(429).header('Retry-After', '60').send({ error: 'Too many requests' })
      try {
        await database.query('SELECT luminix.report_payment_link($1)', [
          hashLinkToken(request.params.token),
        ])
        return { ok: true }
      } catch (error) {
        const code = (error as { code?: string }).code
        if (code === 'P0002') return reply.code(404).send({ error: 'Link not found' })
        if (code === '55000') return reply.code(409).send({ error: 'Deposit unavailable' })
        request.log.warn({ event: 'payment_link_report_unavailable' })
        return reply.code(503).send({ error: 'Link unavailable' })
      }
    },
  )

  // Payment through the app (Stripe): back to the open Checkout of the visit.
  app.post<{ Params: { token: string } }>(
    '/client/payment-links/:token/checkout',
    { bodyLimit: 512, schema: { params } },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store')
      if (limited(request.ip))
        return reply.code(429).header('Retry-After', '60').send({ error: 'Too many requests' })
      const stripe = payments()
      if (!stripe) return reply.code(503).send({ error: 'Payment unavailable' })
      let open: { account_id: string; session_id: string } | undefined
      try {
        open = (
          await database.query('SELECT * FROM luminix.payment_link_checkout($1)', [
            hashLinkToken(request.params.token),
          ])
        ).rows[0] as typeof open
      } catch {
        request.log.warn({ event: 'payment_link_checkout_unavailable' })
        return reply.code(503).send({ error: 'Link unavailable' })
      }
      if (!open) return reply.code(409).send({ error: 'Payment closed' })
      try {
        const url = await stripe.openUrl(String(open.account_id), String(open.session_id))
        if (!url) return reply.code(409).send({ error: 'Payment closed' })
        return { url }
      } catch {
        return reply.code(503).send({ error: 'Payment unavailable' })
      }
    },
  )
}

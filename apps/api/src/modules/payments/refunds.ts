import type { FastifyBaseLogger } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import type { OnlinePaymentsProvider } from './online-checkout.js'

// Refund queue of payments made in the app (ADR-040, etapa 2). Database marks what is due
// (claim_due_refunds / staff_request_refund); Stripe is called outside any transaction; the
// result is written by finish_refund. A failure stays "failed" and the team can retry.

export type RefundRow = {
  clinic_id: string
  payment_id: string
  account_id: string
  session_id: string
  payment_intent_id: string | null
  amount_cents: number
  /** What Stripe should return now. Omitted on older rows: the whole payment. */
  refund_cents?: number | null
}

/**
 * What marking the visit `a` as no-show would do with the money paid in the app: same math as
 * claim_due_refunds. Null when nothing moves by itself (not paid there, package, already handled).
 */
export const noShowRefundSql = `(SELECT json_build_object(
         'refundCents', op.amount_cents - least(op.amount_cents, op.deposit_cap_cents,
           round(op.amount_cents * op.no_show_retention_percent / 100.0)::integer),
         'keptCents', least(op.amount_cents, op.deposit_cap_cents,
           round(op.amount_cents * op.no_show_retention_percent / 100.0)::integer))
    FROM luminix.online_payments op
   WHERE op.clinic_id = a.clinic_id AND op.appointment_id = a.id
     AND op.status = 'paid' AND op.kind <> 'package' AND op.refund_status IS NULL
   ORDER BY op.created_at DESC LIMIT 1)`

/**
 * Money already paid for the visit `a` and what the space's rule keeps of it, on a no-show or on
 * a cancellation she asks for after the deadline. Same math as claim_due_refunds (app) and
 * set_pix_deposit_return (Pix to the space).
 */
export const visitMoneySql = `CASE WHEN a.status IN ('scheduled', 'confirmed') THEN (SELECT json_build_object(
         'late', now() > a.starts_at - make_interval(mins =>
           coalesce(luminix.client_change_deadline_minutes(a.clinic_id, a.service_id), 0)),
         'via', CASE WHEN op.amount_cents IS NOT NULL THEN 'app'
                     WHEN pix.cents IS NOT NULL THEN 'pix' END,
         'paidCents', coalesce(op.amount_cents, pix.cents, 0),
         'noShowKeptCents', coalesce(
           least(op.deposit_cap_cents,
             round(op.amount_cents * op.no_show_retention_percent / 100.0)::integer),
           round(pix.cents * coalesce(s.no_show_retention_percent, b.no_show_retention_percent, 0)
             / 100.0)::integer, 0),
         'lateKeptCents', coalesce(
           least(op.deposit_cap_cents,
             round(op.amount_cents * op.late_retention_percent / 100.0)::integer),
           round(pix.cents * coalesce(s.late_change_retention_percent, b.late_change_retention_percent, 0)
             / 100.0)::integer, 0))
    FROM (SELECT 1) one
    LEFT JOIN LATERAL (
      SELECT o.amount_cents, o.deposit_cap_cents, o.late_retention_percent,
             o.no_show_retention_percent
        FROM luminix.online_payments o
       WHERE o.clinic_id = a.clinic_id AND o.appointment_id = a.id
         AND o.status = 'paid' AND o.kind <> 'package' AND o.refund_status IS NULL
       ORDER BY o.created_at DESC LIMIT 1) op ON true
    LEFT JOIN LATERAL (
      SELECT a.deposit_cents AS cents
       WHERE a.deposit_status = 'confirmed' AND a.online_payment_status IS NULL
         AND a.deposit_cents > 0) pix ON true
    LEFT JOIN luminix.booking_policies b ON b.clinic_id = a.clinic_id
    LEFT JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id) END`

export type VisitMoney = {
  late: boolean
  via: 'app' | 'pix' | null
  paidCents: number
  noShowKeptCents: number
  lateKeptCents: number
}

export async function settleRefunds(
  database: SqlConnection,
  provider: OnlinePaymentsProvider,
  rows: RefundRow[],
  log: FastifyBaseLogger,
) {
  let refunded = 0
  let processing = 0
  for (const row of rows) {
    let refundId: string | null = null
    try {
      const amount = Number(row.refund_cents ?? row.amount_cents)
      refundId = await provider.refund({
        account: String(row.account_id),
        paymentId: String(row.payment_id),
        intent: row.payment_intent_id ? String(row.payment_intent_id) : null,
        session: String(row.session_id),
        ...(amount > 0 ? { amount } : {}),
      })
      // Not confirmed yet: stays "pending" and the queue checks it again later.
      if (!refundId) {
        processing += 1
        continue
      }
    } catch {
      log.warn({ event: 'online_refund_failed' })
    }
    await database.query('SELECT luminix.finish_refund($1::uuid, $2::uuid, $3, $4)', [
      row.clinic_id,
      row.payment_id,
      refundId,
      Boolean(refundId),
    ])
    if (refundId) refunded += 1
  }
  return { refunded, processing }
}

/** Refunds every canceled or late paid visit of one clinic (id or space code). */
export async function refundDue(
  database: SqlConnection,
  provider: OnlinePaymentsProvider | null,
  clinicRef: string,
  log: FastifyBaseLogger,
) {
  if (!provider) return 0
  try {
    const due = await database.query('SELECT * FROM luminix.claim_due_refunds($1)', [clinicRef])
    if (!due.rows.length) return 0
    return (await settleRefunds(database, provider, due.rows as RefundRow[], log)).refunded
  } catch {
    log.warn({ event: 'online_refund_queue_unavailable' })
    return 0
  }
}

import { appointmentRentalDates } from '../operations/rental-calendar.js'
import { visitMoneySql } from '../payments/refunds.js'
import { noShowRefundSql } from '../payments/refunds.js'
import { appointmentPackage, packageView } from '../catalog/package-money.js'
import type { FastifyInstance } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import {
  clinicRefParams,
  createAuthorizedRoute,
  type Authenticate,
} from '../../shared/tenant/authorized-route.js'
import type { TenantPool } from '../../shared/tenant/clinic-transaction.js'
import { clientPhotoUrl } from '../clinics/media-storage.js'
import { automaticWhatsApp } from '../whatsapp/availability.js'
import { isPaid } from '../../shared/tenant/route-helpers.js'
import {
  dateSchema,
  isoDate,
  rolePermissions,
  toNumber,
} from '../../shared/tenant/route-helpers.js'

const zone = 'America/Sao_Paulo'

/** The note of the voucher message, saved only when a voucher is sent along. */
async function saveNote(
  connection: SqlConnection,
  clinicId: string,
  reason: 'birthday' | 'winback',
  body: Record<string, unknown>,
) {
  const voucher = body.voucher as { note?: string } | null | undefined
  if (voucher)
    await connection.query('SELECT luminix.save_voucher_note($1::uuid, $2, $3)', [
      clinicId,
      reason,
      voucher.note ?? '',
    ])
}

// null turns the automatic voucher off; leaving the key out keeps what is saved.
const voucherSchema = {
  anyOf: [
    { type: 'null' },
    {
      type: 'object',
      additionalProperties: false,
      required: ['type', 'days'],
      properties: {
        type: { type: 'string', enum: ['percent', 'fixed', 'service'] },
        value: { type: 'integer', minimum: 1, maximum: 100000000 },
        serviceId: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] },
        days: { type: 'integer', minimum: 1, maximum: 365 },
        note: { type: 'string', maxLength: 200 },
      },
    },
  ],
} as const

// Local-day bounds written against the raw timestamp, so (clinic_id, starts_at) indexes are used
// instead of converting every row of the clinic (`(col AT TIME ZONE z)::date = d` is not sargable).
const dayStart = (day: string) => `(${day}::date::timestamp AT TIME ZONE '${zone}')`
const dayEnd = (day: string) => `((${day}::date + 1)::timestamp AT TIME ZONE '${zone}')`
const onLocalDays = (column: string, from: string, to: string) =>
  `${column} >= ${dayStart(from)} AND ${column} < ${dayEnd(to)}`

const appointmentRows = `SELECT a.id, a.starts_at, a.ends_at, a.status, a.price_cents, a.promotion_id, a.price_agreed_at,
                    a.booking_source, a.checked_in_at, a.status_note, a.at_home, a.home_address, a.home_fee_cents, a.proposed_starts_at, a.notes, a.override_reasons, a.previous_starts_at, c.id AS client_id,
                    a.deposit_cents, a.deposit_status, a.deposit_due_at, a.deposit_reported_at,
                    c.display_name AS client, c.contact_phone AS phone, c.notes AS client_notes,
                    (SELECT m.small_object_key FROM luminix.media_assets m
                     WHERE m.clinic_id = c.clinic_id AND m.id = c.photo_asset_id
                       AND m.status = 'ready') AS photo_key,
                    luminix.clinic_client_has_account_photo(c.clinic_id, c.id) AS account_photo,
                    s.name AS service, ${appointmentRentalDates} AS rental_dates, s.price_type, p.display_name AS professional,
                    luminix.appointment_paid_cents(a.clinic_id, a.id) AS paid_cents,
                    ${appointmentPackage} AS package,
                    a.online_payment_status, a.online_payment_due_at, a.online_payment_kind,
                    ${noShowRefundSql} AS online_no_show,
                      (SELECT op.refund_status FROM luminix.online_payments op
                        WHERE op.clinic_id = a.clinic_id AND op.appointment_id = a.id
                          AND op.status IN ('paid', 'paid_late')
                        ORDER BY op.created_at DESC LIMIT 1) AS online_refund_status,
                    CASE WHEN a.client_confirmed_at IS NOT NULL
                          AND a.client_confirmed_at > coalesce(link.answered_at, '-infinity')
                         THEN 'confirmed' ELSE link.answer END AS link_answer,
                    greatest(link.answered_at, a.client_confirmed_at) AS link_answered_at,
                    link.opened_at AS link_opened_at,
                    a.reconfirm_starts_at = a.starts_at AND a.client_confirmed_at IS NULL
                      AS awaiting_confirmation,
                    (a.status = 'scheduled' AND a.booking_source = 'client' AND NOT a.at_home
                        AND s.booking_mode = 'request'
                        -- Moved by the team: now it is the client who confirms the new time.
                        AND a.reconfirm_starts_at IS DISTINCT FROM a.starts_at
                        -- Money first: the deposit or payment is settled before approving.
                        AND coalesce(a.deposit_status, '') NOT IN ('awaiting', 'reported')
                        AND a.online_payment_status IS DISTINCT FROM 'awaiting') AS awaiting_approval,
                    ${visitMoneySql} AS money,
                    CASE WHEN a.whatsapp_confirmation_sent_at > coalesce(a.rescheduled_at, '-infinity')
                         THEN a.whatsapp_confirmation_sent_at END AS whatsapp_confirmation_sent_at,
                    CASE WHEN a.whatsapp_reminder_sent_at > coalesce(a.rescheduled_at, '-infinity')
                         THEN a.whatsapp_reminder_sent_at END AS whatsapp_reminder_sent_at
               FROM luminix.appointments a
               JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
               JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
               LEFT JOIN luminix.professionals p ON p.clinic_id = a.clinic_id AND p.id = a.professional_id
               LEFT JOIN luminix.appointment_links link
                 ON link.clinic_id = a.clinic_id AND link.appointment_id = a.id`

/**
 * Read models for Início, Relatórios and Marketing. Each block is included only when the
 * caller's level allows it, so Equipe sees the day but not the money.
 */
export async function insightsRoutes(
  app: FastifyInstance,
  authenticate: Authenticate,
  pool: TenantPool | undefined,
) {
  const authorized = createAuthorizedRoute(authenticate, pool)

  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/dashboard',
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'agenda:read', async (connection, tenant) => {
        const can = await rolePermissions(connection, tenant)
        await connection.query('SELECT luminix.expire_deposit_holds($1)', [tenant.clinicId])
        const today = isoDate(
          (await connection.query('SELECT luminix.clinic_today() AS d')).rows[0]?.d,
        )!
        const [appointments, week, upcoming, overdue, solo] = await Promise.all([
          connection.query(
            `${appointmentRows}
              WHERE a.clinic_id = $1 AND ${onLocalDays('a.starts_at', '$2', '$2')}
              ORDER BY a.starts_at, a.id`,
            [tenant.clinicId, today],
          ),
          connection.query(
            `SELECT count(*) FILTER (WHERE status IN ('scheduled', 'confirmed')) AS upcoming
               FROM luminix.appointments
              WHERE clinic_id = $1 AND starts_at >= now() AND starts_at < now() + interval '7 days'`,
            [tenant.clinicId],
          ),
          // What comes next, so a quiet day still shows the week ahead.
          connection.query(
            `${appointmentRows}
              WHERE a.clinic_id = $1 AND a.starts_at >= ${dayEnd('$2')}
                AND a.status IN ('scheduled', 'confirmed')
              ORDER BY a.starts_at, a.id LIMIT 6`,
            [tenant.clinicId, today],
          ),
          can.has('agenda:manage')
            ? connection.query(
                `${appointmentRows}
                  WHERE a.clinic_id = $1 AND a.status IN ('scheduled', 'confirmed')
                    AND a.ends_at < now()
                  ORDER BY a.starts_at, a.id LIMIT 1`,
                [tenant.clinicId],
              )
            : null,
          // A space with one professional: the panel does not repeat her name on every visit.
          connection.query(
            `SELECT min(display_name) AS name FROM luminix.professionals
              WHERE clinic_id = $1 AND status = 'active' AND attends
             HAVING count(*) = 1`,
            [tenant.clinicId],
          ),
        ])
        const seesClients = can.has('client:read')
        const view = async (row: Record<string, unknown>) => ({
          id: String(row.id),
          startsAt: new Date(String(row.starts_at)).toISOString(),
          endsAt: new Date(String(row.ends_at)).toISOString(),
          previousStartsAt: row.previous_starts_at
            ? new Date(String(row.previous_starts_at)).toISOString()
            : null,
          status: String(row.status),
          clientId: String(row.client_id),
          client: String(row.client),
          phone: row.phone ? String(row.phone) : null,
          clientNotes: seesClients && row.client_notes ? String(row.client_notes) : null,
          photoUrl: seesClients ? await clientPhotoUrl(row.photo_key) : null,
          photoLargeUrl: seesClients
            ? await clientPhotoUrl(
                row.photo_key
                  ? String(row.photo_key).replace(/small-128\.webp$/, 'large-512.webp')
                  : null,
              )
            : null,
          accountPhoto: seesClients && !row.photo_key && row.account_photo === true,
          priceType: String(row.price_type),
          notes: row.notes ? String(row.notes) : null,
          warnings: (row.override_reasons ?? []) as string[],
          service: String(row.service),
          rentalDates: row.rental_dates,
          professional: row.professional ? String(row.professional) : null,
          priceCents: can.has('finance:manage') ? toNumber(row.price_cents) : null,
          paid: isPaid(row),
          paidCents: can.has('finance:manage') ? toNumber(row.paid_cents) : null,
          bookingSource: String(row.booking_source),
          // Home visit (0095/0096): the address is personal data, like the phone.
          atHome: row.at_home === true,
          // Another time the space suggested, waiting for the client (0099).
          proposedStartsAt: row.proposed_starts_at
            ? new Date(String(row.proposed_starts_at)).toISOString()
            : null,
          homeAddress: seesClients && row.home_address ? String(row.home_address) : null,
          homeFeeCents: can.has('finance:manage') ? toNumber(row.home_fee_cents) : null,
          statusNote: row.status_note ? String(row.status_note) : null,
          checkedInAt: row.checked_in_at ? new Date(String(row.checked_in_at)).toISOString() : null,
          // Paid in the app (ADR-040): awaiting holds the slot until the due time.
          onlinePayment: row.online_payment_status
            ? {
                status: String(row.online_payment_status),
                refundStatus: row.online_refund_status ? String(row.online_refund_status) : null,
                kind: row.online_payment_kind ? String(row.online_payment_kind) : 'full',
                noShow: can.has('finance:manage') ? (row.online_no_show ?? null) : null,
                dueAt: row.online_payment_due_at
                  ? new Date(String(row.online_payment_due_at)).toISOString()
                  : null,
              }
            : null,
          awaitingConfirmation: row.awaiting_confirmation === true,
          awaitingApproval: row.awaiting_approval === true,
          money: can.has('finance:manage')
            ? (row.money ?? null)
            : { late: (row.money as { late?: boolean } | null)?.late === true },
          whatsappSent: {
            confirmationAt: row.whatsapp_confirmation_sent_at
              ? new Date(String(row.whatsapp_confirmation_sent_at)).toISOString()
              : null,
            reminderAt: row.whatsapp_reminder_sent_at
              ? new Date(String(row.whatsapp_reminder_sent_at)).toISOString()
              : null,
          },
          // Confirmation link (ADR-038): the client's own answer drives "Confirmado" and the dot.
          link:
            row.link_answer || row.link_opened_at
              ? {
                  answer: row.link_answer ? String(row.link_answer) : null,
                  answeredAt: row.link_answered_at
                    ? new Date(String(row.link_answered_at)).toISOString()
                    : null,
                  openedAt: row.link_opened_at
                    ? new Date(String(row.link_opened_at)).toISOString()
                    : null,
                }
              : null,
          promotion: Boolean(row.promotion_id),
          package: packageView(row.package, can.has('finance:manage')),
          priceAgreed: Boolean(row.price_agreed_at),
          fromCents:
            row.price_type === 'from' && !row.price_agreed_at ? toNumber(row.price_cents) : null,
          deposit: row.deposit_status
            ? {
                cents: toNumber(row.deposit_cents),
                status: String(row.deposit_status),
                dueAt: new Date(String(row.deposit_due_at)).toISOString(),
                reportedAt: row.deposit_reported_at
                  ? new Date(String(row.deposit_reported_at)).toISOString()
                  : null,
              }
            : null,
        })
        const missingRentals = can.has('service:manage')
          ? (
              await connection.query(
                `SELECT s.name, EXISTS (SELECT FROM luminix.service_resources sr JOIN luminix.resources r
             ON r.clinic_id=sr.clinic_id AND r.id=sr.resource_id WHERE sr.clinic_id=s.clinic_id
             AND sr.service_id=s.id AND r.type='equipment' AND r.availability_mode='manual_release'
             AND r.status='active') AS linked FROM luminix.services s
            WHERE s.clinic_id=$1 AND s.status='active'
            AND cardinality(luminix.service_rental_days(s.clinic_id,s.id,$2::date,'infinity'))=0 ORDER BY s.name`,
                [tenant.clinicId, today],
              )
            ).rows
          : []
        const result: Record<string, unknown> = {
          today,
          missingRentals: missingRentals.map((row) => row.name),
          unlinkedRentalServices: missingRentals
            .filter((row) => !row.linked)
            .map((row) => row.name),
          appointments: await Promise.all(appointments.rows.map(view)),
          overdue: overdue?.rows[0] ? await view(overdue.rows[0]) : null,
          upcoming: await Promise.all(upcoming.rows.map(view)),
          upcomingWeek: toNumber(week.rows[0]?.upcoming),
          soloProfessional: solo.rows[0]?.name ? String(solo.rows[0].name) : null,
          canManageAgenda: can.has('agenda:manage'),
          canCharge: can.has('finance:manage'),
          canOpenClients: can.has('client:manage'),
        }
        if (can.has('client:read')) {
          const clients = await connection.query(
            `SELECT count(*) FILTER (WHERE created_at >= (date_trunc('month', $2::date::timestamp) AT TIME ZONE '${zone}')) AS month,
                    count(*) AS total
               FROM luminix.clinic_clients WHERE clinic_id = $1 AND status = 'active'`,
            [tenant.clinicId, today],
          )
          result.clients = {
            newThisMonth: toNumber(clients.rows[0]?.month),
            total: toNumber(clients.rows[0]?.total),
          }
        }
        if (can.has('finance:manage')) {
          const money = await connection.query(
            `SELECT coalesce(sum(amount_cents) FILTER (WHERE kind = 'income'), 0) AS income,
                    coalesce(sum(amount_cents) FILTER (WHERE kind = 'expense'), 0) AS expense
               FROM luminix.finance_entries
              WHERE clinic_id = $1 AND status = 'active' AND occurred_on >= date_trunc('month', $2::date)`,
            [tenant.clinicId, today],
          )
          result.finance = {
            monthIncomeCents: toNumber(money.rows[0]?.income),
            monthExpenseCents: toNumber(money.rows[0]?.expense),
            todayExpectedCents: appointments.rows
              .filter((row) => ['scheduled', 'confirmed', 'completed'].includes(String(row.status)))
              .reduce((sum, row) => sum + toNumber(row.price_cents), 0),
          }
        }
        if (can.has('inventory:manage')) {
          const low = await connection.query(
            `SELECT name, quantity, unit FROM luminix.inventory_items
              WHERE clinic_id = $1 AND status = 'active' AND quantity <= min_quantity
              ORDER BY quantity LIMIT 5`,
            [tenant.clinicId],
          )
          result.lowStock = low.rows.map((row) => ({
            name: String(row.name),
            quantity: toNumber(row.quantity),
            unit: String(row.unit),
          }))
          const expiring = await connection.query(
            `SELECT name, expires_on - $2::date AS days FROM luminix.inventory_items
              WHERE clinic_id = $1 AND status = 'active' AND tracks_expiry AND quantity > 0
                AND expires_on <= $2::date + 30
              ORDER BY expires_on LIMIT 5`,
            [tenant.clinicId, today],
          )
          result.expiringStock = expiring.rows.map((row) => ({
            name: String(row.name),
            days: Number(row.days),
          }))
        }
        const promos = await connection.query(
          `SELECT count(*) AS active FROM luminix.promotions
            WHERE clinic_id = $1 AND status = 'active' AND starts_on <= $2::date
              AND (ends_on IS NULL OR ends_on >= $2::date)`,
          [tenant.clinicId, today],
        )
        result.activePromotions = toNumber(promos.rows[0]?.active)
        // Sinais por Pix to check (ADR-037): the ones the client says she paid come first.
        if (can.has('agenda:manage')) {
          const deposits = await connection.query(
            `${appointmentRows}
              WHERE a.clinic_id = $1 AND a.deposit_status IN ('awaiting', 'reported')
                AND a.status IN ('scheduled', 'confirmed')
              ORDER BY a.deposit_status = 'reported' DESC, a.starts_at LIMIT 30`,
            [tenant.clinicId],
          )
          const returns = await connection.query(
            `SELECT a.id, a.starts_at, a.deposit_return_cents, s.name AS service,
                    c.display_name AS client, c.contact_phone AS phone
               FROM luminix.appointments a
               JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
               JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
              WHERE a.clinic_id = $1 AND a.deposit_return_cents IS NOT NULL
                AND a.deposit_returned_at IS NULL
              ORDER BY a.starts_at LIMIT 30`,
            [tenant.clinicId],
          )
          // Paid in the app (Stripe) and the automatic refund did not go through: it waits for the team.
          const failed = await connection.query(
            `SELECT a.id, a.starts_at, s.name AS service, c.display_name AS client,
                    coalesce(op.refund_cents, op.amount_cents) AS cents
               FROM luminix.online_payments op
               JOIN luminix.appointments a ON a.clinic_id = op.clinic_id AND a.id = op.appointment_id
               JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
               JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
              WHERE op.clinic_id = $1 AND op.refund_status = 'failed'
              ORDER BY a.starts_at LIMIT 30`,
            [tenant.clinicId],
          )
          // Presentes paid to the space's own Pix, still to be confirmed.
          const gifts = await connection.query(
            `SELECT g.id, g.amount_cents, g.recipient_name, g.reported_at, g.disputed_at,
                    g.created_at, c.display_name AS buyer, coalesce(p.name, s.name) AS item
               FROM luminix.package_gifts g
               JOIN luminix.clinic_clients c
                 ON c.clinic_id = g.clinic_id AND c.id = g.buyer_client_id
               LEFT JOIN luminix.service_packages p
                 ON p.clinic_id = g.clinic_id AND p.id = g.package_id
               LEFT JOIN luminix.services s
                 ON s.clinic_id = g.clinic_id AND s.id = g.service_id
              WHERE g.clinic_id = $1 AND g.direct_pix AND g.status = 'awaiting'
                AND (g.reported_at IS NOT NULL OR g.created_at > now() - interval '24 hours')
              ORDER BY g.reported_at IS NOT NULL DESC, g.created_at LIMIT 30`,
            [tenant.clinicId],
          )
          result.pendingGifts = gifts.rows.map((row) => ({
            id: String(row.id),
            buyer: String(row.buyer),
            recipient: String(row.recipient_name),
            item: String(row.item),
            cents: toNumber(row.amount_cents),
            reported: Boolean(row.reported_at) && !row.disputed_at,
          }))
          result.failedRefunds = failed.rows.map((row) => ({
            id: String(row.id),
            startsAt: new Date(String(row.starts_at)).toISOString(),
            client: String(row.client),
            service: String(row.service),
            cents: toNumber(row.cents),
          }))
          result.depositReturns = returns.rows.map((row) => ({
            id: String(row.id),
            startsAt: new Date(String(row.starts_at)).toISOString(),
            client: String(row.client),
            service: String(row.service),
            phone: row.phone ? String(row.phone) : null,
            cents: toNumber(row.deposit_return_cents),
          }))
          result.pendingDeposits = deposits.rows.map((row) => ({
            id: String(row.id),
            startsAt: new Date(String(row.starts_at)).toISOString(),
            client: String(row.client),
            service: String(row.service),
            cents: toNumber(row.deposit_cents),
            status: String(row.deposit_status),
            dueAt: new Date(String(row.deposit_due_at)).toISOString(),
            reportedAt: row.deposit_reported_at
              ? new Date(String(row.deposit_reported_at)).toISOString()
              : null,
          }))
        }
        if (can.has('audit:read')) {
          const activity = await connection.query(
            'SELECT * FROM luminix.list_recent_activity($1::uuid, 8)',
            [tenant.clinicId],
          )
          result.activity = activity.rows.map((row) => ({
            entity: String(row.entity),
            action: String(row.action),
            label: row.label ? String(row.label) : null,
            detail: row.detail ? String(row.detail) : null,
            createdAt: new Date(String(row.created_at)).toISOString(),
          }))
        }
        return result
      }),
  )

  // The on-screen notice of the panel: only what a client says she already paid by Pix. Light
  // enough to be asked from any page, every few seconds.
  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/pix-pending',
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'agenda:read', async (connection, tenant) => {
        const can = await rolePermissions(connection, tenant)
        if (!can.has('agenda:manage')) return { gifts: [], deposits: [] }
        await connection.query('SELECT luminix.expire_deposit_holds($1)', [tenant.clinicId])
        const gifts = await connection.query(
          `SELECT g.id, g.amount_cents, g.recipient_name, g.reported_at,
                  c.display_name AS buyer, coalesce(p.name, s.name) AS item
             FROM luminix.package_gifts g
             JOIN luminix.clinic_clients c
               ON c.clinic_id = g.clinic_id AND c.id = g.buyer_client_id
             LEFT JOIN luminix.service_packages p
               ON p.clinic_id = g.clinic_id AND p.id = g.package_id
             LEFT JOIN luminix.services s
               ON s.clinic_id = g.clinic_id AND s.id = g.service_id
            WHERE g.clinic_id = $1 AND g.direct_pix AND g.status = 'awaiting'
              AND g.reported_at IS NOT NULL AND g.disputed_at IS NULL
            ORDER BY g.reported_at LIMIT 10`,
          [tenant.clinicId],
        )
        const deposits = await connection.query(
          `SELECT a.id, a.starts_at, a.deposit_cents, a.deposit_due_at, a.deposit_reported_at,
                  c.display_name AS client, s.name AS service
             FROM luminix.appointments a
             JOIN luminix.clinic_clients c
               ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
             JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
            WHERE a.clinic_id = $1 AND a.deposit_status = 'reported'
              AND a.status IN ('scheduled', 'confirmed')
            ORDER BY a.deposit_reported_at LIMIT 10`,
          [tenant.clinicId],
        )
        const iso = (value: unknown) => new Date(String(value)).toISOString()
        return {
          gifts: gifts.rows.map((row) => ({
            id: String(row.id),
            buyer: String(row.buyer),
            recipient: String(row.recipient_name),
            item: String(row.item),
            cents: toNumber(row.amount_cents),
            reported: true,
            reportedAt: iso(row.reported_at),
          })),
          deposits: deposits.rows.map((row) => ({
            id: String(row.id),
            startsAt: iso(row.starts_at),
            client: String(row.client),
            service: String(row.service),
            cents: toNumber(row.deposit_cents),
            status: 'reported',
            dueAt: iso(row.deposit_due_at),
            reportedAt: row.deposit_reported_at ? iso(row.deposit_reported_at) : null,
          })),
        }
      }),
  )

  app.get<{ Params: { clinicId: string }; Querystring: { from?: string; to?: string } }>(
    '/clinics/:clinicId/reports',
    {
      schema: {
        params: clinicRefParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { from: dateSchema, to: dateSchema },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'finance:manage', async (connection, tenant) => {
        const today = isoDate(
          (await connection.query('SELECT luminix.clinic_today() AS d')).rows[0]?.d,
        )!
        const from = request.query.from ?? `${today.slice(0, 7)}-01`
        const to = request.query.to ?? today
        if (to < from || Date.parse(to) - Date.parse(from) > 366 * 86400000)
          throw Object.assign(new Error('Invalid period'), { statusCode: 400 })
        const range = [tenant.clinicId, from, to]
        // The same number of days right before, for "vs. período anterior".
        const span = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1
        const shift = (iso: string, days: number) =>
          new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
        const previous = [tenant.clinicId, shift(from, -span), shift(from, -1)]
        const inRange = onLocalDays('a.starts_at', '$2', '$3')
        const booked = `a.status IN ('scheduled', 'confirmed', 'completed')`
        const [
          status,
          ledger,
          services,
          professionals,
          clients,
          daily,
          before,
          rhythm,
          expenses,
          methods,
          served,
          discovery,
        ] = await Promise.all([
          connection.query(
            `SELECT a.status, count(*) AS total, coalesce(sum(a.price_cents), 0) AS cents
               FROM luminix.appointments a WHERE a.clinic_id = $1 AND ${inRange} GROUP BY a.status`,
            range,
          ),
          connection.query(
            `SELECT coalesce(sum(amount_cents) FILTER (WHERE kind = 'income'), 0) AS income,
                    coalesce(sum(amount_cents) FILTER (WHERE kind = 'expense'), 0) AS expense
               FROM luminix.finance_entries
              WHERE clinic_id = $1 AND status = 'active' AND occurred_on BETWEEN $2::date AND $3::date`,
            range,
          ),
          connection.query(
            `SELECT s.name, count(*) AS total, coalesce(sum(a.price_cents), 0) AS cents
               FROM luminix.appointments a JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
              WHERE a.clinic_id = $1 AND ${inRange} AND a.status IN ('scheduled', 'confirmed', 'completed')
              GROUP BY s.name ORDER BY total DESC, cents DESC LIMIT 8`,
            range,
          ),
          connection.query(
            `SELECT coalesce(p.display_name, 'Sem profissional') AS name, count(*) AS total,
                    coalesce(sum(a.price_cents), 0) AS cents
               FROM luminix.appointments a
               LEFT JOIN luminix.professionals p ON p.clinic_id = a.clinic_id AND p.id = a.professional_id
              WHERE a.clinic_id = $1 AND ${inRange} AND a.status IN ('scheduled', 'confirmed', 'completed')
              GROUP BY 1 ORDER BY total DESC LIMIT 8`,
            range,
          ),
          connection.query(
            `SELECT count(*) AS total FROM luminix.clinic_clients
              WHERE clinic_id = $1 AND ${onLocalDays('created_at', '$2', '$3')}`,
            range,
          ),
          connection.query(
            // One pass over each table, then spread over the days (not one scan per day).
            `WITH booked AS (
               SELECT (a.starts_at AT TIME ZONE '${zone}')::date AS day, count(*) AS total
                 FROM luminix.appointments a
                WHERE a.clinic_id = $1 AND ${inRange} AND ${booked}
                GROUP BY 1),
             earned AS (
               SELECT e.occurred_on AS day, sum(e.amount_cents) AS cents
                 FROM luminix.finance_entries e
                WHERE e.clinic_id = $1 AND e.status = 'active' AND e.kind = 'income'
                  AND e.occurred_on BETWEEN $2::date AND $3::date
                GROUP BY 1),
             spent AS (
               SELECT e.occurred_on AS day, sum(e.amount_cents) AS cents
                 FROM luminix.finance_entries e
                WHERE e.clinic_id = $1 AND e.status = 'active' AND e.kind = 'expense'
                  AND e.occurred_on BETWEEN $2::date AND $3::date
                GROUP BY 1)
             SELECT d::date AS day, coalesce(b.total, 0) AS appointments,
                    coalesce(i.cents, 0) AS income, coalesce(x.cents, 0) AS expense
               FROM generate_series($2::date, $3::date, interval '1 day') d
               LEFT JOIN booked b ON b.day = d::date
               LEFT JOIN earned i ON i.day = d::date
               LEFT JOIN spent x ON x.day = d::date
              ORDER BY d`,
            range,
          ),
          connection.query(
            `SELECT
               (SELECT count(*) FROM luminix.appointments a
                 WHERE a.clinic_id = $1 AND ${inRange} AND ${booked}) AS appointments,
               (SELECT coalesce(sum(a.price_cents), 0) FROM luminix.appointments a
                 WHERE a.clinic_id = $1 AND ${inRange} AND a.status = 'completed') AS completed_cents,
               (SELECT count(*) FROM luminix.appointments a
                 WHERE a.clinic_id = $1 AND ${inRange} AND a.status = 'completed') AS completed,
               (SELECT coalesce(sum(amount_cents) FILTER (WHERE kind = 'income'), 0)
                  FROM luminix.finance_entries WHERE clinic_id = $1 AND status = 'active'
                   AND occurred_on BETWEEN $2::date AND $3::date) AS income,
               (SELECT coalesce(sum(amount_cents) FILTER (WHERE kind = 'expense'), 0)
                  FROM luminix.finance_entries WHERE clinic_id = $1 AND status = 'active'
                   AND occurred_on BETWEEN $2::date AND $3::date) AS expense,
               (SELECT count(*) FROM luminix.clinic_clients WHERE clinic_id = $1
                 AND ${onLocalDays('created_at', '$2', '$3')}) AS clients`,
            previous,
          ),
          // Busiest weekdays and hours (local time).
          connection.query(
            `SELECT extract(isodow FROM a.starts_at AT TIME ZONE '${zone}')::int AS weekday,
                    extract(hour FROM a.starts_at AT TIME ZONE '${zone}')::int AS hour,
                    count(*) AS total
               FROM luminix.appointments a
              WHERE a.clinic_id = $1 AND ${inRange} AND ${booked}
              GROUP BY 1, 2`,
            range,
          ),
          connection.query(
            `SELECT CASE WHEN category = 'Aluguel de aparelhos' THEN 'Locação'
                      ELSE coalesce(nullif(btrim(category), ''), 'Sem categoria') END AS name,
                    sum(amount_cents) AS cents, count(*) AS total
               FROM luminix.finance_entries
              WHERE clinic_id = $1 AND status = 'active' AND kind = 'expense'
                AND occurred_on BETWEEN $2::date AND $3::date
              GROUP BY 1 ORDER BY cents DESC LIMIT 8`,
            range,
          ),
          connection.query(
            `SELECT coalesce(nullif(method, ''), 'other') AS method, sum(amount_cents) AS cents,
                    count(*) AS total
               FROM luminix.finance_entries
              WHERE clinic_id = $1 AND status = 'active' AND kind = 'income'
                AND occurred_on BETWEEN $2::date AND $3::date
              GROUP BY 1 ORDER BY cents DESC`,
            range,
          ),
          // Clients seen in the period: first time here vs. coming back.
          connection.query(
            `WITH seen AS (
               SELECT DISTINCT a.clinic_client_id AS id FROM luminix.appointments a
                WHERE a.clinic_id = $1 AND ${inRange} AND a.status = 'completed'
                  AND a.clinic_client_id IS NOT NULL)
             SELECT count(*) AS total,
                    count(*) FILTER (WHERE EXISTS (
                      SELECT 1 FROM luminix.appointments p
                       WHERE p.clinic_id = $1 AND p.clinic_client_id = seen.id
                         AND p.status = 'completed'
                         AND p.starts_at < ${dayStart('$2')})) AS returning
               FROM seen`,
            range,
          ),
          // "Como você descobriu o espaço?": every answer, and how many are new in the period.
          connection.query(
            `SELECT discovery_source AS source, count(*) AS total,
                    count(*) FILTER (WHERE ${onLocalDays('created_at', '$2', '$3')}) AS recent
               FROM luminix.clinic_clients
              WHERE clinic_id = $1 AND discovery_source IS NOT NULL
              GROUP BY 1 ORDER BY total DESC, 1`,
            range,
          ),
        ])
        const weekdays = Array.from({ length: 7 }, () => 0)
        const hours = new Map<number, number>()
        for (const row of rhythm.rows) {
          const count = toNumber(row.total)
          weekdays[(Number(row.weekday) - 1 + 7) % 7] += count
          hours.set(Number(row.hour), (hours.get(Number(row.hour)) ?? 0) + count)
        }
        const slots = rhythm.rows.map((row) => ({
          weekday: (Number(row.weekday) - 1 + 7) % 7,
          hour: Number(row.hour),
          count: toNumber(row.total),
        }))
        const prior = before.rows[0] ?? {}
        const priorCompleted = toNumber(prior.completed)
        const byStatus = Object.fromEntries(
          status.rows.map((row) => [
            String(row.status),
            { count: toNumber(row.total), cents: toNumber(row.cents) },
          ]),
        ) as Record<string, { count: number; cents: number }>
        const completed = byStatus.completed ?? { count: 0, cents: 0 }
        const attended = completed.count + (byStatus.no_show?.count ?? 0)
        const total = Object.values(byStatus).reduce((sum, item) => sum + item.count, 0)
        const income = toNumber(ledger.rows[0]?.income)
        const expense = toNumber(ledger.rows[0]?.expense)
        return {
          from,
          to,
          appointments: {
            total,
            byStatus,
            averageTicketCents: completed.count ? Math.round(completed.cents / completed.count) : 0,
            noShowRate: attended ? (byStatus.no_show?.count ?? 0) / attended : 0,
            cancelRate: total ? (byStatus.canceled?.count ?? 0) / total : 0,
          },
          finance: { incomeCents: income, expenseCents: expense, balanceCents: income - expense },
          newClients: toNumber(clients.rows[0]?.total),
          topServices: services.rows.map((row) => ({
            name: String(row.name),
            count: toNumber(row.total),
            cents: toNumber(row.cents),
          })),
          professionals: professionals.rows.map((row) => ({
            name: String(row.name),
            count: toNumber(row.total),
            cents: toNumber(row.cents),
          })),
          daily: daily.rows.map((row) => ({
            day: isoDate(row.day),
            appointments: toNumber(row.appointments),
            incomeCents: toNumber(row.income),
            expenseCents: toNumber(row.expense),
          })),
          previous: {
            from: previous[1],
            to: previous[2],
            appointments: toNumber(prior.appointments),
            averageTicketCents: priorCompleted
              ? Math.round(toNumber(prior.completed_cents) / priorCompleted)
              : 0,
            incomeCents: toNumber(prior.income),
            expenseCents: toNumber(prior.expense),
            newClients: toNumber(prior.clients),
          },
          // Monday first.
          slots,
          weekdays,
          hours: [...hours.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([hour, count]) => ({ hour, count })),
          expenseCategories: expenses.rows.map((row) => ({
            name: String(row.name),
            cents: toNumber(row.cents),
            count: toNumber(row.total),
          })),
          incomeMethods: methods.rows.map((row) => ({
            method: String(row.method),
            cents: toNumber(row.cents),
            count: toNumber(row.total),
          })),
          clientsServed: {
            total: toNumber(served.rows[0]?.total),
            returning: toNumber(served.rows[0]?.returning),
          },
          discovery: discovery.rows.map((row) => ({
            source: String(row.source),
            total: toNumber(row.total),
            recent: toNumber(row.recent),
          })),
        }
      }),
  )

  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/marketing',
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'client:read', async (connection, tenant) => {
        const today = isoDate(
          (await connection.query('SELECT luminix.clinic_today() AS d')).rows[0]?.d,
        )!
        const [birthdays, inactive, site, auto, permissions, whatsappOn] = await Promise.all([
          connection.query(
            // This month plus the neighbours, so "3 days back and forward" works at month edges.
            `SELECT id, display_name, contact_phone, contact_email, marketing_opt_in, birth_date,
                    marketing_opt_in AS whatsapp_ok
               FROM luminix.clinic_clients
              WHERE clinic_id = $1 AND status = 'active' AND birth_date IS NOT NULL
                AND extract(month FROM birth_date) IN (
                  extract(month FROM $2::date),
                  extract(month FROM $2::date - interval '1 month'),
                  extract(month FROM $2::date + interval '1 month'))
              ORDER BY extract(month FROM birth_date), extract(day FROM birth_date),
                       lower(display_name) LIMIT 600`,
            [tenant.clinicId, today],
          ),
          // "Sentimos sua falta": no visit in 60 days (or none since joining 30+ days ago).
          connection.query(
            `SELECT c.id, c.display_name, c.contact_phone, c.contact_email,
                    c.marketing_opt_in,
                    c.marketing_opt_in AS whatsapp_ok,
                    max(a.starts_at) AS last_visit
               FROM luminix.clinic_clients c
               LEFT JOIN luminix.appointments a ON a.clinic_id = c.clinic_id AND a.clinic_client_id = c.id
                AND a.status IN ('completed', 'confirmed', 'scheduled')
              WHERE c.clinic_id = $1 AND c.status = 'active' AND c.created_at < now() - interval '30 days'
              GROUP BY c.id
             HAVING max(a.starts_at) IS NULL OR max(a.starts_at) < now() - interval '60 days'
              ORDER BY max(a.starts_at) NULLS FIRST LIMIT 300`,
            [tenant.clinicId],
          ),
          connection.query(
            `SELECT c.slug, coalesce(p.public_enabled, false) AS published
               FROM luminix.clinics c LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
              WHERE c.id = $1`,
            [tenant.clinicId],
          ),
          connection.query('SELECT luminix.read_relationship($1::uuid) AS data', [tenant.clinicId]),
          rolePermissions(connection, tenant),
          connection.query('SELECT luminix.read_whatsapp_enabled($1::uuid) AS enabled', [
            tenant.clinicId,
          ]),
        ])
        const automation = auto.rows[0]?.data as {
          birthday: Record<string, unknown>
          winback: Record<string, unknown>
          sent: unknown[]
          vouchers: unknown[]
        }
        const client = (row: Record<string, unknown>) => ({
          id: String(row.id),
          name: String(row.display_name),
          phone: row.contact_phone ? String(row.contact_phone) : null,
          email: row.contact_email ? String(row.contact_email) : null,
          optIn: row.marketing_opt_in === true,
          whatsappOk: row.whatsapp_ok === true,
        })
        return {
          today,
          site: {
            slug: String(site.rows[0]?.slug ?? ''),
            published: site.rows[0]?.published === true,
          },
          birthdayAuto: automation.birthday,
          winbackAuto: automation.winback,
          sent: automation.sent,
          vouchers: automation.vouchers,
          canIssueVouchers: permissions.has('finance:manage'),
          // What can actually leave by itself: the panel never promises more than this.
          whatsappAuto: automaticWhatsApp(tenant.clinicId, whatsappOn.rows[0]?.enabled === true),
          birthdays: birthdays.rows.map((row) => ({
            ...client(row),
            month: Number(isoDate(row.birth_date)!.slice(5, 7)),
            day: Number(isoDate(row.birth_date)!.slice(8, 10)),
          })),
          inactive: inactive.rows.map((row) => ({
            ...client(row),
            lastVisit: row.last_visit ? new Date(String(row.last_visit)).toISOString() : null,
          })),
        }
      }),
  )

  app.put<{
    Params: { clinicId: string }
    Body: Record<string, unknown>
  }>(
    '/clinics/:clinicId/marketing/birthday',
    {
      schema: {
        params: clinicRefParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['whatsapp', 'email', 'gift'],
          properties: {
            whatsapp: { type: 'boolean' },
            email: { type: 'boolean' },
            gift: { type: 'string', maxLength: 120 },
            voucher: voucherSchema,
          },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query(
          "SELECT luminix.save_relationship_settings($1::uuid, 'birthday', $2::jsonb)",
          [tenant.clinicId, JSON.stringify(request.body)],
        )
        await saveNote(connection, tenant.clinicId, 'birthday', request.body)
        return { saved: true }
      }),
  )

  app.put<{ Params: { clinicId: string }; Body: Record<string, unknown> }>(
    '/clinics/:clinicId/marketing/winback',
    {
      schema: {
        params: clinicRefParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['whatsapp', 'email', 'days'],
          properties: {
            whatsapp: { type: 'boolean' },
            email: { type: 'boolean' },
            days: { type: 'integer', minimum: 30, maximum: 365 },
            voucher: voucherSchema,
          },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query(
          "SELECT luminix.save_relationship_settings($1::uuid, 'winback', $2::jsonb)",
          [tenant.clinicId, JSON.stringify(request.body)],
        )
        await saveNote(connection, tenant.clinicId, 'winback', request.body)
        return { saved: true }
      }),
  )
}
